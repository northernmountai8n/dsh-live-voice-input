/**
 * Live voice input — browser half.
 *
 * The official Voice input bundle already gives DSH two solid recognizers:
 *   - deepseek-asr     (cloud DeepSeek speech endpoint, complete recordings)
 *   - sensevoice-local (Host CPU SenseVoice + Silero VAD, complete recordings)
 * Neither is a token-streaming protocol. This plugin adds the missing live
 * orchestration in the browser and writes through the composer's revision-safe
 * draft contract:
 *
 *   local: re-recognize the growing CURRENT UTTERANCE on Host CPU every ~0.65 s,
 *          replace the provisional text in place, and ask for a final pass at
 *          a pause. This gives word-by-word-ish updates with no cloud cost.
 *
 *   api:   VAD seals a phrase on a pause or at ~4 s, sends that chunk ONCE to
 *          deepseek-asr, and appends it when the result arrives. No audio is
 *          sent twice and no overlap is added, so the billed audio duration is
 *          essentially that of the recording itself. This is phrase-level
 *          near-real-time rather than word-level streaming.
 *
 * Both paths use only the official `speech` Remote and the public composer
 * actions `captureInsertion()` / `insertText(text, span)`. No audio is stored
 * by this plugin; no DOM edits or synthetic keystrokes are used.
 */
window.__ModuleLoader__.load({
  id: 'dsh-live-voice-input',
  factory(require) {
    const React = require('react')
    const { useEffect, useLayoutEffect, useRef, useState } = React
    const e = React.createElement

    const NS = 'liveVoice'
    const MODE_KEY = 'dsh.live-voice-input.mode.v1'
    const DEVICE_KEY = 'dsh.live-voice-input.microphone.v1'
    const PROVIDER_LOCAL = 'sensevoice-local'
    const PROVIDER_API = 'deepseek-asr'
    const SAMPLE_RATE = 16000
    const RECORDABLE = new Set(['ready', 'standby', 'waking'])
    const ACTIVE_PREPARATION = new Set(['downloading', 'checking', 'loading', 'waking', 'cancelling'])
    const UI_HOLD_MS = 140

    // ------------------------------------------------------------------ locale

    const zh = {
      'mode.local': '本地',
      'mode.api': 'API',
      'mode.group': '实时听写的识别方式',
      'mode.localTitle': '本地识别：边说边刷新当前句，不上传音频、不按 API 时长计费',
      'mode.apiTitle': 'API 识别：按停顿或约 4 秒分段上屏，按音频时长计费；各段只发送一次',
      'mic.start': '开始实时听写',
      'mic.choose': '选择麦克风',
      'mic.deviceLabel': '麦克风',
      'mic.systemDefault': '跟随系统默认',
      'mic.deviceFallback': '麦克风 {index}',
      'mic.deviceEmpty': '没有检测到可用的麦克风',
      'cancel': '取消并丢弃本次听写',
      'stop': '停止并保留文字',
      'status.requesting': '正在等待麦克风权限…',
      'status.listening.local': '正在听写 · 本地',
      'status.listening.api': '正在听写 · API',
      'status.finishing.local': '正在定稿本地转写…',
      'status.finishing.api': '正在识别剩余语音…',
      'status.waking': '正在唤醒本地模型…',
      'action.prepare': '准备本地模型',
      'action.retry': '重试',
      'feedback.catalogLoading': '正在读取语音识别服务状态…',
      'feedback.catalogFailed': '读取语音识别服务失败：{message}',
      'feedback.noProvider': '未找到「{mode}」识别服务。请确认官方「语音输入」插件已启用。',
      'feedback.apiSignIn': 'API 识别需要先登录 DeepSeek，或在模型设置中配置 DeepSeek API Key。关闭后可切换到本地识别。',
      'feedback.apiUnavailable': 'API 识别服务当前不可用，请稍后重试或切换到本地识别。',
      'feedback.apiFailed': 'API 识别服务出错：{message}',
      'feedback.localSetup': '本地模型尚未准备，需要先下载模型；准备期间不会上传音频。也可以关闭后切换到 API。',
      'feedback.localFailed': '本地模型准备失败：{message}',
      'feedback.localUnavailable': '本地识别服务当前不可用。',
      'feedback.waitPrepare': '本地模型正在准备：{status}',
      'feedback.preparing': '正在准备本地模型：{status}',
      'feedback.prepareStarting': '正在启动本地模型准备…',
      'feedback.prepareStartFailed': '无法开始准备本地模型：{message}',
      'feedback.empty': '没有识别到清晰的语音。',
      'feedback.conflict': '检测到草稿被手动修改，实时听写已停止；已输入的转写保留在草稿中。',
      'feedback.locked': '输入框当前不可编辑，实时听写已停止；已输入的转写保留在草稿中。',
      'feedback.writeFailed': '无法写入草稿，实时听写已停止；你的草稿未被覆盖。',
      'feedback.interrupted': '麦克风已中断，实时听写已停止；已输入的转写保留在草稿中。',
      'feedback.error': '实时听写出错：{message}',
      'mic.unavailable': '此环境无法使用麦克风。',
      'mic.permission': '无法访问麦克风：权限被拒绝。请在系统或应用设置中允许麦克风后重试。',
      'mic.missing': '找不到可用的麦克风。',
      'mic.busy': '麦克风被其他应用占用，无法读取。',
      'mic.interrupted': '麦克风连接已中断。',
      'mic.failed': '无法启动麦克风：{message}',
      'mic.cancelled': '已取消。',
      'failure.sign-in-required': 'API 识别需要先登录 DeepSeek 或配置 API Key。',
      'failure.api-key-invalid': 'DeepSeek API Key 无效，请到模型设置检查。',
      'failure.rate-limited': '识别服务请求过于频繁，请稍后再试。',
      'failure.quota-exceeded': 'DeepSeek 余额或额度不足，可以切换到本地识别。',
      'failure.service-unavailable': '识别服务当前不可用，可以稍后重试或切换到本地识别。',
      'failure.invalid-audio': '音频格式未被识别服务接受。',
      'failure.timeout': '识别超时，请稍后重试。',
      'failure.service-error': '识别服务内部出错，已输入的转写已保留在草稿中。',
      'prep.starting': '正在启动…',
      'prep.checking': '正在检查模型…',
      'prep.downloading': '已下载 {progress}',
      'prep.loading': '正在加载模型…',
      'prep.waking': '正在唤醒模型…',
      'prep.cancelling': '正在取消…',
      'prep.waiting': '等待状态更新…',
    }

    const en = {
      'mode.local': 'Local',
      'mode.api': 'API',
      'mode.group': 'Recognizer for live dictation',
      'mode.localTitle': 'Local recognition: refreshes the current phrase as you speak, uploads no audio, and incurs no API audio charges',
      'mode.apiTitle': 'API recognition: inserts text on pauses or about every 4 seconds; billed by audio duration and each chunk is sent once',
      'mic.start': 'Start live dictation',
      'mic.choose': 'Choose microphone',
      'mic.deviceLabel': 'Microphone',
      'mic.systemDefault': 'Follow system default',
      'mic.deviceFallback': 'Microphone {index}',
      'mic.deviceEmpty': 'No microphone was detected',
      'cancel': 'Cancel and discard this dictation',
      'stop': 'Stop and keep the text',
      'status.requesting': 'Waiting for microphone permission…',
      'status.listening.local': 'Listening · Local',
      'status.listening.api': 'Listening · API',
      'status.finishing.local': 'Finalizing local transcript…',
      'status.finishing.api': 'Recognizing the remaining speech…',
      'status.waking': 'Waking the local model…',
      'action.prepare': 'Prepare local model',
      'action.retry': 'Retry',
      'feedback.catalogLoading': 'Reading speech recognition status…',
      'feedback.catalogFailed': 'Could not read speech recognition status: {message}',
      'feedback.noProvider': 'The {mode} recognizer was not found. Check that the official Voice input plugin is enabled.',
      'feedback.apiSignIn': 'API recognition needs a DeepSeek sign-in or a DeepSeek API key in model settings. Close this message to switch to Local.',
      'feedback.apiUnavailable': 'API recognition is unavailable. Try again later or switch to Local.',
      'feedback.apiFailed': 'API recognition service error: {message}',
      'feedback.localSetup': 'The local model is not prepared yet. Download it first; no audio is uploaded during preparation. You can also close this message and switch to API.',
      'feedback.localFailed': 'Could not prepare the local model: {message}',
      'feedback.localUnavailable': 'Local recognition is currently unavailable.',
      'feedback.waitPrepare': 'Preparing the local model: {status}',
      'feedback.preparing': 'Preparing the local model: {status}',
      'feedback.prepareStarting': 'Starting local model preparation…',
      'feedback.prepareStartFailed': 'Could not start local model preparation: {message}',
      'feedback.empty': 'No clear speech was recognized.',
      'feedback.conflict': 'The draft changed manually, so live dictation stopped. Text already inserted was kept.',
      'feedback.locked': 'The composer cannot be edited right now, so live dictation stopped. Text already inserted was kept.',
      'feedback.writeFailed': 'Could not write to the draft, so live dictation stopped. Your draft was not overwritten.',
      'feedback.interrupted': 'The microphone was interrupted, so live dictation stopped. Text already inserted was kept.',
      'feedback.error': 'Live dictation failed: {message}',
      'mic.unavailable': 'A microphone is not available in this environment.',
      'mic.permission': 'Microphone access was denied. Allow microphone access in system or app settings, then try again.',
      'mic.missing': 'No usable microphone was found.',
      'mic.busy': 'The microphone is busy or unreadable in another application.',
      'mic.interrupted': 'The microphone connection was interrupted.',
      'mic.failed': 'Could not start the microphone: {message}',
      'mic.cancelled': 'Cancelled.',
      'failure.sign-in-required': 'API recognition needs a DeepSeek sign-in or API key.',
      'failure.api-key-invalid': 'The DeepSeek API key is invalid. Check model settings.',
      'failure.rate-limited': 'The recognition service is rate limited. Try again shortly.',
      'failure.quota-exceeded': 'The DeepSeek balance or allowance is exhausted. You can switch to Local.',
      'failure.service-unavailable': 'Recognition is unavailable. Try again later or switch to Local.',
      'failure.invalid-audio': 'The recognition service did not accept the audio.',
      'failure.timeout': 'Recognition timed out. Try again shortly.',
      'failure.service-error': 'The recognition service failed internally. Text already inserted was kept.',
      'prep.starting': 'Starting…',
      'prep.checking': 'Checking the model…',
      'prep.downloading': '{progress} downloaded',
      'prep.loading': 'Loading the model…',
      'prep.waking': 'Waking the model…',
      'prep.cancelling': 'Cancelling…',
      'prep.waiting': 'Waiting for a status update…',
    }

    // --------------------------------------------------------------- pure helpers

    class LiveVoiceError extends Error {
      constructor(kind, cause) {
        super(cause instanceof Error ? cause.message : String(cause ?? kind))
        this.name = 'LiveVoiceError'
        this.kind = kind
        this.cause = cause
      }
    }

    function stripPlaceholders(text) {
      return String(text ?? '').replace(/[\uE100-\uE11D\uFFFC]/gu, '')
    }

    function normalizeTranscript(text) {
      return stripPlaceholders(text).replace(/\r\n?/g, '\n').trim()
    }

    /**
     * Join per-utterance results without putting spaces between Chinese phrases,
     * while still separating Latin words and sentences naturally.
     */
    function joinTranscripts(parts) {
      let out = ''
      for (const raw of parts) {
        const part = normalizeTranscript(raw)
        if (part === '') continue
        if (out !== '' && needsSpaceBetween(out[out.length - 1], part[0])) out += ' '
        out += part
      }
      return out
    }

    function needsSpaceBetween(left, right) {
      if (typeof left !== 'string' || typeof right !== 'string') return false
      const eastAsian = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/u
      if (eastAsian.test(left) || eastAsian.test(right)) return false
      const leftMayEndWord = /[A-Za-z0-9,.;:!?%)\]}'"]/
      const rightMayStartWord = /[A-Za-z0-9'"“‘(\[]/
      return leftMayEndWord.test(left) && rightMayStartWord.test(right)
    }

    /** Canonical little-endian 16 kHz mono PCM16 WAV for the official speech intake. */
    function encodeWav(pcm, start = 0, end = pcm.length) {
      const from = Math.max(0, Math.min(start, pcm.length))
      const to = Math.max(from, Math.min(end, pcm.length))
      const count = to - from
      const bytes = new Uint8Array(44 + count * 2)
      const view = new DataView(bytes.buffer)
      const text = (at, value) => {
        for (let i = 0; i < value.length; i++) bytes[at + i] = value.charCodeAt(i)
      }
      text(0, 'RIFF')
      view.setUint32(4, bytes.length - 8, true)
      text(8, 'WAVE')
      text(12, 'fmt ')
      view.setUint32(16, 16, true)
      view.setUint16(20, 1, true)
      view.setUint16(22, 1, true)
      view.setUint32(24, SAMPLE_RATE, true)
      view.setUint32(28, SAMPLE_RATE * 2, true)
      view.setUint16(32, 2, true)
      view.setUint16(34, 16, true)
      text(36, 'data')
      view.setUint32(40, count * 2, true)
      if (count > 0) {
        bytes.set(new Uint8Array(pcm.buffer, pcm.byteOffset + from * 2, count * 2), 44)
      }
      return bytes
    }

    function bytesToBase64(bytes) {
      let binary = ''
      const step = 0x8000
      for (let i = 0; i < bytes.length; i += step) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + step, bytes.length)))
      }
      return btoa(binary)
    }

    function rmsOfChunk(samples) {
      if (samples.length === 0) return 0
      let sum = 0
      for (let i = 0; i < samples.length; i++) {
        const value = samples[i] / 32768
        sum += value * value
      }
      return Math.sqrt(sum / samples.length)
    }

    /**
     * Streaming linear-interpolation resampler. It retains the interpolation
     * position across AudioProcess blocks, so no click or discontinuity is
     * introduced at block boundaries.
     */
    function createResampler(inputRate, outputRate) {
      const ratio = inputRate / outputRate
      let position = 0
      let previous = 0
      return (input) => {
        if (input.length === 0) return new Int16Array(0)
        const out = new Int16Array(Math.ceil((input.length + 1) / ratio) + 2)
        let written = 0
        const last = input.length - 1
        while (position <= last && written < out.length) {
          const i = Math.floor(position)
          let sample
          if (i < 0) {
            // The interpolation point lies between the previous block's final
            // sample and this block's first one.
            sample = previous + (input[0] - previous) * (position + 1)
          } else if (i >= last) {
            sample = input[last]
          } else {
            sample = input[i] + (input[i + 1] - input[i]) * (position - i)
          }
          out[written++] = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)))
          position += ratio
        }
        previous = input[last]
        position -= input.length
        return out.subarray(0, written)
      }
    }

    function formatDuration(ms) {
      const seconds = Math.max(0, Math.floor(ms / 1000))
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    }

    function formatBytes(bytes) {
      if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
      if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
      return `${(bytes / 1024 / 1024).toFixed(1)} MB`
    }

    function preparationSummary(prep, t) {
      if (!prep) return t('prep.waiting')
      switch (prep.phase) {
        case 'downloading': {
          const progress = prep.totalBytes > 0
            ? `${Math.min(100, Math.round(prep.completedBytes / prep.totalBytes * 100))}%`
            : formatBytes(prep.completedBytes)
          return t('prep.downloading', { progress })
        }
        case 'checking': return t('prep.checking')
        case 'loading': return t('prep.loading')
        case 'waking': return t('prep.waking')
        case 'cancelling': return t('prep.cancelling')
        default: return t('prep.waiting')
      }
    }

    function failureCode(error) {
      if (!error || typeof error !== 'object') return undefined
      if (error.details && typeof error.details.code === 'string') return error.details.code
      if (typeof error.code === 'string' && !error.code.startsWith('speech/')) return error.code
      if (error.cause && error.cause !== error) return failureCode(error.cause)
      return undefined
    }

    function errorDescription(error, t) {
      if (error && (error.name === 'LiveVoiceError' || typeof error.kind === 'string')) {
        const key = `mic.${error.kind === 'microphone-permission' ? 'permission' : error.kind === 'microphone-missing' ? 'missing' : error.kind === 'microphone-busy' ? 'busy' : error.kind === 'microphone-interrupted' ? 'interrupted' : error.kind === 'unavailable' ? 'unavailable' : 'failed'}`
        const message = error.kind === 'microphone-failed'
          ? String(error.cause && error.cause.message ? error.cause.message : error.message || '')
          : ''
        return t(key, { message })
      }
      const code = failureCode(error)
      if (code !== undefined) {
        const key = `failure.${code}`
        const translated = t(key)
        if (translated !== key) return translated
      }
      const message = error && typeof error.message === 'string' ? error.message : String(error ?? '')
      if (message !== '') return t('feedback.error', { message })
      return t('feedback.error', { message: 'unknown' })
    }

    // --------------------------------------------------------------- microphones

    class PcmStore {
      constructor() {
        this.data = new Int16Array(SAMPLE_RATE * 24)
        this.length = 0
      }

      append(chunk) {
        if (this.length + chunk.length > this.data.length) {
          let capacity = this.data.length * 2
          while (capacity < this.length + chunk.length) capacity *= 2
          const next = new Int16Array(capacity)
          next.set(this.data.subarray(0, this.length))
          this.data = next
        }
        this.data.set(chunk, this.length)
        this.length += chunk.length
      }
    }

    /**
     * Raw PCM microphone capture through Web Audio. ScriptProcessorNode is used
     * deliberately: it is available in Electron's Chromium without fetching a
     * separate AudioWorklet module, and its small fixed blocks are adequate for
     * speech at 16 kHz. The node is connected through a zero-gain sink so the
     * microphone is never played back through the speakers.
     */
    class MicCapture {
      constructor(onAudio, onError, deviceId = '') {
        this.onAudio = onAudio
        this.onError = onError
        this.deviceId = deviceId
        this.disposed = false
        this.active = false
        this.disposal = null
      }

      async start() {
        const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
        if (!media || typeof media.getUserMedia !== 'function') throw new LiveVoiceError('unavailable')
        let stream
        try {
          const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          if (this.deviceId !== '') audio.deviceId = { exact: this.deviceId }
          stream = await media.getUserMedia({
            audio,
            video: false,
          })
        } catch (error) {
          if (this.disposed) throw new LiveVoiceError('cancelled')
          if (error instanceof DOMException) {
            if (error.name === 'NotAllowedError' || error.name === 'SecurityError') throw new LiveVoiceError('microphone-permission', error)
            if (error.name === 'NotFoundError' || error.name === 'OverconstrainedError') throw new LiveVoiceError('microphone-missing', error)
            if (error.name === 'NotReadableError' || error.name === 'AbortError') throw new LiveVoiceError('microphone-busy', error)
          }
          throw new LiveVoiceError('microphone-failed', error)
        }
        if (this.disposed) {
          for (const track of stream.getTracks()) track.stop()
          throw new LiveVoiceError('cancelled')
        }
        this.stream = stream
        this.life = new AbortController()
        for (const track of stream.getAudioTracks()) {
          track.addEventListener('ended', () => {
            if (this.active && !this.disposed) this.onError(new LiveVoiceError('microphone-interrupted'))
          }, { signal: this.life.signal })
        }
        try {
          const AudioContextClass = window.AudioContext || window.webkitAudioContext
          if (!AudioContextClass) throw new LiveVoiceError('unavailable')
          this.context = new AudioContextClass()
          this.source = this.context.createMediaStreamSource(stream)
          this.processor = this.context.createScriptProcessor(4096, 1, 1)
          this.sink = this.context.createGain()
          this.sink.gain.value = 0
          const resample = createResampler(this.context.sampleRate, SAMPLE_RATE)
          this.processor.onaudioprocess = (event) => {
            if (!this.active || this.disposed) return
            const input = event.inputBuffer.getChannelData(0)
            const converted = resample(input)
            if (converted.length > 0) this.onAudio(converted)
          }
          this.source.connect(this.processor)
          this.processor.connect(this.sink)
          this.sink.connect(this.context.destination)
          if (this.context.state === 'suspended') await this.context.resume()
          if (this.disposed) throw new LiveVoiceError('cancelled')
          this.active = true
        } catch (error) {
          await this.release()
          if (error instanceof LiveVoiceError) throw error
          throw new LiveVoiceError('microphone-failed', error)
        }
      }

      stop() {
        return this.release()
      }

      dispose() {
        this.disposed = true
        return this.release()
      }

      release() {
        if (this.disposal) return this.disposal
        this.active = false
        this.disposal = (async () => {
          try {
            if (this.life) this.life.abort()
            if (this.processor) {
              this.processor.onaudioprocess = null
              try { this.processor.disconnect() } catch (_) {}
            }
            if (this.source) try { this.source.disconnect() } catch (_) {}
            if (this.sink) try { this.sink.disconnect() } catch (_) {}
            if (this.stream) for (const track of this.stream.getTracks()) track.stop()
            this.stream = undefined
            const context = this.context
            this.context = undefined
            if (context && context.state !== 'closed') await context.close().catch(() => {})
          } catch (_) {}
        })()
        return this.disposal
      }
    }

    // --------------------------------------------------------------- live engine

    const DEFAULT_TIMING = {
      local: { pauseMs: 650, maxMs: 12000, intervalMs: 650, minFirstMs: 280, minNewMs: 280, pauseTailMs: 220, tickMs: 100 },
      api: { pauseMs: 450, maxMs: 4000, intervalMs: 0, minFirstMs: 0, minNewMs: 0, pauseTailMs: 180, tickMs: 100 },
    }

    /**
     * One dictation session. It owns microphone data, VAD/segmentation and draft
     * replacement; the React component only supplies the Remote adapter and
     * renders its snapshots.
     */
    class LiveEngine {
      constructor(options) {
        const { mode, providerId, language, inputActions, transcribe, getInput, onUpdate, onFinish, createCapture, timings, deviceId } = options
        this.mode = mode
        this.providerId = providerId
        this.language = language || 'auto'
        this.deviceId = deviceId || ''
        this.inputActions = inputActions
        this.transcribe = transcribe
        this.getInput = getInput
        this.onUpdate = onUpdate || (() => {})
        this.onFinish = onFinish || (() => {})
        this.createCapture = createCapture || ((callbacks) => new MicCapture(callbacks.onAudio, callbacks.onError, this.deviceId))
        this.timing = Object.assign({}, DEFAULT_TIMING[mode], timings || {})
        this.rate = SAMPLE_RATE
        this.phase = 'idle'
        this.pcm = new PcmStore()
        this.total = 0
        this.segments = []
        this.current = null
        this.inFlight = null
        this.stopRequested = false
        this.aborted = false
        this.finished = false
        this.editing = false
        this.anchor = null
        this.regionStart = 0
        this.originalSelection = ''
        this.inserted = ''
        this.hasInserted = false
        this.expectedRev = -1
        this.noise = 0.004
        this.level = 0
        this.lastVoiceEnd = 0
        this.lastDispatchAt = 0
        this.startedAt = 0
        this.timer = null
        this.capture = null
        this.visibilityHandler = null
        this.finishedPromise = new Promise((resolve) => { this.resolveFinished = resolve })
      }

      snapshot() {
        return {
          phase: this.phase,
          elapsedMs: this.startedAt === 0 ? 0 : Date.now() - this.startedAt,
          level: Math.min(1, Math.sqrt(Math.max(0, this.level)) * 3.2),
          mode: this.mode,
        }
      }

      publish() {
        if (this.finished) return
        try { this.onUpdate(this.snapshot()) } catch (error) { console.error('[live-voice-input] update callback failed', error) }
      }

      transcript() {
        return joinTranscripts(this.segments.map((segment) => segment.text).concat(this.current ? [this.current.text] : []))
      }

      async start() {
        if (this.phase !== 'idle') throw new Error('Live dictation can only be started once per session')
        this.startedAt = Date.now()
        this.phase = 'starting'
        this.publish()
        const capture = this.createCapture({
          onAudio: (chunk) => this.onAudio(chunk),
          onError: (error) => this.onCaptureError(error),
        })
        this.capture = capture
        try {
          await capture.start()
        } catch (error) {
          this.finished = true
          this.aborted = true
          this.phase = 'idle'
          this.capture = null
          try { await capture.dispose() } catch (_) {}
          this.resolveFinished({ reason: 'start-failed', error })
          throw error
        }
        if (this.finished || this.aborted) {
          try { await capture.dispose() } catch (_) {}
          return
        }
        const span = this.inputActions.captureInsertion()
        this.anchor = { start: span.start, end: span.end, draftRev: span.draftRev }
        this.regionStart = span.start
        this.expectedRev = span.draftRev
        if (this.getInput) {
          try {
            const live = this.getInput()
            this.originalSelection = typeof live?.draft === 'string' ? live.draft.slice(span.start, span.end) : ''
          } catch (_) { this.originalSelection = '' }
        }
        this.editing = true
        if (!this.observeInput(this.getInput ? this.getInput() : { phase: 'plain', draftRev: span.draftRev })) return
        this.phase = 'listening'
        this.timer = setInterval(() => this.tick(), this.timing.tickMs)
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          this.visibilityHandler = () => {
            if (document.visibilityState === 'hidden' && !this.finished) void this.requestStop().catch(() => {})
          }
          document.addEventListener('visibilitychange', this.visibilityHandler)
        }
        this.publish()
      }

      observeInput(state) {
        if (!this.editing || this.finished || this.aborted || !state) return true
        if (state.phase !== 'plain') { this.terminate('locked'); return false }
        if (state.draftRev !== this.expectedRev) { this.terminate('conflict'); return false }
        return true
      }

      onAudio(chunk) {
        if (this.finished || this.aborted || this.stopRequested) return
        const blockStart = this.total
        this.pcm.append(chunk)
        this.total += chunk.length
        const rms = rmsOfChunk(chunk)
        this.level = Math.max(rms, this.level * 0.78)
        const threshold = Math.max(0.0075, Math.min(0.025, this.noise * 2.3))
        if (rms >= threshold) {
          this.lastVoiceEnd = this.total
          if (this.current === null) {
            this.current = {
              start: blockStart,
              text: '',
              sealed: false,
              final: false,
              lastRequestedEnd: blockStart,
              lastCompletedEnd: -1,
              resultOk: false,
            }
          }
        } else if (this.current === null) {
          this.noise = this.noise * 0.96 + rms * 0.04
        }
      }

      onCaptureError(error) {
        if (this.finished || this.aborted || this.stopRequested) return
        if (this.phase === 'listening') this.terminate('error', error instanceof LiveVoiceError ? error : new LiveVoiceError('microphone-interrupted'))
      }

      tick() {
        if (this.finished || this.aborted) return
        this.level *= 0.68
        if (this.phase === 'listening' && this.current) {
          const segment = this.current
          const duration = this.total - segment.start
          const maxSamples = Math.round(this.rate * this.timing.maxMs / 1000)
          const pauseSamples = Math.round(this.rate * this.timing.pauseMs / 1000)
          if (duration >= maxSamples) this.sealCurrent('forced')
          else if (this.lastVoiceEnd > segment.start && this.total - this.lastVoiceEnd >= pauseSamples) this.sealCurrent('pause')
        }
        this.dispatchNext()
        if (!this.finished) this.publish()
      }

      sealCurrent(reason) {
        const segment = this.current
        if (!segment) return
        let end = this.total
        if (reason === 'pause') end = Math.min(this.total, this.lastVoiceEnd + Math.round(this.rate * this.timing.pauseTailMs / 1000))
        end = Math.max(segment.start + 1, end)
        segment.end = end
        segment.sealed = true
        segment.final = segment.resultOk && segment.lastCompletedEnd >= end
        this.segments.push(segment)
        this.current = null
      }

      dispatchNext() {
        if (this.inFlight || this.finished || this.aborted) return
        let job = null
        for (const segment of this.segments) {
          if (segment.sealed && !segment.final) { job = { seg: segment, final: true, end: segment.end }; break }
        }
        if (!job && this.mode === 'local' && this.phase === 'listening' && !this.stopRequested && this.current) {
          const segment = this.current
          const sinceRequest = this.total - segment.lastRequestedEnd
          const first = segment.lastRequestedEnd === segment.start
          const enough = first
            ? this.total - segment.start >= Math.round(this.rate * this.timing.minFirstMs / 1000)
            : sinceRequest >= Math.round(this.rate * this.timing.minNewMs / 1000)
          const due = first || Date.now() - this.lastDispatchAt >= this.timing.intervalMs
          if (enough && due) job = { seg: segment, final: false, end: this.total }
        }
        if (!job) {
          if (this.stopRequested) this.maybeFinish()
          return
        }
        this.startJob(job)
      }

      startJob(job) {
        const segment = job.seg
        segment.lastRequestedEnd = Math.max(segment.lastRequestedEnd, job.end)
        const wav = encodeWav(this.pcm.data, segment.start, job.end)
        const request = { audioBase64: bytesToBase64(wav), providerId: this.providerId, language: this.language }
        const controller = new AbortController()
        const flight = { seg: segment, end: job.end, final: job.final, controller }
        this.inFlight = flight
        this.lastDispatchAt = Date.now()
        let pending
        try { pending = Promise.resolve(this.transcribe(request, controller.signal)) }
        catch (error) { pending = Promise.reject(error) }
        pending.then(
          (result) => this.onResult(flight, result),
          (error) => this.onFailure(flight, error),
        )
      }

      onResult(flight, result) {
        if (this.finished || this.aborted || this.inFlight !== flight || flight.controller.signal.aborted) return
        this.inFlight = null
        const segment = flight.seg
        const text = normalizeTranscript(result && typeof result.text === 'string' ? result.text : '')
        if (text !== '' || segment.text === '') segment.text = text
        segment.lastCompletedEnd = Math.max(segment.lastCompletedEnd, Math.min(flight.end, segment.end || flight.end))
        segment.resultOk = true
        if (flight.final || (segment.sealed && flight.end >= segment.end)) segment.final = true
        if (!this.applyTranscript()) return
        this.dispatchNext()
        if (!this.finished) this.publish()
      }

      onFailure(flight, error) {
        if (this.finished || this.aborted || this.inFlight !== flight) return
        this.inFlight = null
        if (flight.controller.signal.aborted) return
        try { console.error('[live-voice-input] transcription failed', error) } catch (_) {}
        this.terminate('error', error)
      }

      applyTranscript() {
        if (this.finished || this.aborted) return false
        const text = stripPlaceholders(this.transcript())
        if (text === this.inserted) return true
        if (!this.hasInserted && text === '') return true
        const span = this.hasInserted
          ? { start: this.regionStart, end: this.regionStart + this.inserted.length, draftRev: this.expectedRev }
          : { start: this.anchor.start, end: this.anchor.end, draftRev: this.expectedRev }
        let ok = false
        try { ok = this.inputActions.insertText(text, span) } catch (error) {
          try { console.error('[live-voice-input] insertText threw', error) } catch (_) {}
          this.terminate('write-failed')
          return false
        }
        if (!ok) { this.terminate('write-failed'); return false }
        this.hasInserted = true
        this.inserted = text
        this.expectedRev = span.draftRev + 1
        return true
      }

      restoreDraft() {
        if (!this.hasInserted) return
        const span = { start: this.regionStart, end: this.regionStart + this.inserted.length, draftRev: this.expectedRev }
        let ok = false
        try { ok = this.inputActions.insertText(this.originalSelection, span) } catch (_) {}
        if (ok) {
          this.expectedRev = span.draftRev + 1
          this.inserted = ''
          this.hasInserted = false
        }
      }

      async requestStop() {
        if (this.finished || this.aborted || this.stopRequested) return
        if (this.phase === 'starting') { this.cancel(); return }
        if (this.phase !== 'listening') return
        this.stopRequested = true
        this.phase = 'finishing'
        if (this.current) this.sealCurrent('stop')
        const capture = this.capture
        this.capture = null
        if (capture) {
          try { void Promise.resolve(capture.stop()).catch(() => {}) } catch (_) {}
        }
        this.dispatchNext()
        this.publish()
      }

      cancel() {
        this.terminate('cancel')
      }

      dispose(options) {
        const restore = options && options.restore === true
        this.terminate(restore ? 'cancel' : 'disposed', undefined, false)
      }

      maybeFinish() {
        if (this.finished || this.inFlight || !this.stopRequested) return
        if (this.current) return
        if (this.segments.some((segment) => !segment.final)) return
        this.terminate('done')
      }

      terminate(reason, error, notify = true) {
        if (this.finished) return
        this.finished = true
        this.aborted = true
        this.editing = false
        this.stopRequested = true
        if (this.timer !== null) { clearInterval(this.timer); this.timer = null }
        if (this.visibilityHandler && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('visibilitychange', this.visibilityHandler)
        }
        if (this.inFlight) {
          try { this.inFlight.controller.abort() } catch (_) {}
          this.inFlight = null
        }
        const capture = this.capture
        this.capture = null
        if (capture) {
          try { void Promise.resolve(capture.dispose()).catch(() => {}) } catch (_) {}
        }
        if (reason === 'cancel') this.restoreDraft()
        const result = { reason, error, text: this.transcript(), inserted: this.hasInserted }
        this.phase = 'done'
        this.resolveFinished(result)
        if (notify) {
          try { this.onFinish(result) } catch (callbackError) { console.error('[live-voice-input] finish callback failed', callbackError) }
        }
      }
    }

    // ---------------------------------------------------------------------- icons

    function MicIcon({ size = 18 }) {
      return e('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true, focusable: 'false' },
        e('rect', { x: 9, y: 2.5, width: 6, height: 11.5, rx: 3, stroke: 'currentColor', strokeWidth: 1.8 }),
        e('path', { d: 'M5.5 10.5v.7a6.5 6.5 0 0 0 13 0v-.7M12 17.7v3.3M8.5 21h7', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
      )
    }

    function StopIcon() {
      return e('svg', { width: 12, height: 12, viewBox: '0 0 12 12', 'aria-hidden': true, focusable: 'false' },
        e('rect', { x: 2, y: 2, width: 8, height: 8, rx: 2, fill: 'currentColor' }),
      )
    }

    function CloseIcon() {
      return e('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, focusable: 'false' },
        e('path', { d: 'M4 4l8 8M12 4l-8 8', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
      )
    }

    function SettingsIcon() {
      return e('svg', { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, focusable: 'false' },
        e('path', { d: 'M2 4h5M10.5 4H14M2 8h1.5M6.8 8H14M2 12h6M11.3 12H14', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
        e('circle', { cx: 8.8, cy: 4, r: 1.45, stroke: 'currentColor', strokeWidth: 1.3 }),
        e('circle', { cx: 5.1, cy: 8, r: 1.45, stroke: 'currentColor', strokeWidth: 1.3 }),
        e('circle', { cx: 9.6, cy: 12, r: 1.45, stroke: 'currentColor', strokeWidth: 1.3 }),
      )
    }

    function Waveform({ level, active }) {
      const shape = [0.45, 0.78, 1, 0.85, 0.6, 0.9, 0.4]
      const pulse = active ? 0.25 + level * 0.75 : 0.22
      const bars = shape.map((weight, index) => {
        const height = Math.round(4 + 20 * pulse * weight)
        return e('span', { key: index, className: 'lv-wave-bar', style: { height: `${height}px` } })
      })
      return e('span', { className: 'lv-wave', 'aria-hidden': true }, ...bars)
    }

    // -------------------------------------------------------------- React component

    function providerIdFor(mode) { return mode === 'local' ? PROVIDER_LOCAL : PROVIDER_API }

    function providerView(catalog, id) {
      return catalog && Array.isArray(catalog.providers) ? catalog.providers.find((provider) => provider.id === id) : undefined
    }

    // A feedback message is not a dead end: keep offering the microphone so a
    // new dictation can start right away (for example after a draft conflict).
    // Model preparation and other transient wait states manage the UI themselves.
    function canRestartFromFeedback(feedback) {
      return !feedback || (feedback.waitForReady !== true && feedback.kind !== 'preparing')
    }

    function readSavedMode() {
      try { return localStorage.getItem(MODE_KEY) === 'api' ? 'api' : 'local' } catch (_) { return 'local' }
    }

    function saveMode(mode) {
      try { localStorage.setItem(MODE_KEY, mode) } catch (_) {}
    }

    function readSavedDevice() {
      try { return localStorage.getItem(DEVICE_KEY) || '' } catch (_) { return '' }
    }

    function saveDevice(deviceId) {
      try {
        if (deviceId === '') localStorage.removeItem(DEVICE_KEY)
        else localStorage.setItem(DEVICE_KEY, deviceId)
      } catch (_) {}
    }

    function LiveVoiceInput(props) {
      const { sessionId, inputActions, useInput, locked, onActiveChange, t, loadCatalog, transcribe, prepare } = props
      const input = useInput((state) => state)
      const inputRef = useRef(input)
      inputRef.current = input
      const [catalog, setCatalog] = useState(null)
      const catalogRef = useRef(null)
      catalogRef.current = catalog
      const [catalogError, setCatalogError] = useState('')
      const catalogErrorRef = useRef('')
      catalogErrorRef.current = catalogError
      const [mode, setModeState] = useState(readSavedMode)
      const modeRef = useRef(mode)
      modeRef.current = mode
      const [phase, setPhase] = useState('idle')
      const phaseRef = useRef(phase)
      phaseRef.current = phase
      const [snap, setSnap] = useState({ level: 0, elapsedMs: 0 })
      const [feedback, setFeedback] = useState(null)
      const feedbackRef = useRef(feedback)
      feedbackRef.current = feedback
      const sessionRef = useRef(null)
      const mountedRef = useRef(true)
      const runRef = useRef(0)
      const preparingRef = useRef(false)
      const deviceIdRef = useRef(readSavedDevice())
      const [deviceId, setDeviceIdState] = useState(deviceIdRef.current)
      const [devices, setDevices] = useState([])

      function changePhase(next) {
        phaseRef.current = next
        setPhase(next)
      }

      function showMessage(text, tone = 'info', action = undefined, extra = undefined) {
        setFeedback(Object.assign({ kind: 'message', tone, text, action }, extra || {}))
      }

      async function refreshDevices() {
        try {
          const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
          if (!media || typeof media.enumerateDevices !== 'function') return
          const found = await media.enumerateDevices()
          const inputs = []
          const seen = new Set()
          for (const item of found) {
            if (item.kind !== 'audioinput' || !item.deviceId) continue
            if (item.deviceId === 'default' || item.deviceId === 'communications') continue
            if (seen.has(item.deviceId)) continue
            seen.add(item.deviceId)
            inputs.push({ deviceId: item.deviceId, label: item.label || '' })
          }
          if (!mountedRef.current) return
          setDevices(inputs)
          const saved = deviceIdRef.current
          if (saved !== '' && inputs.length > 0 && !seen.has(saved)) {
            deviceIdRef.current = ''
            setDeviceIdState('')
            saveDevice('')
          }
        } catch (_) {}
      }

      useEffect(() => {
        mountedRef.current = true
        void refreshDevices()
        const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
        if (media && typeof media.addEventListener === 'function') media.addEventListener('devicechange', refreshDevices)
        return () => {
          if (media && typeof media.removeEventListener === 'function') media.removeEventListener('devicechange', refreshDevices)
          mountedRef.current = false
          runRef.current += 1
          const engine = sessionRef.current
          sessionRef.current = null
          if (engine) engine.dispose({ restore: false })
        }
      }, [])

      useEffect(() => {
        let stopped = false
        let timer
        async function poll() {
          try {
            const next = await loadCatalog()
            if (!next || !Array.isArray(next.providers)) throw new Error('speech catalog has an unexpected shape')
            if (!stopped) {
              catalogRef.current = next
              setCatalog(next)
              catalogErrorRef.current = ''
              setCatalogError('')
            }
          } catch (error) {
            if (!stopped) {
              const message = error && typeof error.message === 'string' ? error.message : String(error)
              if (catalogErrorRef.current !== message) {
                try { console.error('[live-voice-input] could not read speech catalog', error) } catch (_) {}
              }
              catalogErrorRef.current = message
              setCatalogError(message)
            }
          }
          if (!stopped) timer = setTimeout(poll, 1000)
        }
        void poll()
        return () => { stopped = true; clearTimeout(timer) }
      }, [loadCatalog])

      useEffect(() => {
        if (phase !== 'feedback' || !catalog) return
        const current = feedbackRef.current
        if (current && current.waitCatalog === true) {
          setFeedback(null)
          changePhase('idle')
          return
        }
        if (!current || current.waitForReady !== true) return
        const provider = providerView(catalog, providerIdFor(modeRef.current))
        const prep = provider ? provider.preparation : undefined
        if (prep && RECORDABLE.has(prep.phase)) {
          preparingRef.current = false
          setFeedback(null)
          changePhase('idle')
          setSnap({ level: 0, elapsedMs: 0 })
        } else if (prep && prep.phase === 'failed') {
          preparingRef.current = false
          showMessage(t('feedback.localFailed', { message: prep.message || '' }), 'error',
            { type: 'prepare', label: t('action.retry') })
        }
      }, [catalog, phase, t])

      useLayoutEffect(() => {
        const active = phase !== 'idle'
        onActiveChange(active)
        return () => { onActiveChange(false) }
      }, [phase, onActiveChange])

      function closeFeedback() {
        preparingRef.current = false
        setFeedback(null)
        changePhase('idle')
        setSnap({ level: 0, elapsedMs: 0 })
      }

      // A revision change outside our own insertions means the user typed,
      // submitted, undid, or another plugin edited the draft. Stop before touching it.
      useEffect(() => {
        const engine = sessionRef.current
        if (engine) engine.observeInput(input)
      }, [input, phase, snap.elapsedMs])

      useEffect(() => {
        if (phase === 'idle') return undefined
        const onKeyDown = (event) => {
          if (event.key !== 'Escape' || event.isComposing) return
          if (phaseRef.current === 'idle') return
          event.preventDefault()
          event.stopPropagation()
          if (phaseRef.current === 'feedback' || phaseRef.current === 'settings') closeFeedback()
          else if (sessionRef.current) sessionRef.current.cancel()
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [phase])

      function finishEngine(engine, result) {
        if (sessionRef.current !== engine) return
        sessionRef.current = null
        if (!mountedRef.current) return
        preparingRef.current = false
        setSnap({ level: 0, elapsedMs: 0 })
        if (result.reason === 'done') {
          if (result.text.trim() === '') {
            changePhase('feedback')
            showMessage(t('feedback.empty'), 'info')
          } else {
            setFeedback(null)
            changePhase('idle')
          }
          return
        }
        if (result.reason === 'cancel' || result.reason === 'disposed') {
          setFeedback(null)
          changePhase('idle')
          return
        }
        changePhase('feedback')
        if (result.reason === 'conflict') {
          showMessage(t('feedback.conflict'), 'info')
        } else if (result.reason === 'locked') {
          showMessage(t('feedback.locked'), 'info')
        } else if (result.reason === 'write-failed') {
          showMessage(t('feedback.writeFailed'), 'error')
        } else {
          let error = result.error
          if (error instanceof LiveVoiceError && error.kind === 'microphone-interrupted') {
            showMessage(t('feedback.interrupted'), 'error')
          } else {
            showMessage(errorDescription(error || new Error('unknown'), t), 'error')
          }
        }
      }

      function explainUnavailable(selectedMode, provider) {
        const prep = provider ? provider.preparation : undefined
        if (!provider) {
          showMessage(t('feedback.noProvider', { mode: selectedMode === 'local' ? t('mode.local') : 'API' }), 'error')
          return
        }
        if (selectedMode === 'api') {
          if (!prep || prep.phase === 'ready') {
            showMessage(t('feedback.apiUnavailable'), 'error')
          } else if (prep.phase === 'unavailable') {
            showMessage(t('feedback.apiSignIn'), 'info')
          } else if (prep.phase === 'failed') {
            showMessage(t('feedback.apiFailed', { message: prep.message || '' }), 'error')
          } else if (ACTIVE_PREPARATION.has(prep.phase)) {
            showMessage(t('feedback.waitPrepare', { status: preparationSummary(prep, t) }), 'info', undefined, { waitForReady: true })
          } else {
            showMessage(t('feedback.apiUnavailable'), 'info')
          }
          return
        }
        if (prep && (prep.phase === 'unprepared' || prep.phase === 'cancelled')) {
          showMessage(t('feedback.localSetup'), 'info', { type: 'prepare', label: t('action.prepare') })
        } else if (prep && prep.phase === 'failed') {
          showMessage(t('feedback.localFailed', { message: prep.message || '' }), 'error',
            { type: 'prepare', label: t('action.retry') })
        } else if (prep && ACTIVE_PREPARATION.has(prep.phase)) {
          showMessage(t('feedback.waitPrepare', { status: preparationSummary(prep, t) }), 'info', undefined, { waitForReady: true })
        } else if (prep && prep.phase === 'unavailable') {
          showMessage(t('feedback.localUnavailable'), 'error')
        } else {
          showMessage(t('feedback.localUnavailable'), 'info')
        }
      }

      async function begin() {
        if (locked || phaseRef.current !== 'idle') return
        const selectedMode = modeRef.current
        const providerId = providerIdFor(selectedMode)
        const currentCatalog = catalogRef.current
        if (!currentCatalog) {
          changePhase('feedback')
          if (catalogErrorRef.current !== '') {
            showMessage(t('feedback.catalogFailed', { message: catalogErrorRef.current }), 'error')
          } else {
            showMessage(t('feedback.catalogLoading'), 'info', undefined, { waitCatalog: true })
          }
          return
        }
        const provider = providerView(currentCatalog, providerId)
        const prep = provider ? provider.preparation : undefined
        if (!provider || !prep || !RECORDABLE.has(prep.phase)) {
          changePhase('feedback')
          explainUnavailable(selectedMode, provider)
          return
        }
        const run = ++runRef.current
        changePhase('requesting')
        setFeedback(null)
        setSnap({ level: 0, elapsedMs: 0 })
        let engine
        engine = new LiveEngine({
          mode: selectedMode,
          providerId,
          language: currentCatalog.selection ? currentCatalog.selection.language : 'auto',
          deviceId: deviceIdRef.current,
          inputActions,
          transcribe,
          getInput: () => inputRef.current,
          onUpdate: (next) => {
            if (!mountedRef.current || sessionRef.current !== engine || runRef.current !== run) return
            setSnap({ level: next.level, elapsedMs: next.elapsedMs })
            if (next.phase === 'listening' && phaseRef.current !== 'listening') changePhase('listening')
            else if (next.phase === 'finishing' && phaseRef.current !== 'finishing') changePhase('finishing')
          },
          onFinish: (result) => {
            if (runRef.current !== run) return
            finishEngine(engine, result)
          },
        })
        sessionRef.current = engine
        try {
          await engine.start()
          // The first granted getUserMedia reveals real device labels.
          void refreshDevices()
        } catch (error) {
          if (sessionRef.current === engine) sessionRef.current = null
          if (!mountedRef.current || runRef.current !== run) return
          if (error && error.kind === 'cancelled') return
          try { console.error('[live-voice-input] could not start microphone', error) } catch (_) {}
          changePhase('feedback')
          showMessage(errorDescription(error, t), 'error')
        }
      }

      async function runPrepare() {
        preparingRef.current = true
        setFeedback({ kind: 'preparing', waitForReady: true })
        try {
          await prepare(PROVIDER_LOCAL)
        } catch (error) {
          preparingRef.current = false
          if (!mountedRef.current) return
          showMessage(t('feedback.prepareStartFailed', { message: error && error.message ? error.message : String(error) }), 'error',
            { type: 'prepare', label: t('action.retry') })
        }
      }

      function runFeedbackAction() {
        const current = feedbackRef.current
        if (!current || !current.action) return
        if (current.action.type === 'prepare') void runPrepare()
      }

      function changeMode(next) {
        if (phaseRef.current !== 'idle') return
        const value = next === 'api' ? 'api' : 'local'
        modeRef.current = value
        setModeState(value)
        saveMode(value)
      }

      const selectedProvider = mode === 'local' ? PROVIDER_LOCAL : PROVIDER_API
      const statusProvider = providerView(catalog, selectedProvider)
      const statusPrep = statusProvider ? statusProvider.preparation : undefined
      const active = phase !== 'idle'

      let status = ''
      if (phase === 'requesting') status = t('status.requesting')
      else if (phase === 'listening') {
        status = mode === 'local' && statusPrep && statusPrep.phase === 'waking'
          ? t('status.waking')
          : t(mode === 'local' ? 'status.listening.local' : 'status.listening.api') + ' · ' + formatDuration(snap.elapsedMs)
      } else if (phase === 'finishing') status = t(mode === 'local' ? 'status.finishing.local' : 'status.finishing.api')
      else if (phase === 'feedback') {
        if (!feedback) status = ''
        else if (feedback.kind === 'preparing' || feedback.waitForReady === true) {
          status = t(feedback.kind === 'preparing' ? 'feedback.preparing' : 'feedback.waitPrepare', {
            status: preparationSummary(statusPrep && statusPrep.preparation, t),
          })
        }
        else status = feedback.text
      }

      function changeDevice(event) {
        const next = event.target.value
        deviceIdRef.current = next
        setDeviceIdState(next)
        saveDevice(next)
      }

      function cancelActive() {
        if (phaseRef.current === 'feedback' || phaseRef.current === 'settings') closeFeedback()
        else if (sessionRef.current) sessionRef.current.cancel()
      }

      let activeContent
      if (phase === 'settings') {
        const known = devices.some((device) => device.deviceId === deviceId)
        const savedButNotListed = deviceId !== '' && !known
          ? [e('option', { key: 'saved-device', value: deviceId }, t('mic.deviceFallback', { index: devices.length + 1 }))]
          : []
        const options = [
          e('option', { key: 'system-default', value: '' }, t('mic.systemDefault')),
          ...devices.map((device, index) => e('option', { key: device.deviceId, value: device.deviceId },
            device.label || t('mic.deviceFallback', { index: index + 1 }))),
          ...savedButNotListed,
        ]
        activeContent = e(React.Fragment, null,
          e('span', { className: 'lv-device-label' }, t('mic.deviceLabel')),
          e('select', {
            className: 'lv-device-select', 'aria-label': t('mic.choose'), title: t('mic.choose'),
            value: deviceId, onChange: changeDevice,
          }, ...options),
          devices.length === 0
            ? e('span', { className: 'lv-feedback', role: 'status' }, t('mic.deviceEmpty'))
            : null,
          e('span', { className: 'lv-spacer' }),
        )
      } else if (phase === 'feedback') {
        activeContent = e(React.Fragment, null,
          e('span', { className: 'lv-feedback', role: 'status', title: status }, status),
          feedback && feedback.action
            ? e('button', { type: 'button', className: 'lv-action', onClick: runFeedbackAction }, feedback.action.label)
            : null,
          canRestartFromFeedback(feedback)
            ? e('button', {
              type: 'button', className: 'lv-round', 'aria-label': t('mic.start'), title: t('mic.start'),
              disabled: locked, onMouseDown: (event) => event.preventDefault(),
              onClick: () => { closeFeedback(); void begin() },
            }, e(MicIcon, { size: 16 }))
            : null,
        )
      } else {
        activeContent = e(React.Fragment, null,
          e(Waveform, { level: snap.level, active: phase === 'listening' }),
          e('span', {
            className: 'lv-status', role: 'status', 'aria-live': 'polite', title: status,
          },
            e('span', { className: 'lv-dot', 'data-mode': mode, 'data-phase': phase, 'aria-hidden': true }),
            e('span', { className: 'lv-status-text' }, status),
          ),
          phase === 'listening'
            ? e('button', {
              type: 'button', className: 'lv-round lv-stop', 'aria-label': t('stop'), title: t('stop'),
              onMouseDown: (event) => event.preventDefault(), onClick: () => { if (sessionRef.current) void sessionRef.current.requestStop() },
            }, e(StopIcon))
            : null,
          phase === 'requesting' || phase === 'finishing' ? e('span', { className: 'lv-spinner', 'aria-hidden': true }) : null,
        )
      }

      const control = active
        ? e('div', { className: 'lv-activity', 'data-phase': phase, role: 'group', 'aria-label': t('mic.start') },
          e('button', {
            type: 'button', className: 'lv-round', 'aria-label': t('cancel'), title: t('cancel'),
            onMouseDown: (event) => event.preventDefault(), onClick: cancelActive,
          }, e(CloseIcon)),
          activeContent,
        )
        : e('div', { className: 'lv-idle' },
          e('button', {
            type: 'button', className: 'lv-mic', disabled: locked, 'aria-label': t('mic.start'),
            title: t('mic.start'), onMouseDown: (event) => event.preventDefault(), onClick: () => { void begin() },
          }, e(MicIcon, { size: 18 })),
          e('button', {
            type: 'button', className: 'lv-gear', disabled: locked, 'aria-label': t('mic.choose'), title: t('mic.choose'),
            'aria-haspopup': 'dialog', onMouseDown: (event) => event.preventDefault(),
            onClick: () => { void refreshDevices(); setFeedback(null); changePhase('settings') },
          }, e(SettingsIcon)),
          e('div', { className: 'lv-modes', role: 'group', 'aria-label': t('mode.group') },
            e('button', {
              type: 'button', className: 'lv-mode', 'data-active': mode === 'local' ? 'true' : undefined,
              'aria-pressed': mode === 'local', title: t('mode.localTitle'), disabled: locked,
              onMouseDown: (event) => event.preventDefault(), onClick: () => changeMode('local'),
            }, t('mode.local')),
            e('button', {
              type: 'button', className: 'lv-mode', 'data-active': mode === 'api' ? 'true' : undefined,
              'aria-pressed': mode === 'api', title: t('mode.apiTitle'), disabled: locked,
              onMouseDown: (event) => event.preventDefault(), onClick: () => changeMode('api'),
            }, t('mode.api')),
          ),
        )

      return e(React.Fragment, null, e('style', null, CSS), control)
    }

    const CSS = `
.lv-idle{display:inline-flex;align-items:center;gap:4px;flex:none;height:28px}
.lv-mic{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit}
.lv-mic:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.lv-gear{display:inline-flex;align-items:center;justify-content:center;flex:none;width:24px;height:28px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit}
.lv-gear:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.lv-mic:focus-visible,.lv-gear:focus-visible,.lv-mode:focus-visible,.lv-round:focus-visible,.lv-action:focus-visible,.lv-device-select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.lv-mic:disabled,.lv-gear:disabled,.lv-mode:disabled{opacity:.45;cursor:default}
.lv-modes{display:inline-flex;align-items:center;gap:1px;box-sizing:border-box;height:24px;padding:2px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.lv-mode{display:inline-flex;align-items:center;justify-content:center;height:18px;min-width:28px;padding:0 5px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:11px;line-height:1;letter-spacing:0;white-space:nowrap;cursor:pointer}
.lv-mode:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.lv-mode[data-active="true"]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}
.lv-activity{display:flex;align-items:center;gap:10px;width:100%;min-width:0;min-height:34px}
.lv-round{display:inline-flex;align-items:center;justify-content:center;flex:none;width:32px;height:32px;padding:0;border:0;border-radius:50%;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);cursor:pointer;font:inherit}
.lv-round:hover{background:var(--dsw-alias-bg-base);border-color:var(--dsw-alias-border-l2)}
.lv-stop{background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}
.lv-stop:hover{background:var(--dsw-alias-brand-primary);opacity:.9}
.lv-wave{display:inline-flex;align-items:center;justify-content:center;gap:3px;flex:none;width:44px;height:24px;color:var(--dsw-alias-label-secondary)}
.lv-wave-bar{display:block;width:3px;min-height:4px;max-height:24px;border-radius:2px;background:currentColor;opacity:.78;transition:height 90ms linear}
.lv-status{display:inline-flex;align-items:center;gap:7px;flex:1 1 auto;min-width:0;font-size:12px;line-height:1.4;color:var(--dsw-alias-label-secondary)}
.lv-status-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
.lv-dot{display:inline-block;flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary)}
.lv-dot[data-mode="api"]{background:var(--dsw-alias-brand-primary)}
.lv-dot[data-phase="finishing"]{background:var(--dsw-alias-state-warn-primary)}
.lv-feedback{flex:1 1 auto;min-width:0;font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lv-action{display:inline-flex;align-items:center;justify-content:center;flex:none;height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
.lv-action:hover{background:var(--dsw-alias-bg-layer-2)}
.lv-device-label{flex:none;font-size:12px;line-height:1.4;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.lv-device-select{flex:1 1 auto;min-width:0;max-width:360px;height:28px;box-sizing:border-box;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:1.4;cursor:pointer}
.lv-device-select:hover{border-color:var(--dsw-alias-brand-primary)}
.lv-spacer{flex:1 1 auto;min-width:0}
.lv-spinner{flex:none;width:14px;height:14px;box-sizing:border-box;border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);border-radius:50%;animation:lv-spin .8s linear infinite}
@keyframes lv-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion: reduce){.lv-spinner{animation-duration:1.8s}.lv-wave-bar{transition:none}}
`

    // ---------------------------------------------------------------- plugin entry

    async function unwrap(result) {
      if (result && result.ok === true) return result.value
      if (result && result.ok === false) throw result.error || new Error('Speech service returned an error')
      return result
    }

    return {
      inject: ['remote', 'slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'live-voice-input: dictionaries')
        // The generated speech Remote is a dotted Cordis service: every access
        // must go through a scope that explicitly injected `remote.speech`.
        // Closing over the outer ctx here would fail with "without inject".
        ctx.inject(['remote.speech', 'slots', 'locale'], (scope) => {
          const actions = {
            loadCatalog: async () => await unwrap(await scope.remote.speech.catalog()),
            transcribe: async (request, signal) => await unwrap(await scope.remote.speech.transcribe(request, signal)),
            // The generated Remote has two positional parameters even though the
            // second (downloadSource options) is optional on the Host. Its client
            // arity guard rejects a one-argument call, so pass undefined explicitly.
            prepare: async (providerId) => { await unwrap(await scope.remote.speech.prepare(providerId, undefined)) },
          }
          scope.slots.inject('conversation.input.activity', () => scope.slots.register({
            name: 'conversation.input.activity',
            // Lower priority shadows the official click-to-record VoiceInput at 0.
            // The official bundle still owns model prep, credentials and speech Remote.
            priority: -10,
            locale: NS,
            inject: () => actions,
          }, LiveVoiceInput))
        })
      },
      // Pure pieces used by the dependency-free Node tests.
      __test: {
        LiveEngine, LiveVoiceError, PcmStore, MicCapture, createResampler,
        encodeWav, bytesToBase64, rmsOfChunk, normalizeTranscript, joinTranscripts,
        needsSpaceBetween, stripPlaceholders, failureCode, errorDescription,
        preparationSummary, formatDuration, formatBytes, providerIdFor, providerView,
        canRestartFromFeedback,
        CSS, NS,
      },
    }
  },
})
