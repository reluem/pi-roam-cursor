// The Cursor API key when none is entered in Settings: `CURSOR_API_KEY`, else the one the pi CLI keeps (`/login`, Cursor),
// read again at each use; and the check of a key a person enters.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

type Env = Readonly<Record<string, string | undefined>>;

/** A key found on this machine, and where. */
export type FoundKey = { readonly key: string; readonly from: "environment" | "pi" };

/** This machine's key; `undefined` when there is none, or when the pi CLI has it as a `$NAME` or `!command` form. */
export function machineKey(env: Env = process.env): FoundKey | undefined {
	const own = env.CURSOR_API_KEY?.trim();
	if (own) return { key: own, from: "environment" };
	const dir = env.PI_CODING_AGENT_DIR?.trim().replace(/^~(?=$|\/)/, homedir()) || join(homedir(), ".pi", "agent");
	try {
		const auth = JSON.parse(readFileSync(join(dir, "auth.json"), "utf8")) as {
			cursor?: { type?: unknown; key?: unknown };
		};
		const key = auth.cursor?.type === "api_key" ? auth.cursor.key : undefined;
		return typeof key === "string" && key.length > 0 && !/^[$!]/.test(key) ? { key, from: "pi" } : undefined;
	} catch {
		return undefined;
	}
}

/** How long the check of a key may take. */
const CHECK_MS = 15_000;

/** Asks Cursor whether it takes `key`, by listing the models: that costs nothing. */
export async function checkKey(
	key: string,
	signal?: AbortSignal,
	request: typeof fetch = fetch,
): Promise<"accepted" | "rejected" | "unreachable"> {
	// A key with a line break or the like can't be one, and must not reach a header.
	if (!/^[\x21-\x7e]+$/.test(key)) return "rejected";
	const timeout = AbortSignal.timeout(CHECK_MS);
	try {
		const response = await request("https://api.cursor.com/v1/models", {
			headers: { authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` },
			signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
		});
		await response.body?.cancel();
		if (response.ok) return "accepted";
		return response.status === 401 || response.status === 403 ? "rejected" : "unreachable";
	} catch {
		return "unreachable";
	}
}
