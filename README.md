# Cursor

Use the models of your Cursor account in [Pi Roam](https://pi.dev): **Grok**, **Composer**, Claude, GPT, Gemini and more.
Install the plugin, paste an API key, pick a model.

Cursor is part of Grok now, and its docs call it Grok Build. Your Cursor account and API keys keep working here.

<img src="https://raw.githubusercontent.com/reluem/pi-roam-cursor/main/docs/connect.jpg" alt="The settings of the Cursor provider: create an API key, then paste it." width="420">

## Get started

1. **Install.** On the Plugins page of your Pi, choose **Add plugin** and enter:

   ```text
   https://github.com/reluem/pi-roam-cursor
   ```

   Or in a terminal: `pi-roam plugin install https://github.com/reluem/pi-roam-cursor`.

2. **Create a key** at [grok.com/dashboard/api-keys](https://grok.com/dashboard/api-keys): a user key.
3. **Connect.** In your Pi, open the settings of **Global**, choose **Cursor**, then **Enter API key**, and paste it. Pi
   checks the key with Cursor and keeps it encrypted in its vault.
4. **Choose a model** in a session, or for all new ones under **Session defaults**.

You need Pi Roam 1.12 or newer, and Node.js with npm on the machine that runs your Pi. Tested on Linux (x64).

## Models

The plugin offers what Cursor lists for your account, about 60 models at the time of writing, each with its own thinking
levels. The list is read again every 4 hours; **Refresh models** in the provider's settings reads it at once.

Too many? Turn off **All models** in the settings of the provider: only Grok and Composer stay.

Two more switches are off at first, because they use up your plan faster:

- **Fast:** the same model on faster servers, where Cursor offers it. Grok 4.7 then costs 2 times as much, Composer 2.5
  up to 6 times.
- **Large context:** the larger window of a model with two sizes, 1M tokens for most and 500k instead of 256k for Grok
  4.7, at twice the price.

They work with Pi's own tools, subagents, images and compaction. Cursor's own shell, file, web and subagent tools are
off: what an agent may do stays decided in your Pi.

## Questions

**What does it cost?** The usage counts toward your plan, as in the Cursor app; see it at
[grok.com/dashboard](https://grok.com/dashboard). By Cursor's
[pricing page](https://cursor.com/docs/models-and-pricing) as of December 2026:

| Plan | Grok and Composer | Claude, GPT, Gemini and others |
| --- | --- | --- |
| Pro, Pro+, Ultra (older Cursor plans) | included, monthly | included, a monthly pool of their own |
| Plus (The X Subscription) | included, weekly | not available |
| Premium and up (The X Subscription) | included, weekly | list price, from prepaid credit |

Pi shows a cost of 0, because the plugin does not know your plan.

**Does a key from console.x.ai work?** No. That one is for the Grok API, which is billed apart from your plan.

**Who can use my key?** Everyone whose sessions in your Pi may use the provider, on your Cursor account. Only an admin
of the provider can replace or remove the key, and nobody can read it back from the page.

**What does Cursor get?** Your messages, Pi's instructions, the tool definitions and the tool results. While a
conversation runs, the Cursor SDK keeps its state in a private folder on your machine; the plugin deletes it afterwards.

**"Cursor does not accept this API key"?** Use a user key from
[grok.com/dashboard/api-keys](https://grok.com/dashboard/api-keys), copied whole. Keys from console.x.ai, team admin keys
and the login of the Cursor app do not work.

**No Cursor models in the picker?** There is no key yet: the models show up once you are connected.

**A listed model fails?** Your plan may not include it or its settings (thinking level, Fast), or it is an old model that
its maker no longer serves well. Choose another one.

**Which model does a new session use?** The one under **Session defaults**. While none is set, Pi takes the first by name
of the nearest provider: Cursor's **Auto**, which picks a model for you.

**Can I set the key without the page?** Yes. Without a key from the settings, the plugin uses `CURSOR_API_KEY` from the
environment of the Pi Roam server, then the Cursor key of the pi CLI, if you use Cursor there.

## Limits

- Cursor allows a custom system prompt only for some accounts. So Pi's instructions go in the first message of a
  conversation, and a model may follow them less strictly.
- After a restart, a compaction, or a message you send while tools run, Cursor gets the conversation so far as text. That
  costs some more input tokens.
- Token counts of answers that end in tool calls are estimates.

## Development

The session's worker starts a bridge process (`bridge/main.ts`) that runs the Cursor SDK. Pi Roam's tools are custom tools
of a local Cursor agent: when the model calls one, the answer to Pi Roam ends with the call and the Cursor run waits
until Pi Roam's next request brings the result. `models.ts` turns Cursor's model list into
Pi's models.

```sh
npm install --ignore-scripts
npm run check          # types, Biome, pi-roam plugin check
npm test               # no account needed
npm run check:install  # installs the last commit as Pi Roam does, and starts it
npm run test:live      # about ten small Grok requests on your Cursor account (CURSOR_API_KEY)
```

## Credits

An independent project: neither Cursor nor xAI made it or endorses it. `client.ts`, `worker.ts` and `bridge/util.ts` are
adapted from [pi-roam-claude-sub](https://github.com/svensvx/pi-roam-claude-sub) by Sven Schnieders. Running Cursor as a
model provider was first done for the pi CLI by [pi-cursor-sdk](https://github.com/fitchmultz/pi-cursor-sdk).

[MIT](LICENSE). The Cursor SDK has its own license and terms.
