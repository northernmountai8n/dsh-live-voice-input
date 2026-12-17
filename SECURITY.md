# Security notes

## Reporting

Please report a vulnerability privately through this repository's GitHub
Security advisories rather than a public issue. Include the affected version
and a minimal reproduction; never attach API keys, account cookies, or other
credentials.

## Data flow and permissions

- The plugin requests microphone access only after the user clicks its
  microphone button. It does not provide an always-on or wake-word mode.
- Captured PCM stays in the page memory and in the local DSH Host while it is
  being transcribed. The plugin does not write audio or transcript files.
- In **Local** mode, audio is transcribed by the official local SenseVoice
  provider on the DSH Host. It is not uploaded to a cloud API by this plugin.
- In **API** mode, text is sent only after the user selects API and starts
  dictation. The official DeepSeek provider uploads audio chunks to the
  configured DeepSeek speech endpoint under the user's existing DeepSeek
  account or API key. Those requests are billed by audio duration.
- The plugin itself stores only the chosen `local` / `api` mode and the
  browser's chosen microphone device ID in `localStorage`. It does not store
  credentials. Account tokens, API keys, and model downloads remain owned by
  DeepSeek Harness and its official Voice input plugin.
- The browser bundle has no build-time or runtime npm dependencies. It uses the
  Host APIs exposed through the official `speech` Remote and the public
  composer draft actions.

Model files and third-party licenses are supplied by the official Voice input
plugin, not fetched or redistributed by this repository.
