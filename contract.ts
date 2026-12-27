// The Cursor provider kind (`reluem.cursor.provider`): a model provider whose models run through the Cursor SDK, on the
// Cursor API key of this machine (`key.ts`). Data only: every facet imports this file.

import { obj } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { cursorPlugin } from "./plugin.ts";

export const PROVIDER_NAME = "Cursor";

/** The pi-ai provider id of the models. Stored messages name it. */
export const PROVIDER_TYPE = "cursor-sdk" as ProviderTypeId;

/** The API of the models: the plugin's own. The Cursor SDK makes the requests. */
export const API = "cursor-agent-sdk";

/** A placeholder address: the Cursor SDK knows its own. */
export const MODEL_BASE_URL = "cursor-sdk://local";

/** A placeholder key that pi-ai needs. Only the bridge process reads the real one. */
export const LOGIN_KEY = "cursor-login-of-pi";

export const CursorKind = cursorPlugin.thing("provider", {
	implements: ModelProvider,
	version: 1,
	// One in Pi: the key is this machine's. Turn the plugin off to remove it.
	seed: { name: PROVIDER_NAME, input: {} },
	input: obj({}),
	ticks: {},
});
