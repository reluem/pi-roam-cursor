# Cursor

Use the models of your Cursor account in [Pi Roam](https://pi.dev): **Grok**, **Composer**, Claude, GPT, Gemini and more.
Install the plugin, paste a Cursor API key, pick a model.

<img src="https://raw.githubusercontent.com/reluem/pi-roam-cursor/main/docs/connect.jpg" alt="The settings of the Cursor provider: create an API key in the Cursor dashboard, then paste it." width="420">

## Get started

1. **Install.** On the Plugins page of your Pi, choose **Add plugin** and enter:

   ```text
   https://github.com/reluem/pi-roam-cursor
   ```

   Or in a terminal: `pi-roam plugin install https://github.com/reluem/pi-roam-cursor`.

2. **Create a key.** In the [Cursor dashboard](https://cursor.com/dashboard), under **API Keys**, create a user key.
3. **Connect.** In your Pi, open the settings of **Global**, choose **Cursor**, then **Enter API key**, and paste it. Pi
   checks the key with Cursor and keeps it encrypted in its vault.
4. **Choose a model** in a session, or for all new ones under **Session defaults**.

You need Pi Roam 1.12 or newer, and Node.js with npm on the machine that runs your Pi. Tested on Linux (x64).

## Models

The plugin offers what Cursor lists for your account, about 60 models at the time of writing, each with its own thinking
levels. The list is read again every 4 hours; **Refresh models** in the provider's settings reads it at once.

Too many? Turn off **All models** in the settings of the provider: only Grok and Composer stay.

They work with Pi's own tools, subagents, images and compaction. Cursor's own shell, file, web and subagent tools are
off: what an agent may do stays decided in your Pi.

## Questions

**What does it cost?** Cursor bills the usage to your account; see it in the Cursor dashboard. Pi shows a cost of 0,
because the plugin does not know your prices. Models differ a lot in price. The fast tier and Max mode are never used,
so a model with two context sizes runs with the smaller one (mostly 272k or 300k tokens).

**Who can use my key?** Everyone whose sessions in your Pi may use the provider, on your Cursor account. Only an admin
of the provider can replace or remove the key, and nobody can read it back from the page.

**What does Cursor get?** Your messages, Pi's instructions, the tool definitions and the tool results. While a
conversation runs, the Cursor SDK keeps its state in a private folder on your machine; the plugin deletes it afterwards.

**"Cursor does not accept this API key"?** Use a user key from **API Keys**, copied whole. The login of the Cursor app and
team admin keys do not work.

**No Cursor models in the picker?** There is no key yet: the models show up once you are connected.

**A listed model fails?** Cursor also lists some older models that their maker no longer serves well. Choose a newer one.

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
