// The provider kind on the server: the model provider contract, and its models.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import {
	ids,
	kindServer,
	type ModelProviderUnderTest,
	modelProviderCases,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { CursorKind, FAST_HEADER, PROVIDER_NAME } from "../contract.ts";
import { cursorPlugin } from "../plugin.ts";
import server from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

// The tests must not depend on the keys of the machine they run on.
process.env.PI_CODING_AGENT_DIR = join(tmpdir(), "cursor-no-such-folder");
process.env.CURSOR_API_KEY = "test";
// Cursor's list as it was on 2026-12-27, instead of the network.
const LIST = readFileSync(new URL("./fixtures/models.json", import.meta.url), "utf8");
globalThis.fetch = async (url) =>
	String(url) === "https://api.cursor.com/v1/models" ? new Response(LIST) : Promise.reject(new Error(`no ${url}`));

async function provider(t: TestContext) {
	const k = await kindServer({ name: cursorPlugin.name, root: ROOT, server }, CursorKind, context);
	t.after(() => k.close());
	const thing = await k.thingIn(k.pi, PROVIDER_NAME);
	const maker = await k.person("Maker");
	await k.role(k.pi, thing, { kind: "person", person: maker.person }, "admin");
	const reader = await k.person("Reader");
	const outsider = await k.person("Outsider");
	await k.role(k.pi, k.pi, { kind: "person", person: outsider.person }, "none");
	const session = ids.session("s1");
	await k.role(k.pi, k.pi, { kind: "agent", session }, "editor");
	const agent: Extract<PiRoamPrincipal, { kind: "worker" }> = { kind: "worker", session };
	return { k, thing, maker, reader, outsider, agent };
}

modelProviderCases("reluem.cursor.provider", async (t): Promise<ModelProviderUnderTest> => {
	const { k, thing, maker, reader, outsider, agent } = await provider(t);
	return { host: k.host, Kind: CursorKind, workspace: k.pi, provider: thing, maker, reader, outsider, agent };
});

it("lists its models with their thinking levels", async (t) => {
	const { k, thing, reader } = await provider(t);
	const { rows } = await k.holding(reader, k.pi, thing, (ref, ctx) =>
		until(ref.models, (list) => list.rows.length > 0, within("the models", ctx)),
	);
	const levels = Object.fromEntries(rows.map((r) => [r.model as string, r.thinkingLevels]));
	assert.deepEqual(levels["grok-4.7"], ["low", "medium", "high", "xhigh"]);
	assert.deepEqual(levels["grok-4.5"], ["low", "medium", "high"]);
	assert.ok("composer-2.5" in levels && "grok-4.6" in levels);
});

it("offers every model of the account, or Grok and Composer only", async (t) => {
	const { k, thing, reader, maker } = await provider(t);
	await k.holding(reader, k.pi, thing, async (ref) => assert.equal(ref.setAllModels, undefined));
	await k.holding(maker, k.pi, thing, async (ref, ctx) => {
		await ref.refreshModels!({}, ctx);
		assert.equal(await until(ref.allModels, () => true, within("the switch", ctx)), true, "on by default");
		const all = await until(ref.models, ({ rows }) => rows.length > 50, within("every model", ctx));
		assert.equal(all.rows[0]?.name, "Auto", "what a Pi without a default starts on");
		await ref.setAllModels!({ on: false }, ctx);
		const core = await until(ref.models, ({ rows }) => rows.length < 50, within("the core", ctx));
		assert.deepEqual(
			core.rows.map(({ name }) => name),
			["Composer 2.5", "Grok 4.5", "Grok 4.6", "Grok 4.7"],
		);
	});
});

it("turns the extras on for an admin only, each by itself", async (t) => {
	const { k, thing, reader, maker, agent } = await provider(t);
	const headers = () =>
		k.holding(agent, k.pi, thing, async (ref, ctx) => (await ref.authorize!({}, ctx)).auth.headers);
	for (const other of [reader, agent])
		await k.holding(other, k.pi, thing, async (ref) => assert.equal(ref.setExtras, undefined));
	assert.equal(await headers(), undefined);
	await k.holding(maker, k.pi, thing, async (ref, ctx) => {
		await ref.refreshModels!({}, ctx);
		const grok = (size: number) =>
			until(
				ref.models,
				({ rows }) => rows.some((r) => (r.model as string) === "grok-4.7" && r.contextWindow === size),
				within(`Grok with ${size}`, ctx),
			);
		await grok(256_000);
		await ref.setExtras!({ fast: true }, ctx);
		assert.deepEqual(await headers(), { [FAST_HEADER]: "1" });
		await grok(256_000);
		await ref.setExtras!({ largeContext: true }, ctx);
		await grok(500_000);
		assert.deepEqual(await until(ref.extras, (e) => e.largeContext, within("the extras", ctx)), {
			fast: true,
			largeContext: true,
		});
	});
});

it("offers no models before there is a key, and says that it needs one", async (t) => {
	delete process.env.CURSOR_API_KEY;
	t.after(() => {
		process.env.CURSOR_API_KEY = "test";
	});
	const { k, thing, reader, agent } = await provider(t);
	await k.holding(reader, k.pi, thing, async (ref, ctx) => {
		const info = await until(ref.info, () => true, within("the info", ctx));
		assert.equal(info.status, "signInAgain");
		assert.equal(await until(ref.keyFrom, () => true, within("the key's source", ctx)), "none");
		assert.deepEqual((await until(ref.models, () => true, within("the models", ctx))).rows, []);
	});
	await k.holding(agent, k.pi, thing, async (ref, ctx) =>
		assert.rejects(ref.authorize!({}, ctx), { code: "reluem.cursor.no-key" }),
	);
});

it("gives an agent the key of the environment, and only an admin its removal", async (t) => {
	const { k, thing, reader, maker, agent } = await provider(t);
	const { auth } = await k.holding(agent, k.pi, thing, (ref, ctx) => ref.authorize!({}, ctx));
	assert.equal(auth.apiKey, "test");
	for (const other of [reader, agent])
		await k.holding(other, k.pi, thing, async (ref) => assert.equal(ref.removeKey, undefined));
	await k.holding(maker, k.pi, thing, async (ref) => assert.notEqual(ref.removeKey, undefined));
});

it("keeps every recorded version of the kind as it was", () => {
	// A Pi refuses a contract that changed under the same version. A change is one more `evolve`, and one more line here.
	assert.deepEqual(
		CursorKind.info.versions.map((v) => [v.contract.version, v.contract.fingerprint]),
		[
			[1, "59b1b5cf328042ac"],
			[2, "2611a55b7427d632"],
			[3, "843a5c3a7b4a19a9"],
			[4, "b6ea93678b03209a"],
		],
	);
});
