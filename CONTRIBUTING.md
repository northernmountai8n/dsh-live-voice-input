# Contributing

Thanks for taking a look. This is a small, dependency-free DSH plugin, and the
goal is to keep it easy to audit and install.

## Ground rules

- Keep the runtime dependency-free and install-script-free. The browser bundle
  should use only the injected DSH services and the `react` module provided by
  the Client loader.
- Do not add hidden network calls, telemetry, credential storage, or synthetic
  keyboard input. Transcription goes only through the official `speech` Remote.
- Add or update a test in `test/engine.test.cjs` for engine changes.
- Run `npm run check` before opening a pull request. No `npm install` is needed.
- Keep the UI inside the declared DSH slot and use theme tokens; do not style
  the host or edit other plugins' DOM.
- Update both `README.md` and `README.zh.md` when behavior or setup changes.
- Never attach audio recordings, real API keys, account cookies, or private
  transcripts to an issue or pull request.

## Good first issue: accuracy

The engine is deliberately a small, readable state machine. Useful next steps
are stabilizing provisional local text across refreshes, choosing better cut
points for long utterances, and exposing opt-in accuracy settings without
changing the default privacy/cost behavior. Include a synthetic unit test; do
not tune against a single user's microphone only.

## Marketplace submissions

The public catalog source is the YAML entry in
`awesome-dsh-plugin/awesome-dsh-plugin`, not this repository. Keep the listing
description short and factual. Release assets use the version-free filename
`dsh-live-voice-input.tgz` so `releases/latest/download/` links remain stable.
