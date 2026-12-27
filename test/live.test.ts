// The worker's side, the bridge process and Cursor, for real. Opt-in: CURSOR_LIVE=1 (some small Grok requests).

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import type { AssistantMessage, TranscriptContext } from "@earendil-works/pi-roam/v1/worker";
import { Bridge } from "../client.ts";
import { machineKey } from "../key.ts";
import { piModel, SHIPPED } from "../models.ts";

const TEMPERATURES: Record<string, number> = { Paris: 13.7, Rome: 18.4, Oslo: -6.2 };
const skip = process.env.CURSOR_LIVE !== "1";
const tool = (name: string) => ({
	name,
	description: `Gives the current temperature of a city in degrees Celsius (${name}).`,
	parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
});
const INVOICE = readFileSync(new URL("./fixtures/invoice.png", import.meta.url)).toString("base64");

it("answers, calls tools, goes on, rebuilds, sees images and aborts", { skip, timeout: 280_000 }, async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "cursor-live-"));
	const open = () =>
		new Bridge({
			script: fileURLToPath(new URL("../bridge/main.ts", import.meta.url)),
			args: [join(dir, "agents")],
			folder: () => dir,
		});
	let bridge = open();
	t.after(() => {
		bridge.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const model = piModel(SHIPPED[0]!);
	const messages: unknown[] = [
		{
			role: "system",
			content:
				"You are Pi, the agent of Pi Roam. Look current data up with your tools. Give every temperature in degrees Fahrenheit too.",
			toolsAdded: [tool("weather")],
			timestamp: 1,
		},
	];
	const ask = async (what?: unknown, signal?: AbortSignal): Promise<AssistantMessage> => {
		if (what !== undefined) messages.push({ role: "user", content: what, timestamp: Date.now() });
		const from = Date.now();
		const stream = bridge.stream(model, { messages } as unknown as TranscriptContext, {
			apiKey: machineKey()?.key ?? "",
			reasoning: "low",
			...(signal ? { signal } : {}),
		});
		const answer = await stream.result();
		const { input, output, cacheRead, totalTokens } = answer.usage;
		console.log(
			`${((Date.now() - from) / 1000).toFixed(1)}s ${answer.stopReason} in=${input} cached=${cacheRead} out=${output} total=${totalTokens}`,
			answer.errorMessage ?? "",
			JSON.stringify(answer.content.filter((c) => c.type !== "thinking")).slice(0, 300),
		);
		return answer;
	};
	const text = (m: AssistantMessage) => m.content.map((c) => (c.type === "text" ? c.text : "")).join("");
	const answerCalls = (m: AssistantMessage) => {
		messages.push(m);
		for (const c of m.content)
			if (c.type === "toolCall")
				messages.push({
					role: "toolResult",
					toolCallId: c.id,
					toolName: c.name,
					content: [{ type: "text", text: `${TEMPERATURES[String(c.arguments.city)] ?? 0} °C` }],
					isError: false,
					timestamp: Date.now(),
				});
	};
	const settle = async (m: AssistantMessage) => {
		let now = m;
		for (let i = 0; now.stopReason === "toolUse" && i < 5; i++) {
			answerCalls(now);
			now = await ask();
		}
		assert.equal(now.stopReason, "stop", now.errorMessage);
		return now;
	};

	const first = await ask("How warm is it in Paris and Rome right now?");
	assert.equal(first.stopReason, "toolUse", first.errorMessage ?? "no tool call");
	const second = await settle(first);
	assert.match(text(second), /56[.,]7/, "it follows the system prompt");
	assert.match(text(second), /13[.,]7/);
	assert.match(text(second), /18[.,]4/);
	messages.push(second);

	const third = await settle(await ask("Which city did I ask for first? One word."));
	assert.match(text(third), /Paris/);
	messages.push(third);

	// A tool call under way when the bridge restarts: the new agent goes on from the text.
	const fourth = await ask("And in Oslo?");
	assert.equal(fourth.stopReason, "toolUse", fourth.errorMessage ?? "no tool call");
	bridge.close();
	bridge = open();
	const fifth = await settle(fourth);
	assert.match(text(fifth), /6[.,]2/);
	messages.push(fifth);

	const sixth = await settle(
		await ask([
			{ type: "text", text: "What is the total on this invoice?" },
			{ type: "image", data: INVOICE, mimeType: "image/png" },
		]),
	);
	assert.match(text(sixth), /917[.,]35/);
	messages.push(sixth);

	const stop = new AbortController();
	setTimeout(() => stop.abort(), 2_500);
	const aborted = await ask("Write a 2000 word story.", stop.signal);
	assert.equal(aborted.stopReason, "aborted");
	messages.pop();
	const last = await settle(await ask("Say OK."));
	assert.match(text(last), /OK/i);
});
