// The Cursor provider kind (`reluem.cursor.provider`): a model provider whose models run through the Cursor SDK, with a
// Cursor API key. A person enters the key in the provider's Settings; it is kept in Pi's vault. Data only: every facet
// imports this file.

import { admin, bool, type IdOf, nul, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { cursorPlugin } from "./plugin.ts";

export const PROVIDER_NAME = "Cursor";

/** The pi-ai provider id of the models. Stored messages name it. */
export const PROVIDER_TYPE = "cursor-sdk" as ProviderTypeId;

/** The API of the models: the plugin's own. The Cursor SDK makes the requests. */
export const API = "cursor-agent-sdk";

/** A placeholder address: the Cursor SDK knows its own. */
export const MODEL_BASE_URL = "cursor-sdk://local";

/**
 * Where the key in use comes from: entered in Settings (`stored`), `CURSOR_API_KEY` of the server (`environment`), the pi
 * CLI's login (`pi`), or there is none. The first one there is wins, in this order.
 */
export const KeyFrom = oneOf("stored", "environment", "pi", "none");
export type KeyFrom = Static<typeof KeyFrom>;

/** The kind as 0.1.0 had it: Pi's things store records each version, so it stays as it was. */
export const CursorKindV1 = cursorPlugin.thing("provider", {
	implements: ModelProvider,
	version: 1,
	// One in Pi, there from the install on: a person only adds the key.
	seed: { name: PROVIDER_NAME, input: {} },
	input: obj({}),
	ticks: {},
});

/** The kind as 0.2.0 had it. */
export const CursorKindV2 = CursorKindV1.evolve(
	(e) =>
		e
			.addState("keyFrom", KeyFrom)
			/** Forgets the key entered in Settings. */
			.addMethod("removeKey", obj({}), nul())
			.addTick("key", { label: messages.message("tickKey"), gives: ["removeKey"] }),
	{ for: { key: "people" }, atLeast: { key: admin } },
);

/** The kind as 0.3.0 had it. */
export const CursorKindV3 = CursorKindV2.evolve(
	(e) =>
		e
			/** Whether every model of the account is offered (the default), or Grok and Composer only. */
			.addState("allModels", bool())
			.addMethod("setAllModels", obj({ on: bool() }), nul())
			.addTick("choose", { label: messages.message("tickModels"), gives: ["setAllModels"] }),
	{ for: { choose: "people" }, atLeast: { choose: admin } },
);

/** What costs more and is off until an admin turns it on: the fast tier, and the larger context window. */
export const Extras = obj({ fast: bool(), largeContext: bool() });
export type Extras = Static<typeof Extras>;

export const CursorKind = CursorKindV3.evolve(
	(e) =>
		e
			.addState("extras", Extras)
			/** Changes the extras given; the others stay. */
			.addMethod("setExtras", obj({ fast: opt(bool()), largeContext: opt(bool()) }), nul())
			.addTick("spend", { label: messages.message("tickExtras"), gives: ["setExtras"] }),
	{ for: { spend: "people" }, atLeast: { spend: admin } },
);

/** The header by which the server tells the session's worker that requests use the fast tier. It goes no further. */
export const FAST_HEADER = "x-pi-cursor-fast";

/** A Cursor provider's id. */
export type CursorId = IdOf<typeof CursorKind>;
export const CursorId = str<CursorId>();
