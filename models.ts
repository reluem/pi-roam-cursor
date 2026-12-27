// The models of the provider: Cursor's own list of the account's models, turned into Pi's. Cursor names every
// combination of settings a model takes (its variants). Each thinking level gets one of them: the cheapest, so the
// smaller context window and not the fast tier, unless an admin turned these on (`Extras`).

import type { Api, Model } from "@earendil-works/pi-roam/v1";
import { API, MODEL_BASE_URL, PROVIDER_TYPE } from "./contract.ts";

/** One setting of a model as the Cursor SDK takes it. */
export type Param = { readonly id: string; readonly value: string };

type ThinkingLevel = "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
type Level = "off" | ThinkingLevel;

/** The settings of a model by thinking level, and those for a request that names none. */
export type LevelParams = { readonly [L in Level | "default"]?: readonly Param[] };

/** A model's settings, in `compat`: as usual, and on the fast tier where it has one. */
export type CursorCompat = { readonly normal: LevelParams; readonly fast?: LevelParams };

/** A model of Cursor's list (`GET /v1/models`): the parts read here. */
export type CursorModel = {
	readonly id: string;
	readonly displayName: string;
	readonly variants: readonly {
		readonly params: readonly Param[];
		readonly isDefault?: boolean;
		readonly isMaxMode?: boolean;
	}[];
};

const LEVELS: readonly ThinkingLevel[] = ["minimal", "low", "medium", "high", "xhigh", "max"];

/** What Cursor calls the thinking effort, by model. */
const EFFORT = new Set(["reasoning_effort", "effort", "reasoning"]);

const settingOf = (params: readonly Param[], id: string) => params.find((p) => p.id === id)?.value;
const effortOf = (params: readonly Param[]) => params.find((p) => EFFORT.has(p.id))?.value;

/** Pi's level for Cursor's effort `value`; none for one that Pi does not know. */
function levelOf(value: string | undefined): Level | undefined {
	if (value === "none") return "off";
	if (value === "extra-high") return "xhigh";
	return LEVELS.find((level) => level === value);
}

/** The tokens of a context setting ("256k", "1m"). */
function tokensOf(value: string | undefined): number | undefined {
	const match = /^(\d+(?:\.\d+)?)([km])$/i.exec(value ?? "");
	return match === null ? undefined : Number(match[1]) * (match[2]!.toLowerCase() === "m" ? 1_000_000 : 1_000);
}

/** The context window of a model whose settings name none: careful, so Pi compacts before Cursor would. */
function windowOf(id: string): number {
	return id.startsWith("gpt-") ? 272_000 : id.startsWith("grok-") ? 256_000 : 200_000;
}

/**
 * The name Pi shows. Without a default of its own, a Pi starts new sessions on the first model by name: that is to be
 * Cursor's "Auto", so "Amazon Ergo" goes by "Ergo (Amazon)".
 */
const nameOf = (name: string) => name.replace(/^Amazon (.+)$/, "$1 (Amazon)");

/** Those of `items` that pass `test`, or all when none does. */
function prefer<T>(items: readonly T[], test: (item: T) => boolean): readonly T[] {
	const kept = items.filter(test);
	return kept.length > 0 ? kept : items;
}

/** The settings of `variants` by thinking level, the first of each. */
function levelParams(variants: CursorModel["variants"]): LevelParams {
	const levels: { [L in Level | "default"]?: readonly Param[] } = {};
	for (const { params } of variants) {
		const thinks = settingOf(params, "thinking");
		const effort = levelOf(effortOf(params));
		if (thinks === "false") {
			// Without thinking the effort only shapes the answer's length: the middle one.
			if (levels.off === undefined || effort === "medium") levels.off = params;
		} else if (effort !== undefined) levels[effort] ??= params;
		// Thinking on and off, with no effort to choose.
		else if (thinks === "true") levels.high ??= params;
	}
	const standard = variants.find((v) => v.isDefault)?.params ?? variants[0]?.params ?? [];
	return { ...levels, default: levels.off ?? levels.medium ?? standard };
}

/** Cursor's model `model` as Pi's, with the larger of its context windows when `largeContext`. */
export function piModel(model: CursorModel, largeContext = false): Model<Api> {
	const sizeOf = (params: readonly Param[]) => tokensOf(settingOf(params, "context"));
	const isFast = (params: readonly Param[]) => settingOf(params, "fast") === "true";
	const sizes = model.variants.flatMap(({ params }) => sizeOf(params) ?? []);
	const size = sizes.length === 0 ? undefined : largeContext ? Math.max(...sizes) : Math.min(...sizes);
	const sized = model.variants.filter(({ params }) => sizeOf(params) === size);
	// Max mode only where the settings leave no choice (some large windows, some fast tiers).
	const usual = (variants: CursorModel["variants"]) => prefer(variants, (v) => v.isMaxMode !== true);
	const normal = levelParams(usual(prefer(sized, ({ params }) => !isFast(params))));
	const fast = usual(sized.filter(({ params }) => isFast(params)));
	const compat: CursorCompat = { normal, ...(fast.length > 0 ? { fast: levelParams(fast) } : {}) };
	const levels = normal;
	const reasoning = LEVELS.some((level) => levels[level] !== undefined);
	return {
		id: model.id,
		name: nameOf(model.displayName),
		api: API,
		provider: PROVIDER_TYPE,
		baseUrl: MODEL_BASE_URL,
		// Cursor describes an image to a model that can't see.
		input: ["text", "image"],
		// Cursor bills the account: the prices are not known here.
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		maxTokens: 32_000,
		contextWindow: size ?? windowOf(model.id),
		reasoning,
		...(reasoning
			? {
					thinkingLevelMap: Object.fromEntries(
						(["off", ...LEVELS] as const).map((level) => [level, levels[level] === undefined ? null : level]),
					),
				}
			: {}),
		compat: { cursor: compat },
	} as Model<Api>;
}

/** The settings of a request to `model` at thinking level `level`, on the fast tier if `fast` and the model has one. */
export function cursorParams(model: Model<Api>, level: ThinkingLevel | undefined, fast = false): Param[] {
	const compat = (model.compat as { readonly cursor?: CursorCompat } | undefined)?.cursor;
	const params = (fast ? compat?.fast : undefined) ?? compat?.normal;
	return [...(params?.[level ?? "off"] ?? params?.default ?? [])];
}

/** Whether a model stays when "All models" is off: Grok and Cursor's own Composer. */
export const isCore = (id: string) => /^(grok|composer)-/.test(id);

/** The usable models of Cursor's answer (a trust boundary), each id once; none when it is no list of models. */
export function modelsOf(body: unknown): CursorModel[] {
	const items = (body as { readonly items?: unknown } | null)?.items;
	if (!Array.isArray(items)) return [];
	const byId = new Map<string, CursorModel>();
	for (const item of items as Partial<CursorModel>[]) {
		if (typeof item?.id !== "string" || item.id === "") continue;
		const variants = (Array.isArray(item.variants) ? item.variants : []).flatMap(
			(v: CursorModel["variants"][number]) =>
				Array.isArray(v?.params) &&
				v.params.every((p: Partial<Param> | null) => typeof p?.id === "string" && typeof p.value === "string")
					? {
							params: v.params.map(({ id, value }) => ({ id, value })),
							...(v.isDefault === true ? { isDefault: true } : {}),
							...(v.isMaxMode === true ? { isMaxMode: true } : {}),
						}
					: [],
		);
		const displayName = typeof item.displayName === "string" && item.displayName ? item.displayName : item.id;
		byId.set(item.id, { id: item.id, displayName, variants });
	}
	return [...byId.values()];
}

const tiers = (params: readonly Param[]) =>
	["false", "true"].map((value) => ({ params: [...params, { id: "fast", value }] }));
const efforts = (id: string, values: readonly string[], more: readonly Param[] = []) =>
	values.flatMap((value) => tiers([...more, { id, value }]));

/** The models until Cursor's list was read for the first time. */
export const SHIPPED: readonly CursorModel[] = [
	{
		id: "grok-4.7",
		displayName: "Grok 4.7",
		variants: ["256k", "500k"].flatMap((value) =>
			efforts("reasoning_effort", ["low", "medium", "high", "xhigh"], [{ id: "context", value }]),
		),
	},
	{ id: "grok-4.6", displayName: "Grok 4.6", variants: efforts("effort", ["low", "medium", "high", "xhigh"]) },
	{ id: "grok-4.5", displayName: "Grok 4.5", variants: efforts("effort", ["low", "medium", "high"]) },
	{ id: "composer-2.5", displayName: "Composer 2.5", variants: tiers([]) },
];
