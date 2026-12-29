// The in-memory store of the Cursor SDK's state.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { LocalAgentDocument, LocalAgentRunDocument } from "@cursor/sdk";
import { memoryStore } from "../bridge/store.ts";

const agent = (agentId: string, updatedAt = 1): LocalAgentDocument => ({
	agentId,
	cwd: "/w",
	status: "idle",
	createdAt: 1,
	updatedAt,
});
const run = (runId: string, agentId: string): LocalAgentRunDocument => ({
	runId,
	agentId,
	turnNumber: 1,
	status: "running",
	createdAt: 1,
	updatedAt: 1,
});

it("keeps no log of the stream: the SDK must not write each piece of text", () => {
	assert.equal(memoryStore().persistRunEvents, false);
});

it("keeps, changes, lists and deletes agents and runs", async () => {
	const { agents, runs } = memoryStore();
	assert.equal(await agents.get({ agentId: "a" }), null);
	await agents.create({ agent: agent("a") });
	await agents.update({ agent: { ...agent("a", 2), status: "running" } });
	await agents.create({ agent: agent("b") });
	assert.equal((await agents.get({ agentId: "a" }))?.status, "running");
	assert.deepEqual(
		(await agents.list()).items.map((a) => a.agentId),
		["a", "b"],
	);
	await runs.create({ run: run("r1", "a") });
	await runs.create({ run: run("r2", "b") });
	await runs.update({ run: { ...run("r1", "a"), status: "finished" } });
	assert.equal((await runs.get({ agentId: "a", runId: "r1" }))?.status, "finished");
	assert.equal(await runs.get({ agentId: "b", runId: "r1" }), null, "another agent's run");
	assert.equal((await runs.list({ filter: { agentIds: ["b"] } })).items.length, 1);
	await runs.delete({ filter: { agentIds: ["a"] } });
	await agents.delete({ filter: { agentIds: ["a"] } });
	assert.equal(await runs.get({ agentId: "a", runId: "r1" }), null);
	assert.equal(await agents.get({ agentId: "a" }), null);
	assert.notEqual(await agents.get({ agentId: "b" }), null);
});

it("keeps checkpoints by agent", async () => {
	const { checkpoints } = memoryStore();
	const data = new Uint8Array([1, 2]);
	await checkpoints.create({ agentId: "a", blobId: "x", data });
	await checkpoints.create({ agentId: "a", blobId: "y", data });
	await checkpoints.create({ agentId: "b", blobId: "x", data });
	assert.deepEqual(await checkpoints.get({ agentId: "a", blobId: "x" }), data);
	assert.equal(await checkpoints.get({ agentId: "b", blobId: "y" }), null);
	assert.deepEqual((await checkpoints.list({ filter: { agentIds: ["a"] } })).items, ["x", "y"]);
	await checkpoints.delete({ filter: { agentIds: ["a"], blobIds: ["x"] } });
	assert.equal(await checkpoints.get({ agentId: "a", blobId: "x" }), null);
	assert.notEqual(await checkpoints.get({ agentId: "b", blobId: "x" }), null);
});
