<div align="center">

<img src="assets/icon-256.png" width="112" alt="Live Voice Input icon: a microphone and sound waves on a dark blue rounded tile">

# Live Voice Input

**Speak. Watch the words arrive. Keep thinking.**

Real-time voice dictation for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) — live local transcription while you talk, plus a cost-aware API mode.

[![CI](https://github.com/northernmountai8n/dsh-live-voice-input/actions/workflows/ci.yml/badge.svg)](https://github.com/northernmountai8n/dsh-live-voice-input/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-%5E0.3.0--rc.3-4d6bfe.svg)](package.json)

English | [简体中文](README.zh.md)

<img src="assets/screenshot-active.png" width="928" alt="Live Voice Input listening in local mode inside the DSH composer, with the recognized Chinese text already visible in the draft">

<sub>A real local-mode capture in DSH Desktop: the draft is updating while the microphone is still listening.</sub>

</div>

## Inspired by xQc's livestreams

Watching **xQc** vibe-code with AI on stream made the idea click: talking to the
computer should feel like an input method, not like filling out a recording
form. In that workflow the words show up while the thought is still in the air.
The official DSH voice input instead makes you record, click stop, and only then
shows the transcript. This community plugin closes that gap for DeepSeek
Harness.

This project is an independent implementation inspired by that livestream
workflow. It is **not** the tool xQc uses and is not affiliated with, sponsored
by, or endorsed by xQc.

## What you get

- **Words appear while you speak.** Local mode refreshes the current utterance
  about every 0.65 seconds instead of waiting for you to click confirm.
- **Local or API, your choice.** Use free-on-CPU SenseVoice locally, or DeepSeek
  cloud speech recognition when you prefer it. The mode is one click away beside
  the composer microphone.
- **Cost-aware API mode.** Each API chunk is sent **once**, with no overlap. It
  is not quietly re-uploading the same sentence every second to fake streaming.
- **A microphone picker built in.** Use the system default or choose a specific
  input device; the choice is remembered in the browser.
- **Safe draft editing.** Live replacements touch only the range owned by the
  current dictation. Text before the caret, suffix text, and a pre-existing
  selection are preserved. Manual edits, undo, or sending stops dictation before
  it can overwrite your words.
- **Reuses DSH's official speech stack.** No duplicated model downloader, no
  stored credentials, no browser speech service, and no runtime npm dependencies.
- **Bilingual UI and docs.** 简体中文 / English, with light/dark theme-token
  styling.

<p align="center"><img src="assets/screenshot-idle.png" width="720" alt="Idle composer controls: microphone, microphone picker, Local / API switch"></p>

## Two transcription modes

| | **Local** (default) | **API** |
| --- | --- | --- |
| Recognizer reused | Official `sensevoice-local` — SenseVoiceSmall + Silero VAD | Official `deepseek-asr` — DeepSeek speech recognition |
| Where processing happens | DSH Host CPU | DeepSeek speech endpoint |
| How text appears | Re-runs the growing current utterance about every **0.65 s**; finalizes after about 0.65 s of silence, or when you stop | Waits for a natural pause or about **4 s**, sends that phrase once, and appends it when the result returns |
| Feel | Word-by-word-ish live replacement | Phrase-level near-real-time append |
| Audio sent to the cloud | None | Only the sealed chunks |
| Cost | Local CPU only | Billed by the official DeepSeek provider by audio duration |
| Best for | Privacy, offline-ish use, saving API spend | Higher convenience when local CPU is slow or unavailable |

### Why API mode is chunked instead of token-streamed

DeepSeek's speech endpoint accepts a **complete recording**; it has no streaming
caption protocol. Re-sending a growing buffer every second would look smoother
but bill the same seconds many times. This plugin instead detects the end of a
spoken phrase and sends that chunk once. The audio ranges are disjoint, so the
billed audio is essentially the duration of your speech, not a multiple of it.
That is the trade-off: API mode has phrase-level latency, while local mode gives
continuous live updates at no API audio cost.

Local mode *does* re-run inference on the current utterance as it grows — that
is local CPU work, not billed API audio. Once the utterance is finalized it is
not sent again. A nonstop utterance longer than about 12 s is finalized at a
hard boundary and a new one begins, so a syllable at that boundary can
occasionally be lost or repeated.

## Requirements

- DeepSeek Harness **0.3.0-rc.3** or a compatible 0.3.x release. The manifest
  declares `engines.dsh: ^0.3.0-rc.3`; this is the version line the plugin was
  built and tested against.
- The official **Voice input** plugin (`@deepseek-ai/dsh-experimental-voice-input-bundle`)
  enabled in the same profile. It supplies the `speech` Remote, both recognizers,
  model cache, account login, and API key handling.
- For **Local**: a prepared SenseVoice model. The first click offers **Prepare
  local model**; the official provider downloads and verifies about 240 MB of
  weights, vocabulary, and VAD assets into the DSH home cache.
- For **API**: a DeepSeek account signed in inside DSH or a DeepSeek API key
  configured in DSH model settings.
- Microphone permission for DSH.

## Install

### From GitHub

```sh
dsh plugin --profile web add github:northernmountai8n/dsh-live-voice-input
```

Use the profile you actually run (for example `desktop`) in place of `web`.
The package is pure JavaScript with no build step, native module, install
script, or runtime dependencies.

### Prebuilt tarball

Download the version-free tarball from the
[latest GitHub Release](https://github.com/northernmountai8n/dsh-live-voice-input/releases/latest/download/dsh-live-voice-input.tgz)
and install that file with your DSH plugin command, or use DSH's local-plugin
installer.

### From a local checkout / DSH Desktop

```sh
git clone https://github.com/northernmountai8n/dsh-live-voice-input.git
```

Then open **Plugins → Add plugin** in DSH, choose the checked-out directory, and
enable **Live voice input**. Enable the official **Voice input** plugin as well.

### Community plugin markets

Listings in [dshmarket](https://github.com/dsh-market/dsh-market) and the
catalog at [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)
are driven by the public catalog entry for this repository. When the listing is
available, search for **Live Voice Input** in the market or under **Voice &
Audio** in the catalog. Until then, the GitHub and tarball installs above work
without waiting for review.

## Quick start

1. Enable **Voice input** (official) and **Live Voice Input** (this plugin) in
   DSH. Keep both on.
2. Click the **microphone** next to the composer. Local is selected by default.
3. First local use only: click **Prepare local model** in the message that
   appears, wait for the progress indicator, and start dictation when the normal
   controls return. The model is cached for later; there is nothing else to
   install.
4. Speak normally. Watch the text in the draft box update before you stop.
5. To finish and keep the text, click the filled **stop** button. Keep talking
   and it keeps appending. To discard the whole session, click **×**, or press
   `Esc` while the toolbar is focused.
6. To change the input device, open the **sliders icon** next to the microphone
   and select the microphone that is actually capturing your voice.

The mic button stops while the composer is in a read-only state. After a normal
stop, or after an automatic conflict/error stop, the idle controls or retry
controls let you start again deliberately; the microphone never reopens on its
own.

### Keyboard and mouse

| Control | Action |
| --- | --- |
| Microphone button | Start live dictation with the selected mode |
| Sliders icon | Choose a microphone input |
| Local / API | Switch recognizer while idle |
| Filled stop circle | Finish the last phrase, keep the transcript |
| × or `Esc` while the toolbar is expanded | Cancel; remove the text owned by this dictation and restore the original plain-text selection |

## How it works

```text
┌──────────────────────── DSH Web / Desktop renderer ────────────────────────┐
│ Microphone → Web Audio PCM → resampler → 16 kHz mono PCM16               │
│                                                  │                         │
│                     ┌────────────────────────────┴─────────────┐           │
│                     │                                          │           │
│              Local mode                               API mode            │
│   growing current utterance                 energy VAD seals a phrase      │
│   every ~0.65 s, single-flight             on pause or ~4 s, once         │
│                     │                                          │           │
│                     └───────────────┬──────────────────────────┘           │
│                                     ▼                                      │
│                official speech Remote → speechToText                       │
│                                     │                                      │
│            ┌────────────────────────┴──────────────────────┐               │
│            ▼                                               ▼               │
│   sensevoice-local (Host CPU)                     deepseek-asr (cloud)     │
│            │                                               │               │
│            └────────────────────────┬──────────────────────┘               │
│                                     ▼                                      │
│          revision-guarded draft insert at the captured selection           │
└────────────────────────────────────────────────────────────────────────────┘
```

- **Audio path.** `getUserMedia` → Web Audio `ScriptProcessorNode` (zero-gain
  sink, never played back) → streaming linear resampler → canonical 16 kHz
  mono PCM16 WAV → base64 → official `speech` Remote.
- **Voice activity segmentation.** A small adaptive RMS threshold on the local
  machine decides when speech/voice is present. It only triggers clause
  boundaries; it is not a second speech model. Tune-free factory defaults are
  about 650 ms pause / 12 s max per local utterance and 450 ms pause / 4 s max
  per API chunk.
- **Draft ownership.** `inputActions.captureInsertion()` gives a revision-tagged
  selection. Each update is `inputActions.insertText(newTranscript, span)` with
  the previous provisional range; a revision mismatch aborts instead of
  overwriting newer user text. Cancellation puts the original plain-text
  selection back. No synthetic keyboard events and no direct DOM text edits.
- **Reused official interface.** The plugin is a Host no-op plus a browser module.
  It mounts the official `ctx.remote.speech` namespace and calls
  `catalog`, `transcribe`, and `prepare`. Provider readiness, model downloads,
  DeepSeek credentials, billing, and failure classification all stay in the
  official plugin.
- **UI ownership.** It shadows the official microphone slot at a lower priority
  so there is one coherent microphone control. Disable this plugin to get the
  official click-stop UI back; the official plugin remains untouched.

## Accuracy and limitations

This is a fast first public release; it is honest about what it is not.

- **Local partial text is provisional.** SenseVoice runs on the growing
  utterance and the last partial is replaced by a final pass after the pause (or
  when you stop). If you press Send immediately after finishing, you can send
  the provisional text before the final pass completes.
- **Segmented decoding can lose a boundary syllable.** Nonstop speech is cut at
  the hard maximum; short pauses or a full stop naturally avoid this.
- **CPU speed matters.** The first local request wakes the worker and may take a
  few seconds. Each later partial re-runs on the current utterance, so long
  sentences cost more CPU per refresh than short ones.
- **API mode is phrase-level, not token-level.** It trades a little latency for
  not paying for the same audio repeatedly.
- **No full-utterance punctuation polish or grammar rewrite.** Text is the
  recognizer's output, not an LLM-rewritten transcript, to keep it immediate and
  predictable.
- Not provided: wake words, always-on background recording, automatic Send,
  transcript history, cloud sync, speaker diarization, or a transcript editor.
- Accuracy optimization is an active next step: provisional stabilization,
  overlap/windowing refinements, and optional higher-accuracy local settings.

### Troubleshooting

| Symptom | What to try |
| --- | --- |
| “Local model is not prepared” | Click **Prepare local model** in the bar and keep the model folder in the DSH cache. The progress message updates and the toolbar returns to idle automatically when ready. A failed download can be retried from the same bar. |
| Status says listening, but no words appear | Open the **sliders** mic picker and choose your real microphone. Systems with a muted USB mic alongside a built-in array (common on desktops/laptops) may default to the silent one. |
| API asks to sign in | Sign in to DeepSeek inside DSH or configure a DeepSeek API key in model settings, then reopen the plugin. API provider errors are displayed in the bar; already inserted text is kept. |
| Local text changes while I speak | Expected: it is a provisional hypothesis replaced as the utterance grows and again on the final pass. Pause briefly or use API mode if that matters for your workflow. |
| Nothing shows after a long pause with API mode | Check that the official Voice input plugin is still enabled and that a DeepSeek credential is available. The plugin never falls back from Local to a paid API on its own. |
| I want the original microphone behavior back | Disable **Live Voice Input**; the official **Voice input** plugin keeps working. |

## Privacy, permissions, and security

- Microphone access is requested only after **you click** the microphone.
- **Local mode** sends audio only to the local DSH Host's SenseVoice provider.
  It does not upload audio to a cloud API.
- **API mode** sends audio to the configured DeepSeek speech endpoint while you
  choose API mode and dictate. That usage uses your existing DeepSeek account
  or key and is billed by the official provider. There is no silent fallback
  between modes.
- Audio and transcripts are transient. This plugin writes neither to disk. It
  stores only two non-secret preferences in `localStorage`: the chosen mode and
  the selected microphone device ID.
- It contains no analytics, telemetry, network calls to other hosts, remote
  scripts, or runtime npm dependencies. It has no install scripts.
- Reported security issues: see [SECURITY.md](SECURITY.md) for private reporting.

## Development

Requirements: Node.js 22 or newer (Node 24 is used on the maintainer machine).
There are **no** runtime, dev, or peer dependencies to install.

```sh
cd dsh-live-voice-input
npm test          # dependency-free unit tests
npm run check     # syntax checks + tests
npm pack --dry-run  # prepack runs check; inspect publishable files
```

Project layout:

```text
.
├── client.js             # browser module: capture, VAD, LiveEngine, React controls, i18n
├── index.js              # Host no-op entry (official providers supply the backend)
├── cordis.patch.yml      # DSH bundle entry
├── locale/{en,zh}.json   # plugin inventory title/description
├── icon.svg              # original vector icon
├── screenshots.json      # storefront screenshot manifest
├── assets/               # real UI captures and PNG icon for storefronts
├── test/engine.test.cjs  # Node test suite with fake capture/transcriber
└── .github/workflows/    # CI and GitHub Release packaging
```

The unit suite covers canonical WAV encoding, 48 kHz and 44.1 kHz streaming
resampling, provisional replacement, selection/suffix preservation, local pause
finalization, in-flight stop reuse, API non-overlap and ordering, cancellation
restoration, external-edit safety, provider error handling, the `prepare`
Remote's two-argument contract, and microphone `deviceId` forwarding.

The README screenshots are real captures of the plugin running in DSH Desktop on
Windows with the local provider. The visual style uses DSH theme tokens; the
tested desktop was in its dark theme.

## Contributing

Issues and focused pull requests are welcome. Keep the zero-dependency runtime
promise, add a unit test for engine changes, and do not add network calls,
unrequested credential storage, or synthetic keyboard hacks. See
[CONTRIBUTING.md](CONTRIBUTING.md) if a longer note is useful.

## Credits and license

- Inspired by **xQc's** livestreamed AI vibe-coding workflow. No affiliation,
  sponsorship, or endorsement is implied.
- Built on the official DeepSeek Harness speech interfaces and providers:
  `dsh-experimental-speech-to-text`, `dsh-experimental-speech-to-text-sensevoice`,
  `dsh-speech-to-text-deepseek`, and `dsh-experimental-api-speech-to-text`.
- SenseVoice and the native inference runtime are owned by their respective
  upstream projects; this repository does not redistribute model files.
- This project is [MIT licensed](LICENSE).
