// The provider kind on the server: its fixed models, a placeholder auth, and whether there is a Cursor API key.

import { defineFacet, invalid, type JsonValue } from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelProviderInfo,
	type ModelsRefreshedAt,
	PromptCache,
} from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	ModelDefinitions,
	ModelRows,
	modelDefinition,
	modelInfo,
	modelRows,
	setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { CursorKind, LOGIN_KEY, PROVIDER_NAME, PROVIDER_TYPE } from "./contract.ts";
import { cursorKey } from "./key.ts";
import { messages } from "./messages.ts";
import { MODELS } from "./models.ts";
import { cursorPlugin } from "./plugin.ts";

/** The prompt cache settings, which the interface requires. Cursor keeps its own cache. */
const PromptCacheValue = cursorPlugin.thingValue(CursorKind, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: DEFAULT_PROMPT_CACHE,
});

const ROWS = MODELS.map(modelInfo);
const NEVER_REFRESHED: ModelsRefreshedAt = { kind: "none" };

/** How often the login is looked up for the status. */
const LOOK_MS = 30_000;

/** The models as a list: Chord reads an ordered member only through a reference to an object that serves it. */
const CatalogObject = cursorPlugin.local("catalog", { version: 1, params: {}, members: { rows: ModelRows } });

export default defineFacet((host, self) => {
	host.serve(CatalogObject, (_params, object) => {
		const rows = object.writable(ROWS);
		return {
			rows: modelRows(
				object,
				object.derive([rows], ([now]) => now),
			),
		};
	});
	thingServer(host, CursorKind, {
		values: [PromptCacheValue],
		implement: ({ thing, self: object }) => {
			const promptCache = PromptCacheValue.at(object, thing);
			const signedIn = object.writable(cursorKey() !== undefined);
			object.open(
				async () => setInterval(() => signedIn.set(cursorKey() !== undefined), LOOK_MS).unref(),
				(timer) => clearInterval(timer),
			);
			return {
				info: object.derive(
					[signedIn],
					([now]): ModelProviderInfo => ({
						providerType: PROVIDER_TYPE,
						providerName: PROVIDER_NAME,
						method: "api_key",
						status: now ? "signedIn" : "signInAgain",
						catalog: { kind: "listed" },
					}),
				),
				models: object.list("models", object.get(CatalogObject, {}).rows).value,
				authorize: async () => ({ auth: { apiKey: LOGIN_KEY }, source: "Cursor API key of this machine" }),
				signInAgain: async () => {
					throw invalid("args", "cursor: the key is this machine's (pi, then /login)", {
						message: messages.message("signInNote"),
					});
				},
				modelsRefreshedAt: object.derive([signedIn], () => NEVER_REFRESHED),
				refreshModels: async () => {
					throw invalid("args", "cursor: the models come with the plugin", {
						message: messages.message("fixedModels"),
					});
				},
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
			};
		},
	});
	self.contribute(ModelDefinitions, [
		{
			kind: CursorKind.name,
			definition: async (_thing, id): Promise<JsonValue | undefined> => {
				const model = MODELS.find((m) => m.id === id);
				return model === undefined ? undefined : modelDefinition(model);
			},
		},
	]);
});
