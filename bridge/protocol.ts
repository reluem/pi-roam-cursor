// The messages between the worker (`client.ts`) and the bridge process (`bridge/main.ts`). Types only, plain data.

import type {
	AssistantMessage,
	TextContent,
	ThinkingContent,
	Tool,
	ToolCall,
	ToolResultMessage,
	UserMessage,
} from "@earendil-works/pi-roam/v1/worker";

/** A later change of the system prompt, as text. */
export interface PromptUpdate {
	readonly role: "system";
	readonly content: string;
	readonly timestamp: number;
}

export type TurnMessage = UserMessage | AssistantMessage | ToolResultMessage | PromptUpdate;

/** One model request, as the worker sends it. */
export interface CursorRequest {
	/** The Cursor API key of this request; empty: there is none. */
	readonly apiKey: string;
	readonly model: string;
	readonly params: { id: string; value: string }[];
	readonly systemPrompt: string;
	readonly tools: readonly Tool[];
	readonly messages: readonly TurnMessage[];
	/** The working folder Cursor names to the model. It must exist. */
	readonly folder: string;
}

export type Block = TextContent | ThinkingContent | ToolCall;

/** One event of an answer: the worker applies it to pi-ai's partial message. */
export type AnswerEvent =
	| { readonly type: "start" }
	| { readonly type: "block"; readonly index: number; readonly block: Block }
	| { readonly type: "delta"; readonly index: number; readonly delta: string }
	| { readonly type: "end"; readonly index: number; readonly block: Block }
	| { readonly type: "done"; readonly message: AssistantMessage }
	| { readonly type: "error"; readonly message: AssistantMessage };

export type ToBridge =
	| { readonly type: "request"; readonly id: number; readonly request: CursorRequest }
	| { readonly type: "abort"; readonly id: number };

export type FromBridge = { readonly type: "event"; readonly id: number; readonly event: AnswerEvent };
