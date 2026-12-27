// The provider core: it routes each request to a Cursor agent and turns the agent's stream into answer events.
//
// Pi Roam owns the agent loop, Cursor thinks it does. So Cursor's own tools are off, Pi Roam's tools are the agent's
// custom tools, and a custom tool waits: the answer ends with the tool calls, and Pi Roam's next request brings the
// results that release them. A request that fits no waiting or idle agent gets a new one (`firstMessage`).

import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
	Agent,
	type InteractionUpdate,
	JsonlLocalAgentStore,
	type Run,
	type RunResult,
	type SDKAgent,
	type SDKCustomTool,
	type SDKCustomToolResult,
} from "@cursor/sdk";
import type { AssistantMessage, JsonObject, ToolResultMessage } from "@earendil-works/pi-roam/v1/worker";
import type { AnswerEvent, Block, CursorRequest, TurnMessage } from "./protocol.ts";
import { chainOf, extend, firstMessage, nextMessage } from "./transcript.ts";
import { AsyncQueue, sha, stableStringify } from "./util.ts";

/** The server name under which the Cursor SDK shows custom tools. */
const CUSTOM = "custom-user-tools";

const MAX_IDLE = 4;
const IDLE_MS = 60 * 60_000;
/** When Cursor never says that a step's calls are all there, they go to Pi Roam this long after the last one. */
const SETTLE_MS = 2_000;

type SessionEvent =
	| { readonly type: "update"; readonly update: InteractionUpdate }
	| { readonly type: "call"; readonly id: string; readonly name: string; readonly args: JsonObject }
	| { readonly type: "settled" }
	| { readonly type: "end"; readonly result: RunResult }
	| { readonly type: "failed"; readonly error: string };

/** One Cursor agent with one conversation. */
interface Session {
	readonly agent: SDKAgent;
	readonly dir: string;
	readonly events: AsyncQueue<SessionEvent>;
	run: Run | undefined;
	chain: string;
	count: number;
	/** Tool calls that wait for Pi Roam's results, by id. */
	readonly parked: Map<string, (result: SDKCustomToolResult) => void>;
	/** The calls that Pi Roam knows of and did not answer yet. */
	awaiting: Set<string>;
	/** Calls Cursor started whose handler did not run yet. */
	readonly starting: Set<string>;
	setup: string;
	busy: boolean;
	lastUsed: number;
	/** The context size after the last model call. */
	context: number;
	/** The usage of the model call that ended in tool calls was estimated: its real figures come later and don't count. */
	estimated: boolean;
}

/** Cursor's call ids have two lines; the first one names the call. */
const callId = (id: string) => id.split("\n")[0]!;

export interface ProviderOptions {
	/** A private folder for the agents' state. */
	readonly dir: string;
	readonly key: () => string | undefined;
	/** The tests give a scripted agent. */
	readonly create?: typeof Agent.create;
}

export class CursorProvider {
	readonly #options: ProviderOptions;
	readonly #sessions = new Set<Session>();
	#made = 0;
	readonly #timer: NodeJS.Timeout;

	constructor(options: ProviderOptions) {
		this.#options = options;
		this.#timer = setInterval(() => this.#sweep(), 60_000).unref();
	}

	/** Answers `request` through `emit`. It never throws. */
	async request(request: CursorRequest, emit: (event: AnswerEvent) => void, signal: AbortSignal): Promise<void> {
		const answer = new Answer(request.model, emit);
		let session: Session | undefined;
		try {
			const chain = chainOf(request);
			const setup = setupOf(request);
			session = this.#find(request.messages, chain, setup);
			let sent = 0;
			if (session !== undefined) {
				session.busy = true;
				const tail = request.messages.slice(session.count);
				sent = estimate(tail);
				if (session.awaiting.size > 0) {
					for (const m of tail) if (m.role === "toolResult") this.#deliver(session, m);
				} else await this.#send(session, request, nextMessage(tail));
			} else {
				session = await this.#create(request, setup);
				sent = estimate(request.messages) + Math.ceil(request.systemPrompt.length / 4);
				if (signal.aborted) throw new Error("aborted");
				await this.#send(session, request, firstMessage(request));
			}
			session.setup = setup;
			await this.#read(session, answer, sent, signal);
			session.chain = extend(chain.at(-1)!, answer.message);
			session.count = request.messages.length + 1;
			session.lastUsed = Date.now();
			session.busy = false;
			// A request without tools is a one-shot (a compaction summary).
			if (request.tools.length === 0) this.#drop(session);
			this.#evict();
			answer.done();
		} catch (error) {
			if (session !== undefined) this.#drop(session);
			if (signal.aborted) answer.fail("aborted", "Request was aborted");
			else answer.fail("error", error instanceof Error ? error.message : String(error));
		}
	}

	async shutdown(): Promise<void> {
		clearInterval(this.#timer);
		await Promise.all([...this.#sessions].map((s) => this.#drop(s)));
	}

	/** The idle agent that has a strict prefix of the conversation and can take the rest. */
	#find(messages: readonly TurnMessage[], chain: readonly string[], setup: string): Session | undefined {
		for (const s of this.#sessions) {
			if (s.busy || s.count >= messages.length || chain[s.count] !== s.chain) continue;
			const tail = messages.slice(s.count);
			if (s.awaiting.size === 0) {
				if (tail.every((m) => m.role === "user" || m.role === "system")) return s;
				continue;
			}
			// Within a run: exactly the awaited results, for the same model and tools. Anything else (a message sent
			// meanwhile, new tools) goes to a new agent, which gets the whole conversation.
			const results = tail.filter((m) => m.role === "toolResult");
			if (s.setup === setup && results.length === tail.length && results.length === s.awaiting.size)
				if (results.every((m) => s.awaiting.has(m.toolCallId))) return s;
		}
		return undefined;
	}

	async #create(request: CursorRequest, setup: string): Promise<Session> {
		const apiKey = this.#options.key();
		if (apiKey === undefined)
			throw new Error(
				"Cursor: no API key. Run `pi` in a terminal on this machine, then /login and choose Cursor, or set CURSOR_API_KEY.",
			);
		const dir = join(this.#options.dir, `${process.pid}-${++this.#made}`);
		const agent = await (this.#options.create ?? Agent.create)({
			apiKey,
			name: "Pi Roam",
			model: { id: request.model, params: request.params },
			// "mcp" is the group that holds the custom tools: no shell, files, web or subagents of Cursor's own.
			tools: request.tools.length > 0 ? ["mcp"] : [],
			local: { cwd: request.folder, settingSources: [], store: new JsonlLocalAgentStore(dir) },
		});
		const session: Session = {
			agent,
			dir,
			events: new AsyncQueue(),
			run: undefined,
			chain: "",
			count: 0,
			parked: new Map(),
			awaiting: new Set(),
			starting: new Set(),
			setup,
			busy: true,
			lastUsed: Date.now(),
			context: 0,
			estimated: false,
		};
		this.#sessions.add(session);
		return session;
	}

	async #send(s: Session, request: CursorRequest, message: ReturnType<typeof nextMessage>): Promise<void> {
		const run = await s.agent.send(message, {
			model: { id: request.model, params: request.params },
			local: { customTools: customTools(s, request) },
			onDelta: ({ update }) => s.events.push({ type: "update", update }),
		});
		s.run = run;
		void run.wait().then(
			(result) => s.events.push({ type: "end", result }),
			(error: unknown) =>
				s.events.push({ type: "failed", error: error instanceof Error ? error.message : String(error) }),
		);
	}

	#deliver(s: Session, m: ToolResultMessage): void {
		s.awaiting.delete(m.toolCallId);
		const release = s.parked.get(m.toolCallId);
		s.parked.delete(m.toolCallId);
		release?.({
			content:
				m.content.length === 0
					? [{ type: "text", text: "(no output)" }]
					: m.content.map((c) =>
							c.type === "text"
								? { type: "text", text: c.text }
								: { type: "image", data: c.data, mimeType: c.mimeType },
						),
			isError: m.isError === true,
		});
	}

	/** Reads the agent's events into `answer` until the run ends or waits for tool results. */
	async #read(s: Session, answer: Answer, sent: number, signal: AbortSignal): Promise<void> {
		const { usage } = answer.message;
		let listed = false;
		let output = 0;
		let timer: NodeJS.Timeout | undefined;
		try {
			for (;;) {
				const event = await s.events.next(signal);
				s.lastUsed = Date.now();
				if (event === undefined) throw new Error("connection lost: the Cursor agent was closed");
				if (event.type === "failed") throw new Error(`Cursor: ${event.error}`);
				if (event.type === "end") {
					const { status, error } = event.result;
					s.run = undefined;
					s.starting.clear();
					if (status !== "finished")
						throw new Error(
							`Cursor: ${error?.message ?? `the run ended (${status})`}${error?.code ? ` [${error.code}]` : ""}`,
						);
					usage.totalTokens = s.context;
					return;
				}
				if (event.type === "call") {
					answer.call(event.id, event.name, event.args);
					s.awaiting.add(event.id);
					s.starting.delete(event.id);
					clearTimeout(timer);
					timer = setTimeout(() => s.events.push({ type: "settled" }), SETTLE_MS);
				} else if (event.type === "update") {
					const u = event.update;
					switch (u.type) {
						case "step-started":
							listed = false;
							output = 0;
							break;
						case "text-delta":
							answer.text("text", u.text);
							break;
						case "thinking-delta":
							answer.text("thinking", u.text);
							break;
						case "token-delta":
							output += u.tokens;
							break;
						case "tool-call-started":
							if (isCustom(u.toolCall) && !s.awaiting.has(callId(u.callId))) s.starting.add(callId(u.callId));
							break;
						case "tool-call-completed":
							// A call that Cursor refused itself never reaches its handler.
							s.starting.delete(callId(u.callId));
							break;
						case "tool-requests-listed":
							listed = true;
							break;
						case "model-call-completed": {
							const call = u.usage;
							if (call === undefined) break;
							s.context = call.inputTokens + call.outputTokens;
							if (s.estimated) {
								s.estimated = false;
								break;
							}
							// Cursor counts the cached tokens within the input.
							usage.input += call.inputTokens - call.cacheReadTokens - call.cacheWriteTokens;
							usage.cacheRead += call.cacheReadTokens;
							usage.cacheWrite += call.cacheWriteTokens;
							usage.output += call.outputTokens;
							break;
						}
					}
				}
				if (s.awaiting.size > 0 && (event.type === "settled" || (listed && s.starting.size === 0))) {
					// Cursor reports this model call only after its tools ran, and Pi Roam needs a context size now.
					const input = s.context + sent;
					usage.input += input;
					usage.output += output;
					usage.totalTokens = input + output;
					s.estimated = true;
					answer.message.stopReason = "toolUse";
					return;
				}
			}
		} finally {
			clearTimeout(timer);
		}
	}

	async #drop(s: Session): Promise<void> {
		if (!this.#sessions.delete(s)) return;
		s.events.close();
		const run = s.run;
		try {
			// First the cancel: a released call must not start one more model call.
			if (run !== undefined) await within(run.cancel(), 3_000);
		} catch {
			// It ended already.
		}
		for (const release of s.parked.values())
			release({ content: [{ type: "text", text: "cancelled" }], isError: true });
		s.parked.clear();
		try {
			s.agent.close();
		} catch {
			// It is closed already.
		}
		await rm(s.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
	}

	#evict(): void {
		const idle = [...this.#sessions].filter((s) => !s.busy).sort((a, b) => a.lastUsed - b.lastUsed);
		// An agent that waits for tools goes last: its run would be lost.
		idle.sort((a, b) => Number(a.awaiting.size > 0) - Number(b.awaiting.size > 0));
		while (idle.length > MAX_IDLE) void this.#drop(idle.shift()!);
	}

	#sweep(): void {
		for (const s of this.#sessions) if (!s.busy && Date.now() - s.lastUsed > IDLE_MS) void this.#drop(s);
	}
}

/** Names the model and tools of a request. */
function setupOf(request: CursorRequest): string {
	return sha(stableStringify([request.model, request.params, request.tools]));
}

function isCustom(call: unknown): boolean {
	const c = call as { type?: string; args?: { providerIdentifier?: string } };
	return c.type === "mcp" && c.args?.providerIdentifier === CUSTOM;
}

/** Pi Roam's tools as Cursor's custom tools: each call waits for Pi Roam's result. */
function customTools(s: Session, request: CursorRequest): Record<string, SDKCustomTool> {
	return Object.fromEntries(
		request.tools.map((tool, i) => [
			tool.name,
			{
				description: tool.description,
				inputSchema: JSON.parse(JSON.stringify(tool.parameters)),
				execute: (args, context) => {
					const id = context.toolCallId === undefined ? `call-${i}-${Date.now()}` : callId(context.toolCallId);
					return new Promise<SDKCustomToolResult>((resolve) => {
						s.parked.set(id, resolve);
						s.events.push({ type: "call", id, name: tool.name, args: args as JsonObject });
					});
				},
			} satisfies SDKCustomTool,
		]),
	);
}

/** About how many tokens `messages` are: four characters each. */
function estimate(messages: readonly TurnMessage[]): number {
	let chars = 0;
	for (const m of messages) {
		if (typeof m.content === "string") chars += m.content.length;
		else
			for (const c of m.content)
				chars += c.type === "text" ? c.text.length : c.type === "image" ? 4_000 : JSON.stringify(c).length;
	}
	return Math.ceil(chars / 4);
}

async function within(promise: Promise<unknown>, ms: number): Promise<void> {
	let timer: NodeJS.Timeout | undefined;
	await Promise.race([
		promise,
		new Promise<void>((resolve) => {
			timer = setTimeout(resolve, ms);
		}),
	]).finally(() => clearTimeout(timer));
}

/** The answer of one request, and the events that report it. */
class Answer {
	readonly message: AssistantMessage;
	readonly #emit: (event: AnswerEvent) => void;
	#open: Extract<Block, { type: "text" | "thinking" }> | undefined;

	constructor(model: string, emit: (event: AnswerEvent) => void) {
		this.#emit = emit;
		this.message = {
			role: "assistant",
			content: [],
			// The worker sets the API and provider of its own model.
			api: "cursor-agent-sdk",
			provider: "cursor-sdk",
			model,
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			stopReason: "stop",
			timestamp: Date.now(),
		};
	}

	text(type: "text" | "thinking", delta: string): void {
		if (delta === "") return;
		if (this.#open?.type !== type) {
			this.#close();
			this.#open = type === "text" ? { type, text: "" } : { type, thinking: "" };
			this.message.content.push(this.#open);
			this.#emit({ type: "block", index: this.#index, block: { ...this.#open } });
		}
		const open = this.#open!;
		if (open.type === "text") open.text += delta;
		else open.thinking += delta;
		this.#emit({ type: "delta", index: this.#index, delta });
	}

	call(id: string, name: string, args: JsonObject): void {
		this.#close();
		const block: Block = { type: "toolCall", id, name, arguments: args };
		this.message.content.push(block);
		this.#emit({ type: "block", index: this.#index, block: { ...block, arguments: {} } });
		this.#emit({ type: "delta", index: this.#index, delta: JSON.stringify(args) });
		this.#emit({ type: "end", index: this.#index, block });
	}

	done(): void {
		this.#close();
		this.#emit({ type: "done", message: this.message });
	}

	fail(reason: "error" | "aborted", text: string): void {
		this.#close();
		this.message.stopReason = reason;
		this.message.errorMessage = text;
		this.#emit({ type: "error", message: this.message });
	}

	get #index(): number {
		return this.message.content.length - 1;
	}

	#close(): void {
		if (this.#open === undefined) return;
		this.#emit({ type: "end", index: this.#index, block: { ...this.#open } });
		this.#open = undefined;
	}
}
