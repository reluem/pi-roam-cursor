# Cursor

A [Pi Roam](https://pi.dev) plugin that gives your Pi the Grok and Composer models of your Cursor account, through the
[Cursor SDK](https://www.npmjs.com/package/@cursor/sdk).

Pi Roam keeps its own agent loop, tools and compaction. Cursor is only the model transport: its own shell, file, web and
subagent tools are off.

This is an independent project. Neither Cursor nor xAI made it or endorses it.

| Model | Thinking levels | Context |
| --- | --- | --- |
| Grok 4.7 | low, medium, high, xhigh | 256k |
| Grok 4.6 | low, medium, high, xhigh | 256k |
| Grok 4.5 | low, medium, high | 256k |
| Composer 2.5 | none to choose | 200k |

## Requirements

- Pi Roam 1.12 or newer.
- A Cursor API key: a user key from **Cursor Dashboard → API Keys**. The sign-in of the Cursor app does not work here.
- Node.js with npm on the machine that runs your Pi: Pi installs the plugin's packages with them.

Tested on Linux (x64).

## Install

On the Plugins page of your Pi, choose **Add plugin** and enter the address, or run:

```sh
pi-roam plugin install https://github.com/reluem/pi-roam-cursor
```

Then give it your key, in one of two ways, on the machine that runs your Pi:

- **With the pi CLI:** run `pi`, then `/login`, and choose Cursor (it needs the `pi-cursor-sdk` extension). The plugin
  reads the key from pi's `auth.json`. If you use Cursor in pi already, there is nothing to do.
- **With the environment:** set `CURSOR_API_KEY` for the Pi Roam server, for example in your login shell's profile, and
  restart Pi. It wins over the pi CLI's key.

The plugin adds the model provider **Cursor** to Global: every session of your Pi can use its models. Choose one in a
session or under **Session defaults**.

## Good to know

- **Billing.** Cursor bills your account. Pi shows a cost of 0, because the plugin does not know your prices: see your
  usage in the Cursor dashboard. The fast tier and Max mode are never used.
- **Privacy.** Your messages, Pi's instructions, tool definitions and tool results go to Cursor. While a conversation
  runs, the Cursor SDK keeps its state in the session worker's private folder; the plugin deletes it afterwards. The
  plugin never shows the key on the page or gives it to a model.
- **Everyone in your Pi shares the key.** Whoever uses these models in your Pi uses your Cursor account.
- **Instructions.** Cursor allows a custom system prompt only for enabled accounts. So Pi's instructions go in the first
  message of a conversation, and a model may follow them less strictly than a real system prompt.
- **New agents.** After a restart, a compaction, or a message you send while tools run, a new Cursor agent gets the
  conversation so far as text. That costs some more input tokens.
- **Token counts** of answers that end in tool calls are estimates: Cursor reports them only after the tools ran.
- **More models** of your Cursor account: add them to `models.ts` in a copy of this repository.

## How it works

The session's worker starts one bridge process (`bridge/main.ts`), which runs the Cursor SDK. Pi Roam's tools are
custom tools of a local Cursor agent. When the model calls one, the answer to Pi Roam ends with the tool call, and the
Cursor run waits. Pi Roam runs the tool, and its next request brings the result that lets the run go on.

## Development

Use the Node.js version in `package.json`.

```sh
npm install --ignore-scripts
npm run check      # types, Biome, pi-roam plugin check
npm test           # no account needed
npm run check:install  # installs the last commit as Pi Roam does, and starts it
npm run test:live  # real requests on your Cursor account: about ten small Grok calls
```

Try a local copy with `pi-roam plugin install /path/to/pi-roam-cursor`.

## Credits

`client.ts`, `worker.ts` and `bridge/util.ts` are adapted from
[pi-roam-claude-sub](https://github.com/svensvx/pi-roam-claude-sub) by Sven Schnieders (MIT). The idea to run Cursor as a
model provider for pi comes from [pi-cursor-sdk](https://github.com/fitchmultz/pi-cursor-sdk).

[MIT](LICENSE). The Cursor SDK has its own license and terms.
