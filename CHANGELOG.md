# Changelog

All notable changes to this project are documented here. This project uses
[Semantic Versioning](https://semver.org/).

## [0.1.2] - 2026-12-17

First public release.

### Added

- In-composer live dictation for DeepSeek Harness, built on the official Voice input plugin's speech Remote.
- Local mode: CPU-only SenseVoice updates while speaking, with a final pass when the current utterance pauses or the user stops.
- API mode: DeepSeek speech recognition in non-overlapping chunks sealed by silence or an approximately 4-second limit, so the same audio is not uploaded repeatedly.
- Microphone selection with browser-local persistence; follows the system default by default.
- Guided local-model preparation with download progress, automatic return to idle, and retry after failures.
- Revision-guarded editing that preserves the draft prefix, suffix, and selection; manual edits and submissions stop dictation safely.
- Cancellation and restoration of the original selection, with English and Chinese UI strings, README files, and an original icon.
- Dependency-free unit tests covering WAV encoding, resampling, live replacement, API chunk boundaries, cancellation, conflicts, and provider error handling.

### Fixed

- Pass the explicit optional `downloadSource` argument required by the generated `speech.prepare` Remote so local model preparation can start.
- Access the dotted `remote.speech` service through its injected Client scope.

### Known limitations

- Local partial text is a provisional hypothesis; pauses produce the final pass. Sending immediately after speaking may submit the provisional text.
- API mode is phrase-level near-real-time because the DeepSeek speech endpoint accepts complete recordings rather than a streaming audio protocol.
- The plugin depends on the official Voice input bundle remaining enabled for its recognizers, credentials, and model cache.
