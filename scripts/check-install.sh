#!/bin/sh
# Installs the committed files as Pi Roam does (no dev or peer packages, no install scripts) and starts the bridge there:
# a package that only a development install has must not be missing in a Pi.
set -eu
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
git archive HEAD | tar -x -C "$dir"
(cd "$dir" && npm install --omit=dev --legacy-peer-deps --ignore-scripts --no-audit --no-fund)
cat > "$dir/start.mjs" <<'JS'
import { fork } from "node:child_process";
const bridge = fork("./bridge/main.ts", ["./state"], { env: { ...process.env, CURSOR_API_KEY: "" , PI_CODING_AGENT_DIR: "/nowhere" } });
const request = { model: "grok-4.7", params: [], systemPrompt: "", tools: [], messages: [{ role: "user", content: "Hi", timestamp: 1 }], folder: "." };
const timer = setTimeout(() => { console.error("the bridge did not answer"); process.exit(1); }, 30_000);
bridge.on("exit", (code) => { console.error(`the bridge stopped (${code})`); process.exit(1); });
bridge.on("message", ({ event }) => {
	// Without a key, the answer is the bridge's own words: it runs, with the Cursor SDK loaded.
	const ok = event.type === "error" && /no API key/.test(event.message.errorMessage);
	console.log(ok ? "the installed bridge runs" : JSON.stringify(event));
	clearTimeout(timer);
	bridge.removeAllListeners("exit");
	bridge.kill();
	process.exit(ok ? 0 : 1);
});
bridge.send({ type: "request", id: 1, request });
JS
cd "$dir" && node start.mjs
