// The conversation as Cursor gets it. A running Cursor agent gets only the new messages. A new one gets the whole
// conversation as text in its first message: Cursor takes no system prompt from this account, and no foreign history.

import type { SDKImage, SDKUserMessage } from "@cursor/sdk";
import type { CursorRequest, TurnMessage } from "./protocol.ts";
import { sha, stableStringify } from "./util.ts";

/** Names a message by what both sides know of it. */
export function fingerprint(m: TurnMessage): string {
	switch (m.role) {
		case "assistant":
			return stableStringify([
				"assistant",
				m.content.flatMap((c) => (c.type === "text" ? [c.text] : c.type === "toolCall" ? [c.id] : [])),
			]);
		case "toolResult":
			return stableStringify(["toolResult", m.toolCallId, m.content]);
		default:
			return stableStringify([m.role, m.content]);
	}
}

/** The hash of the conversation before each message, and of the whole one at the end. */
export function chainOf(request: Pick<CursorRequest, "systemPrompt" | "messages" | "folder">): string[] {
	const chain = [sha(stableStringify([request.folder, request.systemPrompt]))];
	for (const m of request.messages) chain.push(extend(chain.at(-1)!, m));
	return chain;
}

export const extend = (chain: string, m: TurnMessage) => sha(`${chain}\0${fingerprint(m)}`);

/** Text and images of messages. An image leaves a mark in the text, so its place stays known. */
class Writer {
	readonly parts: string[] = [];
	readonly images: SDKImage[] = [];

	content(content: string | readonly { type: string; text?: string; data?: string; mimeType?: string }[]): string {
		if (typeof content === "string") return content;
		return content
			.map((c) => {
				if (c.type === "text") return c.text ?? "";
				if (c.type !== "image" || c.data === undefined) return "";
				this.images.push({ data: c.data, mimeType: c.mimeType ?? "image/png" });
				return `[image ${this.images.length}]`;
			})
			.join("\n");
	}

	message(): SDKUserMessage {
		const text = this.parts.join("\n\n");
		return this.images.length > 0 ? { text, images: this.images } : { text };
	}
}

const PREAMBLE =
	"I use you through Pi Roam, an app that connects to Cursor through the Cursor SDK. Below is my setup for this " +
	"session: how I want you to work and what your tools do. It applies to the whole conversation. The tools it names " +
	"are the ones in your `custom-user-tools` namespace; Cursor's own file and shell tools are off. Where it calls you " +
	"Pi, that is the name of the agent in the app: you stay the model you are.";

/** The first message of a new agent: the system prompt, the conversation so far, and what to answer now. */
export function firstMessage(request: CursorRequest): SDKUserMessage {
	const w = new Writer();
	if (request.systemPrompt.trim())
		w.parts.push(PREAMBLE, `<session_setup>\n${request.systemPrompt}\n</session_setup>`);
	const { messages } = request;
	// What comes after the last answer is new, unless it is a tool result: that belongs to the history.
	let from = messages.length;
	while (from > 0 && (messages[from - 1]!.role === "user" || messages[from - 1]!.role === "system")) from--;
	if (from > 0) {
		const history = messages.slice(0, from).map((m) => {
			switch (m.role) {
				case "user":
					return `<user>\n${w.content(m.content)}\n</user>`;
				case "system":
					return `<system_update>\n${m.content}\n</system_update>`;
				case "toolResult":
					return `<tool_result id="${m.toolCallId}" tool="${m.toolName}"${m.isError ? ' error="true"' : ""}>\n${w.content(m.content)}\n</tool_result>`;
				default:
					return `<assistant>\n${m.content
						.flatMap((c) =>
							c.type === "text"
								? [c.text]
								: c.type === "toolCall"
									? [`<tool_call id="${c.id}" tool="${c.name}">${JSON.stringify(c.arguments)}</tool_call>`]
									: [],
						)
						.join("\n")}\n</assistant>`;
			}
		});
		w.parts.push(
			"The conversation so far. Its tool calls already ran: call tools only through your tool interface, never by writing these tags.",
			`<conversation_history>\n${history.join("\n")}\n</conversation_history>`,
		);
	}
	if (from < messages.length) {
		w.parts.push("My message:");
		addTurn(w, messages.slice(from));
	} else w.parts.push("Go on with your work from exactly where the conversation stops.");
	return w.message();
}

/** The next message of a running agent. */
export function nextMessage(tail: readonly TurnMessage[]): SDKUserMessage {
	const w = new Writer();
	addTurn(w, tail);
	return w.message();
}

function addTurn(w: Writer, tail: readonly TurnMessage[]): void {
	for (const m of tail) {
		if (m.role === "system") w.parts.push(`<system_update>\n${m.content}\n</system_update>`);
		else if (m.role === "user") w.parts.push(w.content(m.content));
	}
}
