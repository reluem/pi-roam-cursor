// The Cursor API key: `CURSOR_API_KEY`, else the one the pi CLI keeps (`/login`, Cursor). The pi CLI's file is read
// again at each use, so a new key there needs no restart.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

type Env = Readonly<Record<string, string | undefined>>;

/** The key; `undefined` when there is none, or when the pi CLI has it as a `$NAME` or `!command` form. */
export function cursorKey(env: Env = process.env): string | undefined {
	const own = env.CURSOR_API_KEY?.trim();
	if (own) return own;
	const dir = env.PI_CODING_AGENT_DIR?.trim().replace(/^~(?=$|\/)/, homedir()) || join(homedir(), ".pi", "agent");
	try {
		const auth = JSON.parse(readFileSync(join(dir, "auth.json"), "utf8")) as {
			cursor?: { type?: unknown; key?: unknown };
		};
		const key = auth.cursor?.type === "api_key" ? auth.cursor.key : undefined;
		return typeof key === "string" && key.length > 0 && !/^[$!]/.test(key) ? key : undefined;
	} catch {
		return undefined;
	}
}
