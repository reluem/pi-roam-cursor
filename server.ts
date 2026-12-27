// The provider kind on the server: its models (none before there is a key), the key for each request, and the sign-in
// that takes the key a person enters.

import { defineFacet, invalid, type JsonValue, nul, obj, str, union } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelProviderInfo,
	type ModelsRefreshedAt,
	PromptCache,
} from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import {
	ModelDefinitions,
	ModelRows,
	modelDefinition,
	modelInfo,
	modelRows,
	setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { CursorId, CursorKind, KeyFrom, PROVIDER_NAME, PROVIDER_TYPE } from "./contract.ts";
import { machineKey } from "./key.ts";
import { acceptedKey, cursorFlow, requestKey } from "./login.ts";
import { messages } from "./messages.ts";
import { MODELS } from "./models.ts";
import { cursorPlugin } from "./plugin.ts";

/** The prompt cache settings, which the interface requires. Cursor keeps its own cache. */
const PromptCacheValue = cursorPlugin.thingValue(CursorKind, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: DEFAULT_PROMPT_CACHE,
});

/** The entered key's token in Pi's vault (`null`: none entered). Never the key. */
const LoginValue = cursorPlugin.thingValue(CursorKind, "entered-key", {
	version: 1,
	schema: obj({ token: union([str(), nul()]) }),
	empty: { token: null },
});

const ROWS = MODELS.map(modelInfo);
const NEVER_REFRESHED: ModelsRefreshedAt = { kind: "none" };

/** How often this machine's key is looked up for the status. */
const LOOK_MS = 30_000;

/**
 * What everyone's object of provider `thing` shares: where its key comes from, and its models. An object of its own
 * also because Chord reads an ordered member only through a reference.
 */
const Login = cursorPlugin.local("login", {
	version: 1,
	params: { thing: CursorId },
	members: { keyFrom: KeyFrom, rows: ModelRows },
});

export default defineFacet((host, self) => {
	host.serve(Login, ({ thing }, object) => {
		const login = LoginValue.at(object, thing);
		const machine = object.writable<KeyFrom>(machineKey()?.from ?? "none");
		object.open(
			async () => setInterval(() => machine.set(machineKey()?.from ?? "none"), LOOK_MS).unref(),
			(timer) => clearInterval(timer),
		);
		const keyFrom = object.derive(
			[login.value, machine],
			([{ token }, found]): KeyFrom => (token === null ? found : "stored"),
		);
		return {
			keyFrom,
			// Without a key no model works: none is offered, so none becomes a session's default.
			rows: modelRows(
				object,
				object.derive([keyFrom], ([from]) => (from === "none" ? [] : ROWS)),
			),
		};
	});
	thingServer(host, CursorKind, {
		values: [PromptCacheValue, LoginValue],
		implement: ({ thing, caller, self: object }) => {
			const promptCache = PromptCacheValue.at(object, thing);
			const login = LoginValue.at(object, thing);
			const shared = object.get(Login, { thing });
			return {
				keyFrom: object.derive([shared.keyFrom], ([from]) => from),
				info: object.derive(
					[shared.keyFrom],
					([from]): ModelProviderInfo => ({
						providerType: PROVIDER_TYPE,
						providerName: PROVIDER_NAME,
						method: "api_key",
						status: from === "none" ? "signInAgain" : "signedIn",
						catalog: { kind: "listed" },
					}),
				),
				models: object.list("models", shared.rows).value,
				authorize: async (_request, ctx) => ({
					auth: { apiKey: await requestKey(thing, login.value.value.token, ctx) },
					source: "Cursor API key",
				}),
				signInAgain: async ({ attempt }, ctx) => {
					if (caller.kind !== "person") throw invalid("args", "cursor: a person enters the key");
					const { token } = await saveSignInCredential(
						{ person: caller.person, attempt, flow: flowOf(CursorKind), thing, binding: "unbound" },
						async (credential) => ({ value: await acceptedKey(credential, ctx), metadata: null }),
						ctx,
					);
					await login.update(() => ({ token }), ctx);
					// The key before, and any that a stopped sign-in left.
					await (await ctx.get(Secrets, {})).keepOnly({ thing, tokens: [token] }, ctx);
					return null;
				},
				removeKey: async (_args, ctx) => {
					await login.update(() => ({ token: null }), ctx);
					await (await ctx.get(Secrets, {})).keepOnly({ thing }, ctx);
					return null;
				},
				modelsRefreshedAt: object.derive([shared.keyFrom], () => NEVER_REFRESHED),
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
	self.contribute(CredentialFlows, [cursorFlow]);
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
