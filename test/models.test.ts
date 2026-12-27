// Cursor's model list as Pi's models: every thinking level gets settings that Cursor takes, and never the dearer ones.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { type CursorModel, cursorParams, modelsOf, piModel, SHIPPED } from "../models.ts";

const body = JSON.parse(readFileSync(new URL("./fixtures/models.json", import.meta.url), "utf8")) as {
	readonly items: readonly CursorModel[];
};
const LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;

it("sends only settings that Cursor lists, without the extras never the fast tier or Max mode", () => {
	const models = modelsOf(body).map((model) => piModel(model));
	assert.equal(models.length, body.items.length);
	for (const model of models) {
		const { variants } = body.items.find(({ id }) => id === model.id)!;
		for (const level of [undefined, ...LEVELS]) {
			const params = JSON.stringify(cursorParams(model, level));
			const variant = variants.find((v) => JSON.stringify(v.params) === params);
			assert.ok(variant, `${model.id} at ${level}: ${params}`);
			assert.notEqual(variant.isMaxMode, true, `${model.id} at ${level}`);
			assert.doesNotMatch(params, /"fast","value":"true"/, `${model.id} at ${level}`);
		}
	}
});

it("reads thinking levels, names and context windows", () => {
	const models = new Map(modelsOf(body).map((m) => [m.id, piModel(m)]));
	const levels = (id: string) =>
		Object.entries(models.get(id)?.thinkingLevelMap ?? {}).flatMap(([level, on]) => (on === null ? [] : [level]));
	assert.deepEqual(levels("grok-4.7"), ["low", "medium", "high", "xhigh"]);
	assert.deepEqual(levels("gpt-5.5"), ["off", "low", "medium", "high", "xhigh"]);
	assert.deepEqual(levels("claude-haiku-4-5"), ["off", "high"]);
	assert.deepEqual(levels("composer-2.5"), []);
	assert.equal(models.get("claude-opus-5")?.contextWindow, 300_000);
	assert.equal(models.get("gpt-5.2")?.contextWindow, 272_000);
	for (const shipped of SHIPPED) {
		const listed = body.items.find(({ id }) => id === shipped.id)!;
		for (const large of [false, true])
			for (const fast of [false, true])
				for (const level of [undefined, ...LEVELS])
					assert.deepEqual(
						cursorParams(piModel(shipped, large), level, fast),
						cursorParams(piModel(listed, large), level, fast),
						`${shipped.id} at ${level}`,
					);
	}
});

it("takes a model it can't fully read, and drops what is no model", () => {
	assert.deepEqual(modelsOf({ error: "no" }), []);
	const [odd, ...rest] = modelsOf({ items: [{ id: "new-1", variants: [{ params: "?" }] }, { name: "x" }, null] });
	assert.equal(rest.length, 0);
	assert.equal(odd?.displayName, "new-1");
	assert.deepEqual(cursorParams(piModel(odd!), "high"), []);
	const only = piModel({ id: "m", displayName: "M", variants: [{ params: [{ id: "speed", value: "1" }] }] });
	assert.deepEqual(cursorParams(only, undefined), [{ id: "speed", value: "1" }]);
});

it("takes the fast tier and the large window where a model has them", () => {
	for (const item of modelsOf(body)) {
		const large = piModel(item, true);
		assert.ok(large.contextWindow >= piModel(item).contextWindow, item.id);
		for (const level of [undefined, ...LEVELS]) {
			const params = JSON.stringify(cursorParams(large, level, true));
			assert.ok(
				item.variants.some((v) => JSON.stringify(v.params) === params),
				`${item.id} at ${level}: ${params}`,
			);
			if (
				item.variants.some((v) => /"fast","value":"true"/.test(JSON.stringify(v))) &&
				item.id !== "gpt-5.5" &&
				item.id !== "gpt-5.4"
			)
				assert.match(params, /"fast","value":"true"/, item.id);
		}
	}
	const grok = modelsOf(body).find(({ id }) => id === "grok-4.7")!;
	assert.equal(piModel(grok, true).contextWindow, 500_000);
	assert.deepEqual(cursorParams(piModel(grok, true), "high", true), [
		{ id: "context", value: "500k" },
		{ id: "reasoning_effort", value: "high" },
		{ id: "fast", value: "true" },
	]);
	// GPT-5.5 has a fast tier with its small window only: the window wins.
	const gpt = modelsOf(body).find(({ id }) => id === "gpt-5.5")!;
	assert.deepEqual(cursorParams(piModel(gpt, true), "low", true), cursorParams(piModel(gpt, true), "low"));
});
