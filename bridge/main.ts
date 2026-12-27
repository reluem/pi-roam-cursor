// The bridge process: it runs the Cursor SDK for one session's worker. Pi Roam bundles a plugin's facets, and the SDK
// needs its files on disk, so the worker forks this plain Node process and talks to it on Node's IPC channel.
//
// Argument: a private folder for the agents' state.

import { rmSync } from "node:fs";
import { cursorKey } from "../key.ts";
import type { FromBridge, ToBridge } from "./protocol.ts";
import { CursorProvider } from "./provider.ts";

const dir = process.argv[2];
if (dir === undefined || process.send === undefined) {
	process.stderr.write("cursor bridge: start it from the plugin's worker\n");
	process.exit(2);
}
// What a bridge that crashed left behind: one worker has one bridge.
rmSync(dir, { recursive: true, force: true });

const provider = new CursorProvider({ dir, key: () => cursorKey() });
const requests = new Map<number, AbortController>();
let ending = false;

function send(message: FromBridge): void {
	if (process.connected && !ending) process.send?.(message);
}

process.on("message", (message: ToBridge) => {
	if (message.type === "abort") {
		requests.get(message.id)?.abort();
		return;
	}
	if (ending) return;
	const { id, request } = message;
	const controller = new AbortController();
	requests.set(id, controller);
	void provider
		.request(request, (event) => send({ type: "event", id, event }), controller.signal)
		.finally(() => requests.delete(id));
});

function end(code: number): void {
	if (ending) return;
	ending = true;
	setTimeout(() => process.exit(code), 5_000).unref();
	void provider.shutdown().finally(() => process.exit(code));
}

process.on("disconnect", () => end(0));
process.on("SIGTERM", () => end(0));
process.on("SIGINT", () => end(0));
process.on("uncaughtException", (error) => {
	process.stderr.write(`cursor bridge: ${error.stack ?? String(error)}\n`);
	end(1);
});
process.on("unhandledRejection", (error) => {
	process.stderr.write(`cursor bridge: unhandled rejection: ${String(error)}\n`);
});
