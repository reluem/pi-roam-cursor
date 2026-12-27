// Cursor's model list as Pi's models: every thinking level gets settings that Cursor takes, and never the dearer ones.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { type CursorModel, cursorParams, modelsOf, piModel, SHIPPED } from "../models.ts";

const body = JSON.parse(readFileSync(new URL("./fixtures/models.json", import.meta.url), "utf8")) as {
	readonly items: readonly CursorModel[];
};
const LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;

it("sends only settings that Cursor lists, never the fast tier or Max mode", () => {
	const models = modelsOf(body);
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
	const models = new Map(modelsOf(body).map((m) => [m.id, m]));
	const levels = (id: string) =>
		Object.entries(models.get(id)?.thinkingLevelMap ?? {}).flatMap(([level, on]) => (on === null ? [] : [level]));
	assert.deepEqual(levels("grok-4.7"), ["low", "medium", "high", "xhigh"]);
	assert.deepEqual(levels("gpt-5.5"), ["off", "low", "medium", "high", "xhigh"]);
	assert.deepEqual(levels("claude-haiku-4-5"), ["off", "high"]);
	assert.deepEqual(levels("composer-2.5"), []);
	assert.equal(models.get("claude-opus-5")?.contextWindow, 300_000);
	assert.equal(models.get("gpt-5.2")?.contextWindow, 272_000);
	for (const shipped of SHIPPED) {
		const listed = models.get(shipped.id)!;
		assert.equal(shipped.contextWindow, listed.contextWindow, shipped.id);
		for (const level of [undefined, ...LEVELS])
			assert.deepEqual(cursorParams(shipped, level), cursorParams(listed, level), `${shipped.id} at ${level}`);
	}
});

it("takes a model it can't fully read, and drops what is no model", () => {
	assert.deepEqual(modelsOf({ error: "no" }), []);
	const [odd, ...rest] = modelsOf({ items: [{ id: "new-1", variants: [{ params: "?" }] }, { name: "x" }, null] });
	assert.equal(rest.length, 0);
	assert.equal(odd?.name, "new-1");
	assert.deepEqual(cursorParams(odd!, "high"), []);
	const only = piModel({ id: "m", displayName: "M", variants: [{ params: [{ id: "speed", value: "1" }] }] });
	assert.deepEqual(cursorParams(only, undefined), [{ id: "speed", value: "1" }]);
});
