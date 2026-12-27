// The provider's key on the server: the one a person entered (in Pi's vault, bound to the provider), else this
// machine's (`key.ts`). The sign-in flow only asks for the key; it is checked and kept when the provider adopts it.

import { type Ctx, invalid, type PiRoamPrincipal, PluginError, type ThingId } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import type { CredentialFlow } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { CursorKind } from "./contract.ts";
import { listModels, machineKey } from "./key.ts";
import { messages } from "./messages.ts";

/** The provider's sign-in flow: one method, a typed key. */
export const cursorFlow: CredentialFlow = {
	flow: flowOf(CursorKind),
	methods: [{ method: "api_key", label: messages.message("methodKey") }],
	failures: "own",
	run: async (interaction) => {
		const key = await interaction.prompt({ type: "secret", message: "Cursor API key" });
		return { key: key.trim() };
	},
};

/** The key of a finished sign-in once Cursor took it; refused in the person's words otherwise. */
export async function acceptedKey(credential: unknown, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	const key = (credential as { readonly key?: unknown } | null)?.key;
	const answer = typeof key === "string" ? (await listModels(key, ctx.abortSignal)).kind : "rejected";
	if (answer === "listed") return key as string;
	throw invalid("args", `cursor: the key was ${answer}`, {
		message: messages.message(answer === "rejected" ? "keyRejected" : "keyUnchecked"),
	});
}

/** The key for one request of provider `thing`, whose entered key is `token`'s (`null`: none entered). */
export async function requestKey(thing: ThingId, token: string | null, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	if (token !== null) {
		const stored = await withSecret(
			await ctx.get(Secrets, {}),
			{ thing, token },
			(bytes) => JSON.parse(new TextDecoder().decode(bytes)) as string,
			ctx,
		);
		return stored;
	}
	const found = machineKey();
	if (found !== undefined) return found.key;
	throw new PluginError("reluem.cursor.no-key", "cursor: no API key", { message: messages.message("keyMissing") });
}
