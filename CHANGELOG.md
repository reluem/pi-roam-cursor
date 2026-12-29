# Changelog

## [0.4.1] - 2026-12-29

### Fixed

- Long answers seemed to hang and wrote huge amounts to the disk (hundreds of gigabytes in hours), also after they had
  ended, and slowed down the other Cursor agents of the session. The Cursor SDK's state now stays in memory.

## [0.4.0] - 2026-12-27

### Added

- **Fast** and **Large context** in the provider's settings, both off at first because they use up a plan faster.

### Changed

- Cursor is part of Grok now: the page and the README lead to the API keys at grok.com, and say how plans count the usage.

## [0.3.0] - 2026-12-27

### Added

- Every model of your Cursor account: Claude, GPT, Gemini, Kimi, GLM and more, beside Grok and Composer. Turn off **All
  models** in the provider's settings to keep Grok and Composer only.
- The models come from Cursor's own list, read again every 4 hours and with **Refresh models**: a new model shows up
  without an update of the plugin.

## [0.2.0] - 2026-12-27

### Added

- Enter your Cursor API key in the provider's settings. Pi checks it with Cursor and keeps it encrypted in its vault;
  an admin can replace or remove it there.

### Changed

- The models show up only once there is a key, so a new Pi does not start on a model that can't answer.
- `CURSOR_API_KEY` and the key of the pi CLI still work, when no key is entered in the settings.

## [0.1.0] - 2026-12-27

### Added

- Grok 4.7, 4.6, 4.5 and Composer 2.5 through the Cursor SDK.
