// The provider kind on the page: its title and icon, its status line and its Settings part.

import { Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	NeurologyIcon,
	RowList,
	type ThingSettingsProps,
	thingPage,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { ModelsRow } from "@earendil-works/pi-roam/v1/web/providers";
import { CursorKind } from "./contract.ts";
import { messages } from "./messages.ts";

const STATUS_READ = ["info"] as const;
export const SETTINGS_READ = ["info", "models"] as const;

export default defineFacet((_host, self) => {
	thingPage(self, CursorKind, {
		title: messages.message("kindTitle"),
		icon: NeurologyIcon,
		views: [],
		configuration: true,
		status: { component: CursorStatus, read: STATUS_READ },
		settings: { component: CursorSettings, read: SETTINGS_READ },
	});
	self.contribute(Translations, messages.translations);
});

export function CursorStatus({ held }: ThingSettingsProps<typeof CursorKind, typeof STATUS_READ>) {
	const { t } = useMessages(messages);
	return <Text>{held.data.info.status === "signedIn" ? t("statusReady") : t("statusNoKey")}</Text>;
}

export function CursorSettings({ held }: ThingSettingsProps<typeof CursorKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" gap="small">
			<RowList>
				<ModelsRow models={held.data.models.rows} providerName={held.data.info.providerName} />
			</RowList>
			<Text>{t("signInNote")}</Text>
			<Text>{t("costNote")}</Text>
		</Stack>
	);
}
