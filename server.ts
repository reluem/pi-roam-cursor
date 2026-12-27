// The provider kind on the server: its models (Cursor's list of the account's, none before there is a key), the key for
// each request, and the sign-in that takes the key a person enters.

import {
	type Api,
	bool,
	type Ctx,
	defineFacet,
	epochOf,
	invalid,
	type JsonValue,
	type Model,
	method,
	nul,
	num,
	obj,
	type PiRoamPrincipal,
	PluginError,
	reportError,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import {
	DEFAULT_PROMPT_CACHE,
	ModelId,
	type ModelProviderInfo,
	ModelsRefreshedAt,
	PromptCache,
} from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import {
	CheckSchedule,
	ModelDefinitions,
	ModelRows,
	modelDefinition,
	modelInfo,
	modelRows,
	setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { CursorId, CursorKind, Extras, FAST_HEADER, KeyFrom, PROVIDER_NAME, PROVIDER_TYPE } from "./contract.ts";
import { listModels, machineKey } from "./key.ts";
import { acceptedKey, cursorFlow, requestKey } from "./login.ts";
import { messages } from "./messages.ts";
import { type CursorModel, isCore, modelsOf, piModel, SHIPPED } from "./models.ts";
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

/** Whether every model is offered, or Grok and Composer only. */
const AllModelsValue = cursorPlugin.thingValue(CursorKind, "all-models", {
	version: 1,
	schema: obj({ on: bool() }),
	empty: { on: true },
});

/** What costs more: off until an admin turns it on. */
const ExtrasValue = cursorPlugin.thingValue(CursorKind, "extras", {
	version: 1,
	schema: Extras,
	empty: { fast: false, largeContext: false },
});

/** The account's models as Cursor listed them last (`CursorModel`s as JSON text; empty: never), kept over a restart. */
const CatalogValue = cursorPlugin.thingValue(CursorKind, "catalog", {
	version: 2,
	schema: obj({ models: str(), at: num() }),
	empty: { models: "", at: 0 },
	// Version 1 (0.3.0) kept Pi's definitions, without the dearer settings: the list is read again at once.
	migrate: () => ({ models: "", at: 0 }),
});

/** Pi's models of the kept text `listed` (this file wrote it), or of the plugin's own list before the first one. */
function kept(listed: string, { largeContext }: Extras): readonly Model<Api>[] {
	const models = listed === "" ? SHIPPED : (JSON.parse(listed) as CursorModel[]);
	return models.map((model) => piModel(model, largeContext));
}

/** How often this machine's key is looked up for the status. */
const LOOK_MS = 30_000;
/** How often Cursor's list is read again, and how soon after a failure. */
const REFRESH_MS = 4 * 60 * 60_000;
const RETRY_MS = 15 * 60_000;

/**
 * What everyone's object of provider `thing` shares: where its key comes from, its models and their refresh. An object
 * of its own also because Chord reads an ordered member only through a reference.
 */
const Shared = cursorPlugin.local("shared", {
	version: 1,
	params: { thing: CursorId },
	members: {
		keyFrom: KeyFrom,
		rows: ModelRows,
		refreshedAt: ModelsRefreshedAt,
		/** Model `model`'s definition, offered now or not (a session may still run on it); `null`: none. */
		definition: method(obj({ model: ModelId }), unknown()),
		refresh: method(obj({})),
	},
});

export default defineFacet((host, self) => {
	host.serve(Shared, ({ thing }, object) => {
		const login = LoginValue.at(object, thing);
		const catalog = CatalogValue.at(object, thing);
		const all = AllModelsValue.at(object, thing);
		const extras = ExtrasValue.at(object, thing);
		const schedule = new CheckSchedule();
		const machine = object.writable<KeyFrom>(machineKey()?.from ?? "none");
		const look = () => {
			const found = machineKey()?.from ?? "none";
			// Another key may be another account's.
			if (found !== machine.value) schedule.dueAt(0);
			machine.set(found);
		};
		object.open(
			async () => setInterval(look, LOOK_MS).unref(),
			(timer) => clearInterval(timer),
		);
		const keyFrom = object.derive(
			[login.value, machine],
			([{ token }, found]): KeyFrom => (token === null ? found : "stored"),
		);
		const refresh = async (ctx: Ctx<PiRoamPrincipal>) => {
			const list = await listModels(await requestKey(thing, login.value.value.token, ctx), ctx.abortSignal);
			const found = list.kind === "listed" ? modelsOf(list.body) : [];
			if (found.length === 0)
				throw new PluginError("reluem.cursor.not-refreshed", `cursor: the model list was ${list.kind}`, {
					message: messages.message(list.kind === "rejected" ? "keyRejected" : "keyUnchecked"),
				});
			await catalog.update(() => ({ models: JSON.stringify(found), at: Date.now() }), ctx);
			schedule.dueIn(REFRESH_MS);
		};
		object.onLive((ctx) => {
			schedule.dueAt(catalog.value.value.at + REFRESH_MS);
			return schedule.run(async () => {
				// Before there is a key there is nothing to ask for: a new one refreshes at once.
				schedule.dueIn(RETRY_MS);
				if (keyFrom.value === "none") return;
				await refresh(ctx).catch((error: unknown) => {
					ctx.abortSignal?.throwIfAborted();
					reportError("cursor: the models were not refreshed", error);
				});
			}, ctx);
		});
		return {
			keyFrom,
			// Without a key no model works: none is offered, so none becomes a session's default.
			rows: modelRows(
				object,
				object.derive([keyFrom, catalog.value, all.value, extras.value], ([from, { models }, { on }, extra]) =>
					from === "none"
						? []
						: kept(models, extra)
								.filter(({ id }) => on || isCore(id))
								.map(modelInfo),
				),
			),
			refreshedAt: object.derive(
				[catalog.value],
				([{ at }]): ModelsRefreshedAt => (at === 0 ? { kind: "never" } : { kind: "refreshed", at: epochOf(at) }),
			),
			definition: async ({ model }) => {
				const found = kept(catalog.value.value.models, extras.value.value).find(({ id }) => id === model);
				return found === undefined ? null : modelDefinition(found);
			},
			refresh: async (_args, ctx) => {
				await refresh(ctx);
				return null;
			},
		};
	});
	thingServer(host, CursorKind, {
		values: [PromptCacheValue, LoginValue, AllModelsValue, ExtrasValue, CatalogValue],
		implement: ({ thing, caller, self: object }) => {
			const promptCache = PromptCacheValue.at(object, thing);
			const login = LoginValue.at(object, thing);
			const all = AllModelsValue.at(object, thing);
			const extras = ExtrasValue.at(object, thing);
			const shared = object.get(Shared, { thing });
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
					auth: {
						apiKey: await requestKey(thing, login.value.value.token, ctx),
						...(extras.value.value.fast ? { headers: { [FAST_HEADER]: "1" } } : {}),
					},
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
					// The new key's account may have other models. The key itself is good: a failure here waits for the next try.
					await shared.refresh({}, ctx).catch(() => {});
					return null;
				},
				removeKey: async (_args, ctx) => {
					await login.update(() => ({ token: null }), ctx);
					await (await ctx.get(Secrets, {})).keepOnly({ thing }, ctx);
					return null;
				},
				allModels: object.derive([all.value], ([{ on }]) => on),
				setAllModels: async ({ on }, ctx) => {
					await all.update(() => ({ on }), ctx);
					return null;
				},
				extras: extras.value,
				setExtras: async (change, ctx) => {
					await extras.update((now) => ({ ...now, ...change }), ctx);
					return null;
				},
				modelsRefreshedAt: object.derive([shared.refreshedAt], ([at]) => at),
				refreshModels: (_args, ctx) => shared.refresh({}, ctx),
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
			};
		},
	});
	self.contribute(CredentialFlows, [cursorFlow]);
	self.contribute(ModelDefinitions, [
		{
			kind: CursorKind.name,
			definition: async (thing, model, ctx) => {
				const shared = await ctx.get(Shared, { thing: thing as string as CursorId });
				return ((await shared.definition({ model }, ctx)) ?? undefined) as JsonValue | undefined;
			},
		},
	]);
});
