// The provider kind on a session's worker: pi-ai's provider over the bridge (`client.ts`). One bridge process per worker
// holds the Cursor agents of the session's conversations; it stops with the worker's object.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { createProvider, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HeldThings, type Holding, SessionSettings, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { Bridge } from "./client.ts";
import { CursorKind, LOGIN_KEY, MODEL_BASE_URL, PROVIDER_NAME, PROVIDER_TYPE } from "./contract.ts";
import { cursorPlugin } from "./plugin.ts";

/** The kind's part gives the agent nothing: it only holds the provider thing. */
const NOTHING = {};

export default defineFacet((host, self) => {
	thingHarness(self, CursorKind, () => NOTHING);
	// The bridge's script in this plugin's folder: the facet's loader binds `pluginFile` to it.
	const script = pluginFile("bridge/main.ts");
	contribute(host, cursorPlugin.id("bridge"), (part) => {
		const runtime = part.registry(WorkerRuntime);
		const settings = part.registry(SessionSettings);
		const held = part.registry(HeldThings);
		const bridge = part.open(
			async () =>
				new Bridge({
					script,
					args: [join(runtime.value.dir, "cursor-agents")],
					folder: () => workingFolder(settings.value, held.value),
				}),
			(opened) => opened.close(),
		);
		const provider = createProvider({
			id: PROVIDER_TYPE,
			name: PROVIDER_NAME,
			baseUrl: MODEL_BASE_URL,
			// pi-ai needs a key to count the provider as signed in. The bridge reads the real one.
			auth: {
				apiKey: { name: "Cursor API key of this machine", resolve: async () => ({ auth: { apiKey: LOGIN_KEY } }) },
			},
			models: [],
			api: {
				stream: (model, context, options) => bridge.value.stream(model, context, options),
				streamSimple: (model, context, options) => bridge.value.stream(model, context, options),
			},
		});
		part.contribute(ModelProviderCode, [{ kind: CursorKind.name, load: async () => provider }]);
	});
});

/** The folder Cursor names to the model: the session's when it is on this machine, else the home folder. */
function workingFolder(settings: SessionSettings | undefined | null, holding: Holding | undefined | null): string {
	const location = settings?.known === true ? settings.location : null;
	if (location !== null && onThisDevice(location.machine, holding) && existsSync(location.folder))
		return location.folder;
	return homedir();
}

/** Whether machine `machine` is This device, as the agent holds it. */
function onThisDevice(machine: string, holding: Holding | undefined | null): boolean {
	for (const things of holding?.things.values() ?? [])
		if (things.some((t) => t.thing === machine && t.kind === ThisDevice.name)) return true;
	return false;
}
