// What each side may import: Pi Roam bundles the facets, so they must not import the Cursor SDK. The bridge runs under
// plain Node from an install without Pi Roam, so it imports Pi Roam's types only.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { it } from "node:test";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

it("keeps the Cursor SDK out of the facets and Pi Roam out of the bridge", () => {
	for (const file of [
		"server.ts",
		"worker.ts",
		"web.tsx",
		"client.ts",
		"contract.ts",
		"messages.ts",
		"models.ts",
		"key.ts",
	])
		assert.doesNotMatch(read(file), /from "@cursor\//, file);
	for (const file of [...readdirSync(new URL("../bridge/", import.meta.url)).map((f) => `bridge/${f}`), "key.ts"])
		assert.doesNotMatch(read(file), /^import (?!type )[^;]*from "@earendil-works\//m, file);
});

it("names one version everywhere", () => {
	const { version } = JSON.parse(read("package.json"));
	assert.equal(JSON.parse(read("plugin.json")).version, version);
	assert.ok(read("CHANGELOG.md").includes(`## [${version}]`));
});
