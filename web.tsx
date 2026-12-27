// The provider kind on the page: its title and icon, its status line, and its Settings part: connecting with a Cursor
// API key, then where the key comes from, the models and what they cost.

import { Link, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { type AttemptId, flowOf } from "@earendil-works/pi-roam/v1/auth";
import {
	ActionRow,
	ErrorLine,
	KeyIcon,
	NeurologyIcon,
	RowList,
	SwitchRow,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { ModelsRefreshedRow, ModelsRow } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import { CursorKind, PROVIDER_NAME } from "./contract.ts";
import { messages } from "./messages.ts";

const STATUS_READ = ["keyFrom"] as const;
const SETTINGS_READ = ["info", "models", "keyFrom", "allModels", "extras", "modelsRefreshedAt"] as const;

const DASHBOARD = "https://grok.com/dashboard/api-keys";
const KEY_TEXT = { stored: "keyStored", environment: "keyEnvironment", pi: "keyPi" } as const;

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

function CursorStatus({ held }: ThingSettingsProps<typeof CursorKind, typeof STATUS_READ>) {
	const { t } = useMessages(messages);
	return <Text>{t(held.data.keyFrom === "none" ? "notConnected" : "connected")}</Text>;
}

function CursorSettings({ held, readOnly }: ThingSettingsProps<typeof CursorKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const { info, models, keyFrom, allModels, extras, modelsRefreshedAt } = held.data;
	const choose = readOnly ? undefined : held.can.choose?.setAllModels;
	const spend = readOnly ? undefined : held.can.spend?.setExtras;
	const refresh = readOnly ? undefined : held.can.manage?.refreshModels;
	const signIn = readOnly ? undefined : held.can.manage?.signInAgain;
	const remove = readOnly ? undefined : held.can.key?.removeKey;
	const saving = useAction(held);
	const removing = useAction(held);
	const choosing = useAction(held);
	const spending = useAction(held);
	const refreshing = useAction(held);
	// A key that was not taken spends its attempt: the form starts over, with the reason under it.
	const [round, setRound] = useState(0);
	const save = async (attempt: AttemptId) => {
		if (signIn === undefined) return;
		await saving.run((ctx) => signIn({ attempt }, ctx));
		setRound((n) => n + 1);
	};
	const form = (label: string, press: "button" | "row") => (
		<SignInForm
			flow={flowOf(CursorKind)}
			Icon={KeyIcon}
			key={`${keyFrom}-${round}`}
			label={label}
			name={PROVIDER_NAME}
			onDone={(attempt) => void save(attempt)}
			press={press}
		/>
	);
	if (keyFrom === "none")
		return (
			<Stack align="stretch" gap="small">
				<Text>{t("connectLead")}</Text>
				{signIn === undefined ? (
					<Text>{t("askAdmin")}</Text>
				) : (
					<>
						<Text>{t("stepCreate")}</Text>
						<Link href={DASHBOARD} rel="noopener noreferrer" target="_blank">
							{t("openDashboard")}
						</Link>
						<Text>{t("stepPaste")}</Text>
						{form(t("connect"), "button")}
						<ErrorLine text={saving.error} />
					</>
				)}
				<Text>{t("costNote")}</Text>
			</Stack>
		);
	return (
		<Stack align="stretch" gap="small">
			<RowList>
				<ModelsRow models={models.rows} providerName={info.providerName} />
				<SwitchRow
					checked={allModels}
					description={t("allModelsHint")}
					disabled={choosing.pending}
					label={t("allModels")}
					onChange={choose === undefined ? undefined : (on) => void choosing.run((ctx) => choose({ on }, ctx))}
				/>
				{(["fast", "largeContext"] as const).map((extra) => (
					<SwitchRow
						checked={extras[extra]}
						description={t(`${extra}Hint`)}
						disabled={spending.pending}
						key={extra}
						label={t(extra)}
						onChange={
							spend === undefined ? undefined : (on) => void spending.run((ctx) => spend({ [extra]: on }, ctx))
						}
					/>
				))}
				<ModelsRefreshedRow
					refresh={
						refresh === undefined
							? undefined
							: { run: () => void refreshing.run((ctx) => refresh({}, ctx)), pending: refreshing.pending }
					}
					refreshedAt={modelsRefreshedAt}
				/>
				<ValueRow label={t("key")} value={t(KEY_TEXT[keyFrom])} />
			</RowList>
			<ErrorLine text={choosing.error ?? spending.error ?? refreshing.error} />
			{signIn === undefined ? null : form(t(keyFrom === "stored" ? "replaceKey" : "ownKey"), "row")}
			<ErrorLine text={saving.error} />
			{keyFrom !== "stored" || remove === undefined ? null : (
				<RowList>
					<ActionRow
						danger
						disabled={removing.pending}
						label={t("removeKey")}
						onChoose={() => void removing.run((ctx) => remove({}, ctx))}
					/>
				</RowList>
			)}
			<ErrorLine text={removing.error} />
			<Text>{t("costNote")}</Text>
		</Stack>
	);
}
