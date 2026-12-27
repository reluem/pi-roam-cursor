// The provider core with a scripted Cursor agent: routes, tool calls, usage, errors. No account, no network.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import type { AgentOptions, SDKUserMessage, SendOptions } from "@cursor/sdk";
import type { AssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import type { AnswerEvent, CursorRequest, TurnMessage } from "../bridge/protocol.ts";
import { CursorProvider } from "../bridge/provider.ts";
import { listModels, machineKey } from "../key.ts";

type Update = Parameters<NonNullable<SendOptions["onDelta"]>>[0]["update"];

/** What one `send` got, and how the script answers it. */
interface Turn {
	readonly text: string;
	readonly say: (update: object) => void;
	/** Cursor calls a tool: the update, then the handler. Resolves with Pi Roam's result. */
	readonly call: (id: string, name: string, args: Record<string, string>) => Promise<unknown>;
	readonly end: (result?: object) => void;
}

function setup(t: TestContext, script: (turn: Turn, agent: number) => void | Promise<void>) {
	const dir = mkdtempSync(join(tmpdir(), "cursor-test-"));
	const agents: { options: AgentOptions; closed: boolean; cancelled: boolean }[] = [];
	const create = async (options: AgentOptions) => {
		const state = { options, closed: false, cancelled: false };
		const index = agents.push(state) - 1;
		return {
			agentId: `agent-${index}`,
			close: () => {
				state.closed = true;
			},
			send: async (message: SDKUserMessage, send: SendOptions) => {
				const { promise, resolve } = Promise.withResolvers<object>();
				const say = (update: object) => void send.onDelta?.({ update: update as Update });
				void script(
					{
						text: message.text,
						say,
						call: (id, name, args) => {
							const toolCall = {
								type: "mcp",
								args: { providerIdentifier: "custom-user-tools", toolName: name, args },
							};
							say({ type: "tool-call-started", callId: `${id}\nfc_1`, toolCall, modelCallId: "m" });
							return Promise.resolve(
								send.local!.customTools![name]!.execute(args, { toolCallId: `${id}\nfc_1` }),
							);
						},
						end: (result = {}) => resolve({ status: "finished", ...result }),
					},
					index,
				);
				return {
					wait: () => promise,
					cancel: async () => {
						state.cancelled = true;
						resolve({ status: "cancelled" });
					},
				};
			},
		};
	};
	const provider = new CursorProvider({ dir, create: create as never });
	t.after(async () => {
		await provider.shutdown();
		rmSync(dir, { recursive: true, force: true });
	});
	const ask = async (messages: TurnMessage[], change: Partial<CursorRequest> = {}, signal?: AbortSignal) => {
		const events: AnswerEvent[] = [];
		await provider.request(
			{
				apiKey: "key",
				model: "grok-4.7",
				params: [],
				systemPrompt: "Be brief.",
				tools: [{ name: "weather", description: "Weather", parameters: { type: "object" } as never }],
				messages,
				folder: dir,
				...change,
			},
			(event) => events.push(event),
			signal ?? new AbortController().signal,
		);
		const last = events.at(-1)!;
		assert.ok(last.type === "done" || last.type === "error");
		return { message: last.message, events };
	};
	return { ask, agents };
}

const user = (content: string): TurnMessage => ({ role: "user", content, timestamp: 1 });
const result = (id: string, text: string): TurnMessage => ({
	role: "toolResult",
	toolCallId: id,
	toolName: "weather",
	content: [{ type: "text", text }],
	isError: false,
	timestamp: 1,
});
const used = (inputTokens: number, outputTokens: number, cacheReadTokens = 0) => ({
	type: "model-call-completed",
	modelCallId: "m",
	usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens: 0 },
});
const textOf = (m: AssistantMessage) => m.content.map((c) => (c.type === "text" ? c.text : "")).join("");

it("streams thinking and text, and goes on with the same agent", async (t) => {
	const texts: string[] = [];
	const { ask, agents } = setup(t, ({ text, say, end }) => {
		texts.push(text);
		say({ type: "thinking-delta", text: "Hm" });
		say({ type: "text-delta", text: "Hel" });
		say({ type: "text-delta", text: "lo" });
		say(used(100, 10, 60));
		end();
	});
	const first = await ask([user("Hi")]);
	assert.deepEqual(first.message.content, [
		{ type: "thinking", thinking: "Hm" },
		{ type: "text", text: "Hello" },
	]);
	const { input, cacheRead, output, totalTokens } = first.message.usage;
	assert.deepEqual([input, cacheRead, output, totalTokens], [40, 60, 10, 110]);
	assert.deepEqual(
		first.events.map((e) => e.type),
		["block", "delta", "end", "block", "delta", "delta", "end", "done"],
	);
	await ask([user("Hi"), first.message, user("And now?")]);
	assert.equal(agents.length, 1);
	assert.match(texts[0]!, /Be brief\.[\s\S]*Hi$/);
	assert.equal(texts[1], "And now?", "a running agent gets only the new message");
});

it("gives the model Pi Roam's tools only", async (t) => {
	const { ask, agents } = setup(t, ({ end }) => end());
	await ask([user("Hi")]);
	await ask([user("Sum up")], { tools: [] });
	assert.deepEqual(agents[0]!.options.tools, ["mcp"]);
	assert.deepEqual(agents[0]!.options.local?.settingSources, []);
	assert.deepEqual(agents[1]!.options.tools, []);
	assert.equal(agents[1]!.closed, true, "a request without tools leaves no agent");
});

it("hands parallel tool calls over in one answer, and counts their model call once", async (t) => {
	const { ask, agents } = setup(t, async ({ say, call, end }) => {
		say({ type: "step-started", stepId: 0 });
		const calls = [call("a", "weather", { city: "Paris" }), call("b", "weather", { city: "Rome" })];
		say({ type: "tool-requests-listed", callCount: 2 });
		const results = await Promise.all(calls);
		say(used(5000, 50));
		say({ type: "text-delta", text: JSON.stringify(results) });
		say(used(5100, 20));
		end();
	});
	const { message } = await ask([user("Weather?")]);
	assert.equal(message.stopReason, "toolUse");
	assert.deepEqual(
		message.content.map((c) => (c.type === "toolCall" ? [c.id, c.arguments] : c)),
		[
			["a", { city: "Paris" }],
			["b", { city: "Rome" }],
		],
	);
	const done = await ask([user("Weather?"), message, result("b", "18"), result("a", "13")]);
	assert.equal(agents.length, 1);
	assert.match(textOf(done.message), /"13".*"18"/, "each call gets its own result");
	assert.deepEqual([done.message.usage.input, done.message.usage.totalTokens], [5100, 5120]);
});

it("starts a new agent with the conversation when a message came while tools ran", async (t) => {
	const { ask, agents } = setup(t, async ({ say, call, end, text }, agent) => {
		if (agent === 0) {
			const waiting = call("a", "weather", { city: "Paris" });
			say({ type: "tool-requests-listed", callCount: 1 });
			await waiting;
			return;
		}
		say({ type: "text-delta", text });
		end();
	});
	const { message } = await ask([user("Weather?")]);
	const next = await ask([user("Weather?"), message, result("a", "13 degrees"), user("In Fahrenheit")]);
	assert.equal(agents.length, 2);
	const text = textOf(next.message);
	assert.match(text, /<tool_call id="a" tool="weather">\{"city":"Paris"\}/);
	assert.match(text, /13 degrees[\s\S]*<\/conversation_history>[\s\S]*In Fahrenheit$/);
});

it("reports a failed run, and an abort cancels the run", async (t) => {
	const { ask, agents } = setup(t, ({ end, text }) => {
		if (text.endsWith("fail")) end({ status: "error", error: { message: "No credit", code: "billing" } });
	});
	const failed = await ask([user("fail")]);
	assert.equal(failed.message.stopReason, "error");
	assert.equal(failed.message.errorMessage, "Cursor: No credit [billing]");
	const stop = new AbortController();
	setTimeout(() => stop.abort(), 20);
	const aborted = await ask([user("wait")], {}, stop.signal);
	assert.equal(aborted.message.stopReason, "aborted");
	assert.deepEqual([agents[1]!.cancelled], [true]);
});

it("starts a new agent for another key", async (t) => {
	const { ask, agents } = setup(t, ({ end }) => end());
	const { message } = await ask([user("Hi")]);
	await ask([user("Hi"), message, user("More")], { apiKey: "other" });
	assert.deepEqual(
		agents.map(({ options }) => options.apiKey),
		["key", "other"],
	);
	const none = await ask([user("Hi")], { apiKey: "" });
	assert.match(none.message.errorMessage ?? "", /no API key/);
});

it("finds a key in the environment, then in the pi CLI's file", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "cursor-key-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const env = { PI_CODING_AGENT_DIR: dir };
	assert.equal(machineKey(env), undefined);
	const write = (key: string) =>
		writeFileSync(join(dir, "auth.json"), JSON.stringify({ cursor: { type: "api_key", key } }));
	write("a");
	assert.deepEqual(machineKey(env), { key: "a", from: "pi" });
	assert.deepEqual(machineKey({ ...env, CURSOR_API_KEY: "b" }), { key: "b", from: "environment" });
	write("!pass cursor");
	assert.equal(machineKey(env), undefined, "a command is not a key");
});

it("tells a refused key from a Cursor that can't be reached", async () => {
	const answer = (status: number) => (async () => Response.json({ items: [] }, { status })) as typeof fetch;
	assert.deepEqual(await listModels("k", undefined, answer(200)), { kind: "listed", body: { items: [] } });
	assert.equal((await listModels("k", undefined, answer(401))).kind, "rejected");
	assert.equal((await listModels("k", undefined, answer(503))).kind, "unreachable");
	assert.equal((await listModels("two\nlines", undefined, answer(200))).kind, "rejected");
});
