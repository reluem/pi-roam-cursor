import { cursorPlugin } from "./plugin.ts";

export const messages = cursorPlugin.messages({
	en: {
		kindTitle: "Cursor",
		statusReady: "Uses the Cursor API key on this machine",
		statusNoKey: "No Cursor API key on this machine",
		signInNote:
			"The key is the one of the pi CLI (run pi in a terminal on this machine, then /login and choose Cursor), or CURSOR_API_KEY in the server's environment.",
		costNote: "Cursor bills the usage. Pi shows no prices for these models.",
		fixedModels: "The models come with the plugin: there is no list to refresh.",
	},
	de: {
		kindTitle: "Cursor",
		statusReady: "Nutzt den Cursor-API-Key auf diesem Gerät",
		statusNoKey: "Kein Cursor-API-Key auf diesem Gerät",
		signInNote:
			"Der Key kommt aus der pi-CLI (im Terminal auf diesem Gerät pi ausführen, dann /login und Cursor wählen) oder aus CURSOR_API_KEY in der Umgebung des Servers.",
		costNote: "Cursor rechnet die Nutzung ab. Pi zeigt für diese Modelle keine Preise.",
		fixedModels: "Die Modelle kommen mit dem Plugin: Es gibt keine Liste zum Aktualisieren.",
	},
});
