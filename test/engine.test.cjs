/**
 * Dependency-free tests for the pure live-dictation engine in client.js.
 *
 * Run: node --test plugins/live-voice-input/test/engine.test.cjs
 *
 * Real microphone capture and the real speech Remote are browser/DSH boundary
 * concerns and are verified separately in the installed app. Everything here
 * drives the production LiveEngine with a fake microphone capture and a fake
 * transcription adapter shaped like the official speech Remote result.
 */
const { test, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

let definition
const reactStub = {
  createElement() { return null },
  Fragment: Symbol('Fragment'),
  useEffect() {},
  useLayoutEffect() {},
  useRef() {},
  useState() {},
}
globalThis.window = { __ModuleLoader__: { load(value) { definition = value } } }
const clientPath = path.resolve(__dirname, '..', 'client.js')
vm.runInThisContext(fs.readFileSync(clientPath, 'utf8'), { filename: clientPath })
assert.equal(definition.id, 'dsh-live-voice-input')
const plugin = definition.factory((name) => {
  if (name === 'react') return reactStub
  throw new Error(`unexpected client import: ${name}`)
})
const T = plugin.__test

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(predicate, label = 'condition', timeoutMs = 2500) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return
    await wait(3)
  }
  throw new Error(`timed out waiting for ${label}`)
}

class FakeEditor {
  constructor(text, selectionStart = text.length, selectionEnd = selectionStart) {
    this.text = text
    this.selStart = selectionStart
    this.selEnd = selectionEnd
    this.rev = 0
    this.phase = 'plain'
  }

  snapshot() {
    return { draft: this.text, draftRev: this.rev, phase: this.phase }
  }

  captureInsertion() {
    return { start: this.selStart, end: this.selEnd, draftRev: this.rev }
  }

  insertText(text, span) {
    if (span.draftRev !== this.rev) return false
    if (span.start < 0 || span.end > this.text.length || span.start > span.end) return false
    this.text = this.text.slice(0, span.start) + text + this.text.slice(span.end)
    this.rev += 1
    this.selStart = this.selEnd = span.start + text.length
    return true
  }

  type(text) {
    this.text += text
    this.rev += 1
  }
}

class FakeCapture {
  constructor(callbacks) {
    this.callbacks = callbacks
    this.started = false
    this.stopped = false
    this.disposed = false
  }
  async start() { this.started = true }
  push(samples) { this.callbacks.onAudio(samples) }
  async stop() { this.stopped = true }
  async dispose() { this.disposed = true }
}

function tone(samples = 800, amplitude = 0.2, frequency = 220) {
  const values = new Int16Array(samples)
  for (let i = 0; i < samples; i += 1) {
    values[i] = Math.round(Math.sin(2 * Math.PI * frequency * i / 16000) * amplitude * 32767)
  }
  return values
}

function silence(samples = 800) {
  return new Int16Array(samples)
}

function deferredTranscriber() {
  const calls = []
  function transcribe(request, signal) {
    return new Promise((resolve, reject) => {
      const bytes = Buffer.from(request.audioBase64, 'base64')
      const call = { request, signal, sampleCount: (bytes.length - 44) / 2, resolve, reject }
      calls.push(call)
      signal.addEventListener('abort', () => {
        const error = new Error('aborted')
        error.name = 'AbortError'
        reject(error)
      }, { once: true })
    })
  }
  return { calls, transcribe }
}

function makeEngine({ editor, mode, timing, fake = deferredTranscriber(), getInput = null }) {
  let capture
  const updates = []
  const finishes = []
  const engine = new T.LiveEngine({
    mode,
    providerId: T.providerIdFor(mode),
    language: 'auto',
    inputActions: editor,
    transcribe: fake.transcribe,
    getInput: getInput || (() => editor.snapshot()),
    timings: timing,
    createCapture(callbacks) { capture = new FakeCapture(callbacks); return capture },
    onUpdate(snapshot) { updates.push(snapshot) },
    onFinish(result) { finishes.push(result) },
  })
  // Hand tests a stable handle; the real capture is created inside start().
  const handle = {
    push(samples) { handle.capture.push(samples) },
    get capture() { return capture },
    get started() { return capture && capture.started },
    get stopped() { return capture && capture.stopped },
    get disposed() { return capture && capture.disposed },
  }
  activeEngines.push(engine)
  return { engine, fake, updates, finishes, capture: handle }
}

const activeEngines = []
afterEach(() => {
  for (const engine of activeEngines.splice(0)) engine.dispose({ restore: false })
})

// ------------------------------------------------------------------- pure helpers

test('canonical WAV encoding is little-endian 16 kHz mono PCM16', () => {
  const pcm = new Int16Array([0, 3276, 32767, -32768, 1, -1])
  const wav = T.encodeWav(pcm, 1, 5)
  const view = new DataView(wav.buffer)
  const ascii = (from, length) => Buffer.from(wav.subarray(from, from + length)).toString('ascii')
  assert.equal(wav.length, 44 + 4 * 2)
  assert.equal(ascii(0, 4), 'RIFF')
  assert.equal(view.getUint32(4, true), wav.length - 8)
  assert.equal(ascii(8, 4), 'WAVE')
  assert.equal(ascii(12, 4), 'fmt ')
  assert.equal(view.getUint32(16, true), 16)
  assert.equal(view.getUint16(20, true), 1)
  assert.equal(view.getUint16(22, true), 1)
  assert.equal(view.getUint32(24, true), 16000)
  assert.equal(view.getUint32(28, true), 32000)
  assert.equal(view.getUint16(32, true), 2)
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(ascii(36, 4), 'data')
  assert.equal(view.getUint32(40, true), 8)
  assert.deepEqual([0, 1, 2, 3].map((i) => view.getInt16(44 + i * 2, true)), [3276, 32767, -32768, 1])
})

test('base64 round-trip preserves WAV bytes', () => {
  const original = T.encodeWav(new Int16Array(8000).fill(1234))
  assert.deepEqual(Buffer.from(T.bytesToBase64(original), 'base64'), Buffer.from(original))
})

test('streaming resampler handles 48 kHz and non-integer 44.1 kHz ratios across blocks', () => {
  const input16k = new Int16Array(50)
  for (let i = 0; i < input16k.length; i += 1) input16k[i] = i * 500
  const bytes = T.encodeWav(input16k)
  // Decode the 16 kHz PCM16 samples back to floats the way a mic block is shaped.
  const floats = Float32Array.from(input16k, (value) => value / 32767)
  const cube = T.createResampler(48000, 16000)
  const input48k = new Float32Array(floats.length * 3)
  for (let i = 0; i < input48k.length; i += 1) input48k[i] = floats[Math.floor(i / 3)]
  const out = []
  for (let at = 0; at < input48k.length; at += 4096) out.push(...cube(input48k.subarray(at, Math.min(at + 4096, input48k.length))))
  assert.ok(out.length >= input16k.length - 1)
  for (let n = 1; n < input16k.length - 1; n += 1) {
    assert.ok(Math.abs(out[n] - input16k[n]) <= 1, `48k sample ${n}: ${out[n]} vs ${input16k[n]}`)
  }

  const odd = T.createResampler(44100, 16000)
  const sine = new Float32Array(44100).fill(0).map((_, i) => 0.25 * Math.sin(2 * Math.PI * 440 * i / 44100))
  let output = new Int16Array(0)
  for (let at = 0; at < sine.length; at += 4096) {
    const piece = odd(sine.subarray(at, Math.min(at + 4096, sine.length)))
    const joined = new Int16Array(output.length + piece.length)
    joined.set(output)
    joined.set(piece, output.length)
    output = joined
  }
  assert.ok(Math.abs(output.length - 16000) <= 2, `expected ~16000 samples, got ${output.length}`)
  assert.ok(output.every((value) => Number.isFinite(value)), 'no NaN or undefined samples at block boundaries')
  assert.ok(output.some((value) => Math.abs(value) > 5000), 'resampled signal is audible')
  assert.ok(bytes.length > 44)
})

test('transcript joining is natural for Chinese and English', () => {
  assert.equal(T.joinTranscripts(['你好', '世界']), '你好世界')
  assert.equal(T.joinTranscripts(['你好。', '世界！']), '你好。世界！')
  assert.equal(T.joinTranscripts(['hello', 'world']), 'hello world')
  assert.equal(T.joinTranscripts(['Hello,', 'world!']), 'Hello, world!')
  assert.equal(T.joinTranscripts(['打开', 'API 设置']), '打开API 设置')
  assert.equal(T.joinTranscripts(['  first  ', '', '  second ']), 'first second')
  assert.equal(T.joinTranscripts(['\uFFFC', '\uE100']), '')
})

test('official provider ids and failure codes are mapped', () => {
  assert.equal(T.providerIdFor('local'), 'sensevoice-local')
  assert.equal(T.providerIdFor('api'), 'deepseek-asr')
  assert.equal(T.failureCode({ code: 'speech/transcription-failed', details: { code: 'quota-exceeded' } }), 'quota-exceeded')
  assert.equal(T.failureCode({ code: 'timeout' }), 'timeout')
  assert.equal(T.failureCode({ code: 'speech/invalid-audio' }), undefined)
})

test('feedback bars keep a microphone restart except while preparation is pending', () => {
  assert.equal(T.canRestartFromFeedback(null), true)
  assert.equal(T.canRestartFromFeedback({ kind: 'message', text: '检测到草稿被手动修改，实时听写已停止；已输入的转写保留在草稿中。' }), true)
  assert.equal(T.canRestartFromFeedback({ kind: 'message', waitForReady: true }), false)
  assert.equal(T.canRestartFromFeedback({ kind: 'preparing', waitForReady: true }), false)
  assert.equal(T.canRestartFromFeedback({ kind: 'preparing' }), false)
})

test('speech Remote adapter passes both positional prepare arguments through the injected scope', async () => {
  let registration
  let prepareArgs
  let catalogReads = 0
  const scope = {
    remote: {
      speech: {
        async catalog() { catalogReads += 1; return { ok: true, value: { providers: [], selection: { providerId: 'sensevoice-local', language: 'auto' } } } },
        async transcribe(request, signal) { return { ok: true, value: { text: 'ok', seconds: 0.1 } } },
        async prepare(...args) { prepareArgs = args; return { ok: true, value: undefined } },
      },
    },
    slots: {
      inject(name, callback) { assert.equal(name, 'conversation.input.activity'); callback() },
      register(options, component) { registration = { options, component }; return () => {} },
    },
  }
  const ctx = {
    effect(fn) { assert.equal(typeof fn(), 'function') },
    locale: { register() { return () => {} } },
    remote: { speech: { async prepare() { throw new Error('outer ctx must not be used for dotted Remote access') } } },
    inject(names, callback) { assert.deepEqual(names, ['remote.speech', 'slots', 'locale']); callback(scope) },
  }
  plugin.apply(ctx)
  assert.ok(registration)
  assert.equal(registration.options.priority, -10, 'shadows the official click-record-then-confirm microphone')
  assert.equal(typeof registration.component, 'function')
  const actions = registration.options.inject()
  await actions.loadCatalog()
  assert.equal(catalogReads, 1)
  await actions.prepare('sensevoice-local')
  assert.equal(prepareArgs.length, 2, 'generated Remote arity guard requires the optional second positional argument')
  assert.equal(prepareArgs[0], 'sensevoice-local')
  assert.equal(prepareArgs[1], undefined)
})

test('microphone capture passes the chosen deviceId and releases the track', async () => {
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const previousAudioContext = globalThis.window.AudioContext
  const calls = []
  let stopped = 0
  const track = { stop() { stopped += 1 }, addEventListener() {} }
  const node = () => ({ connect() {}, disconnect() {} })
  class FakeAudioContext {
    constructor() { this.sampleRate = 48000; this.state = 'running'; this.destination = {} }
    createMediaStreamSource() { return node() }
    createScriptProcessor() { return Object.assign(node(), { onaudioprocess: null }) }
    createGain() { return Object.assign(node(), { gain: { value: 1 } }) }
    async resume() {}
    async close() { this.state = 'closed' }
  }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        async getUserMedia(constraints) {
          calls.push(constraints)
          return { getTracks: () => [track], getAudioTracks: () => [track] }
        },
      },
    },
  })
  globalThis.window.AudioContext = FakeAudioContext
  try {
    const capture = new T.MicCapture(() => {}, () => {}, 'realtek-mic-id')
    await capture.start()
    assert.equal(calls.length, 1)
    assert.equal(calls[0].video, false)
    assert.equal(calls[0].audio.deviceId.exact, 'realtek-mic-id')
    assert.equal(calls[0].audio.echoCancellation, true)
    await capture.stop()
    assert.equal(stopped, 1)
  } finally {
    if (previousNavigator) Object.defineProperty(globalThis, 'navigator', previousNavigator)
    else delete globalThis.navigator
    if (previousAudioContext === undefined) delete globalThis.window.AudioContext
    else globalThis.window.AudioContext = previousAudioContext
  }
})

// ------------------------------------------------------------------- local engine

test('local mode replaces provisional text while speaking and finalizes at a pause without touching the suffix', async () => {
  const editor = new FakeEditor('前缀 尾', 3, 3)
  const { engine, fake, capture } = makeEngine({
    editor, mode: 'local',
    timing: { pauseMs: 40, maxMs: 1000, intervalMs: 20, minFirstMs: 20, minNewMs: 20, pauseTailMs: 20, tickMs: 3 },
  })
  await engine.start()
  assert.equal(engine.phase, 'listening')
  assert.equal(editor.text, '前缀 尾')
  assert.equal(engine.expectedRev, 0)

  capture.push(tone(800))
  await waitFor(() => fake.calls.length === 1, 'first local partial request')
  assert.equal(fake.calls[0].sampleCount, 800)
  assert.equal(fake.calls[0].request.providerId, 'sensevoice-local')
  assert.equal(fake.calls[0].request.language, 'auto')
  // Nothing is inserted until the recognizer actually returns text.
  assert.equal(editor.text, '前缀 尾')
  fake.calls[0].resolve({ text: '你' })
  await waitFor(() => editor.text === '前缀 你尾', 'first provisional text')
  assert.equal(engine.phase, 'listening')

  // The next local request re-recognizes the GROWING current utterance on CPU.
  capture.push(tone(800))
  await waitFor(() => fake.calls.length === 2, 'second local partial request')
  assert.equal(fake.calls[1].sampleCount, 1600)
  fake.calls[1].resolve({ text: '你好' })
  await waitFor(() => editor.text === '前缀 你好尾', 'replaced provisional text')
  assert.equal(engine.phase, 'listening')

  // A pause seals the utterance; its final result replaces the provisional text in place.
  capture.push(silence(800))
  await waitFor(() => fake.calls.length === 3, 'final request after pause')
  assert.equal(fake.calls[2].sampleCount, 1920, 'voices 1600 + pause tail 320')
  fake.calls[2].resolve({ text: '你好。' })
  await waitFor(() => engine.segments.length === 1 && engine.segments[0].final && engine.inFlight === null && engine.current === null, 'first utterance committed')
  await waitFor(() => editor.text === '前缀 你好。尾', 'final punctuation in draft')
  assert.equal(engine.phase, 'listening', 'still listening for the next phrase')

  // A new utterance is appended after the committed phrase; old text is not re-sent as one growing buffer.
  capture.push(tone(800))
  await waitFor(() => fake.calls.length === 4, 'third utterance first partial')
  assert.equal(fake.calls[3].sampleCount, 800)
  fake.calls[3].resolve({ text: '世界' })
  await waitFor(() => editor.text === '前缀 你好。世界尾', 'second utterance provisional')

  // Stop immediately while a new voiced chunk is still only buffered: it becomes the final pass.
  capture.push(tone(800))
  engine.requestStop()
  await waitFor(() => fake.calls.length === 5, 'final request on stop')
  assert.equal(fake.calls[4].sampleCount, 1600)
  fake.calls[4].resolve({ text: '世界！' })
  const result = await engine.finishedPromise
  assert.equal(result.reason, 'done')
  assert.equal(result.text, '你好。世界！')
  assert.equal(editor.text, '前缀 你好。世界！尾')
  assert.equal(engine.segments.length, 2)
  assert.deepEqual(engine.segments.map((segment) => [segment.start, segment.end]), [[0, 1920], [2400, 4000]])
  assert.ok(capture.stopped, 'microphone capture is stopped after finishing')
  assert.ok(capture.stopped || capture.disposed)
  assert.equal(fake.calls.length, 5, 'no extra retry or duplicate final request')
})

test('stopping while a local request is in flight reuses that result as the final text', async () => {
  const editor = new FakeEditor('Answer: ')
  const { engine, fake, capture } = makeEngine({
    editor, mode: 'local',
    timing: { pauseMs: 100, maxMs: 1000, intervalMs: 10, minFirstMs: 10, minNewMs: 10, pauseTailMs: 20, tickMs: 3 },
  })
  await engine.start()
  capture.push(tone(800))
  await waitFor(() => fake.calls.length === 1, 'in-flight partial')
  engine.requestStop()
  assert.equal(engine.phase, 'finishing')
  fake.calls[0].resolve({ text: 'ready.' })
  const result = await engine.finishedPromise
  assert.equal(result.reason, 'done')
  assert.equal(editor.text, 'Answer: ready.')
  assert.equal(fake.calls.length, 1, 'the request already covering the whole utterance is final')
})

test('cancel removes only this dictation and restores the originally selected text', async () => {
  const editor = new FakeEditor('Keep old tail', 5, 8)
  const { engine, fake, capture } = makeEngine({
    editor, mode: 'local',
    timing: { pauseMs: 100, maxMs: 1000, intervalMs: 10, minFirstMs: 10, minNewMs: 10, pauseTailMs: 20, tickMs: 3 },
  })
  await engine.start()
  assert.equal(engine.originalSelection, 'old')
  capture.push(tone(800))
  await waitFor(() => fake.calls.length === 1, 'partial before cancel')
  fake.calls[0].resolve({ text: 'new words' })
  await waitFor(() => editor.text === 'Keep new words tail', 'provisional before cancel')
  engine.cancel()
  const result = await engine.finishedPromise
  assert.equal(result.reason, 'cancel')
  assert.equal(editor.text, 'Keep old tail')
  assert.equal(engine.hasInserted, false)
  // That recognizer call had already settled; the only remaining job is restoring the draft.
  assert.equal(fake.calls.length, 1)
})

test('a manual edit or submission stops dictation and never overwrites the change', async () => {
  const editor = new FakeEditor('Origin')
  const { engine, fake, capture } = makeEngine({
    editor, mode: 'local',
    timing: { pauseMs: 100, maxMs: 1000, intervalMs: 10, minFirstMs: 10, minNewMs: 10, pauseTailMs: 20, tickMs: 3 },
  })
  await engine.start()
  capture.push(tone(800))
  await waitFor(() => fake.calls.length === 1, 'partial for conflict test')
  editor.type(' + user')
  assert.equal(engine.observeInput(editor.snapshot()), false)
  const result = await engine.finishedPromise
  assert.equal(result.reason, 'conflict')
  assert.equal(editor.text, 'Origin + user')
  assert.equal(fake.calls[0].signal.aborted, true)
  // A late network result cannot touch the draft after ownership ended.
  fake.calls[0].resolve({ text: 'late text' })
  await wait(15)
  assert.equal(editor.text, 'Origin + user')

  const secondEditor = new FakeEditor('Draft')
  const second = makeEngine({
    editor: secondEditor, mode: 'local',
    timing: { pauseMs: 100, maxMs: 1000, intervalMs: 10, minFirstMs: 10, minNewMs: 10, pauseTailMs: 20, tickMs: 3 },
  })
  await second.engine.start()
  second.capture.push(tone(800))
  await waitFor(() => second.fake.calls.length === 1, 'partial for locked test')
  secondEditor.phase = 'sending'
  assert.equal(second.engine.observeInput(secondEditor.snapshot()), false)
  assert.equal((await second.engine.finishedPromise).reason, 'locked')
  assert.equal(secondEditor.text, 'Draft')
})

// --------------------------------------------------------------------- API engine

test('API mode sends only sealed, non-overlapping chunks and appends each result while still listening', async () => {
  const editor = new FakeEditor('开始：结束', 3, 3)
  const { engine, fake, capture } = makeEngine({
    editor, mode: 'api',
    timing: { pauseMs: 50, maxMs: 200, intervalMs: 0, minFirstMs: 0, minNewMs: 0, pauseTailMs: 20, tickMs: 3 },
  })
  await engine.start()
  // Two voiced blocks with no pause: API mode does NOT repeatedly upload them.
  capture.push(tone(800))
  capture.push(tone(800))
  await wait(20)
  assert.equal(fake.calls.length, 0, 'no partial API re-uploads while speaking')
  assert.equal(editor.text, '开始：结束')

  // A short pause seals the phrase. Trailing silence beyond the tail is not billed.
  capture.push(silence(800))
  await waitFor(() => fake.calls.length === 1, 'first API phrase request')
  assert.equal(fake.calls[0].request.providerId, 'deepseek-asr')
  assert.equal(fake.calls[0].sampleCount, 1920, '1600 voice + 320 ms pause tail; rest of silence trimmed')
  assert.equal(engine.phase, 'listening')
  fake.calls[0].resolve({ text: '你好。', audioSeconds: 0.12, inferenceSeconds: 0.2 })
  await waitFor(() => editor.text === '开始：你好。结束', 'first API phrase inserted while recording')
  assert.equal(engine.phase, 'listening')
  assert.equal(engine.segments[0].final, true)

  // Nonstop speech is cut at the max duration and sent once, without overlap.
  for (let i = 0; i < 4; i += 1) {
    capture.push(tone(800, 0.2, 260 + i * 15))
    await wait(8)
  }
  await waitFor(() => fake.calls.length === 2, 'forced-boundary API request')
  assert.equal(fake.calls[1].sampleCount, 3200)
  fake.calls[1].resolve({ text: '世界！', audioSeconds: 0.2, inferenceSeconds: 0.2 })
  await waitFor(() => editor.text === '开始：你好。世界！结束', 'second API phrase appended')
  assert.equal(engine.phase, 'listening')
  assert.equal(fake.calls.length, 2)

  engine.requestStop()
  const result = await engine.finishedPromise
  assert.equal(result.reason, 'done')
  assert.equal(result.text, '你好。世界！')
  assert.equal(editor.text, '开始：你好。世界！结束')
  assert.equal(fake.calls.length, 2, 'both chunks already final; stop sends nothing extra')
  assert.deepEqual(engine.segments.map((segment) => [segment.start, segment.end]), [[0, 1920], [2400, 5600]])
  for (let i = 1; i < engine.segments.length; i += 1) {
    assert.ok(engine.segments[i].start >= engine.segments[i - 1].end, 'API chunks never overlap')
  }
  const billedSamples = engine.segments.reduce((sum, segment) => sum + (segment.end - segment.start), 0)
  assert.equal(billedSamples, fake.calls.reduce((sum, call) => sum + call.sampleCount, 0))
  assert.ok(billedSamples < engine.total, 'silence between and after phrases was not uploaded')
})

test('API mode holds a phrase until its response arrives and keeps order with a newer phrase recording', async () => {
  const editor = new FakeEditor('')
  const { engine, fake, capture } = makeEngine({
    editor, mode: 'api',
    timing: { pauseMs: 30, maxMs: 1000, intervalMs: 0, minFirstMs: 0, minNewMs: 0, pauseTailMs: 10, tickMs: 3 },
  })
  await engine.start()
  capture.push(tone(400))
  capture.push(silence(600))
  await waitFor(() => fake.calls.length === 1, 'phrase one in flight')
  // Continue speaking while phrase one is still being recognized.
  capture.push(tone(400))
  capture.push(silence(600))
  await wait(20)
  assert.equal(fake.calls.length, 1, 'single-flight preserves transcript order')
  assert.equal(editor.text, '')
  fake.calls[0].resolve({ text: '第一句。' })
  await waitFor(() => editor.text === '第一句。', 'first phrase delivered')
  await waitFor(() => fake.calls.length === 2, 'queued second phrase dispatched')
  assert.equal(fake.calls[1].sampleCount, 400 + 160, 'second phrase only; no retransmission of the first')
  fake.calls[1].resolve({ text: '第二句。' })
  await waitFor(() => editor.text === '第一句。第二句。', 'second phrase appended in order')
  assert.equal(engine.phase, 'listening')
  engine.requestStop()
  assert.equal((await engine.finishedPromise).reason, 'done')
})

test('a microphone start failure rejects start and leaves the draft untouched', async () => {
  const editor = new FakeEditor('Untouched')
  const engine = new T.LiveEngine({
    mode: 'local', providerId: 'sensevoice-local', language: 'auto', inputActions: editor,
    transcribe: async () => ({ text: 'never' }), getInput: () => editor.snapshot(),
    createCapture(callbacks) {
      return {
        async start() { throw new T.LiveVoiceError('microphone-permission') },
        async stop() {}, async dispose() {},
      }
    },
  })
  await assert.rejects(engine.start(), (error) => error.kind === 'microphone-permission')
  const result = await engine.finishedPromise
  assert.equal(result.reason, 'start-failed')
  assert.equal(editor.text, 'Untouched')
  assert.equal(editor.rev, 0)
})

test('a rejected recognizer keeps existing provisional text and reports an error', async () => {
  const editor = new FakeEditor('Keep ')
  const { engine, fake, capture } = makeEngine({
    editor, mode: 'local',
    timing: { pauseMs: 100, maxMs: 1000, intervalMs: 10, minFirstMs: 10, minNewMs: 10, pauseTailMs: 20, tickMs: 3 },
  })
  await engine.start()
  capture.push(tone(800))
  await waitFor(() => fake.calls.length === 1, 'first call')
  fake.calls[0].resolve({ text: 'this' })
  await waitFor(() => editor.text === 'Keep this', 'provisional inserted')
  capture.push(tone(800))
  await waitFor(() => fake.calls.length === 2, 'second call')
  fake.calls[1].reject({ code: 'speech/transcription-failed', details: { code: 'quota-exceeded' }, message: 'no balance' })
  const result = await engine.finishedPromise
  assert.equal(result.reason, 'error')
  assert.equal(T.failureCode(result.error), 'quota-exceeded')
  assert.equal(editor.text, 'Keep this', 'already inserted text remains in the user draft')
  assert.equal(fake.calls[1].signal.aborted, false)
})
