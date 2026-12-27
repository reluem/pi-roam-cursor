// The models of the provider. A new Cursor model is one more entry here, with its settings in `cursorParams`.

import type { Api, Model } from "@earendil-works/pi-roam/v1";
import { API, MODEL_BASE_URL, PROVIDER_TYPE } from "./contract.ts";

const base = {
	api: API,
	provider: PROVIDER_TYPE,
	baseUrl: MODEL_BASE_URL,
	input: ["text", "image"] as ("text" | "image")[],
	// Cursor bills the account: the prices are not known here.
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	maxTokens: 32_000,
};

/** Grok always thinks: it has no "off". */
const LEVELS = { off: null, minimal: null, low: "low", medium: "medium", high: "high" };

export const MODELS: readonly Model<Api>[] = [
	{
		...base,
		id: "grok-4.7",
		name: "Grok 4.7",
		reasoning: true,
		thinkingLevelMap: { ...LEVELS, xhigh: "xhigh" },
		contextWindow: 256_000,
	},
	{
		...base,
		id: "grok-4.6",
		name: "Grok 4.6",
		reasoning: true,
		thinkingLevelMap: { ...LEVELS, xhigh: "xhigh" },
		contextWindow: 256_000,
	},
	{
		...base,
		id: "grok-4.5",
		name: "Grok 4.5",
		reasoning: true,
		thinkingLevelMap: LEVELS,
		contextWindow: 256_000,
	},
	{ ...base, id: "composer-2.5", name: "Composer 2.5", reasoning: false, contextWindow: 200_000 },
];

/** Cursor's settings for model `id` at `effort`: never the fast tier or Max mode, which cost more. */
export function cursorParams(id: string, effort: string | undefined): { id: string; value: string }[] {
	const fast = { id: "fast", value: "false" };
	const level = effort ?? "medium";
	if (id === "grok-4.7") return [{ id: "context", value: "256k" }, { id: "reasoning_effort", value: level }, fast];
	if (id.startsWith("grok-")) return [{ id: "effort", value: level }, fast];
	return [fast];
}
