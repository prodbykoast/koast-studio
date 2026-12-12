import { analyze, type Grid } from './analyze.ts'

/**
 * The beat page's one audio source: plays the preview through, seeks, and loops sections
 * seamlessly, all on Web Audio.
 *
 * Looping is AudioBufferSourceNode.loop with loopStart/loopEnd: the audio thread wraps at the exact
 * sample, no JS timer is involved, so the seam can't drift or hiccup when the page is busy (typing,
 * scrolling). Turning the loop on, off, or changing its length around the playhead is a live change
 * on the playing source (no restart, nothing audible but the new loop point). Moving to a section
 * that doesn't hold the playhead is scheduled on the audio clock for the next bar line, so it lands
 * on the one, never mid-bar. Only play and pause get an 8ms gain ramp (no clicks).
 *
 * If the preview can't be decoded (the file host refuses cross-origin reads, an old browser) the
 * engine falls back to an <audio> element: play, seek and a full-beat loop, no sections.
 */
export type LoopInfo = { mode: 'buffer'; grid: Grid; duration: number } | { mode: 'element'; reason: string }
export type Region = [number, number]

type Seg = { when: number; from: number; loop: Region | null }
type Nav = Navigator & { audioSession?: { type: string } }

// 50ms of silence. On iOS without navigator.audioSession, playing any media element inside the tap
// moves the page into the "playback" audio category, so Web Audio isn't muted by the ringer switch.
const SILENCE = 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYwLjE2LjEwMAAAAAAAAAAAAAAA//NwwAAAAAAAAAAAAEluZm8AAAAPAAAABAAAAR8Aubm5ubm5ubm5ubm5ubm5ubm5ubm5ubm50dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0ejo6Ojo6Ojo6Ojo6Ojo6Ojo6Ojo6Ojo6Oj/////////////////////////////////AAAAAExhdmM2MC4zMQAAAAAAAAAAAAAAACQCcQAAAAAAAAEfOUAvBwAAAAAAAAAAAAAAAAD/8xDEAAAAA0gAAAAATEFNRTMuMTAwVVVVVf/zEsQNAAADSAAAAABVVVVVVVVVVVVVVVVVVf/zEMQbAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxCgAAANIAAAAAFVVVVVVVVVVVVVVVVU='

export class LoopEngine {
  private ctx: AudioContext | null = null
  private buffer: AudioBuffer | null = null
  private src: AudioBufferSourceNode | null = null
  private gain: GainNode | null = null
  private el: HTMLAudioElement | null = null
  private seg: Seg = { when: 0, from: 0, loop: null } // what is sounding
  private next: Seg | null = null // a jump scheduled on the audio clock
  private paused = 0 // position while stopped, samples
  private elLoop = false
  private unlocked = false
  info: LoopInfo | null = null
  playing = false
  /** called when a play-through reaches the end */
  onEnd: (() => void) | null = null

  private url: string
  constructor(private urls: string[]) {
    this.url = urls[0] ?? ''
  }

  /** Fetch + decode + measure the bar grid. Safe to call before any user gesture. */
  async load(bpm: number | null, signal?: AbortSignal): Promise<LoopInfo> {
    let why = 'preview unavailable'
    for (const url of this.urls) {
      try {
        const res = await fetch(url, { mode: 'cors', signal })
        if (!res.ok) throw new Error(`preview ${res.status}`)
        const data = await res.arrayBuffer()
        this.buffer = await this.decode(data)
        this.url = url
        const chans = Array.from({ length: this.buffer.numberOfChannels }, (_, i) => this.buffer!.getChannelData(i))
        const grid = analyze(chans, this.buffer.sampleRate, bpm)
        this.info = { mode: 'buffer', grid, duration: this.buffer.duration }
        return this.info
      } catch (e) {
        if (signal?.aborted) throw e
        why = e instanceof Error ? e.message : why
      }
    }
    this.url = this.urls[0] ?? ''
    this.info = { mode: 'element', reason: why }
    return this.info
  }

  /** decodeAudioData, promise or (old WebKit) callback form */
  private decode(data: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = this.context()
    return new Promise((resolve, reject) => {
      const p = ctx.decodeAudioData(data, resolve, reject) as Promise<AudioBuffer> | undefined
      p?.then(resolve, reject)
    })
  }

  private context() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.ctx = new Ctx()
    }
    return this.ctx
  }

  /** Call synchronously inside a tap, before anything awaits: iOS only lets audio start in a gesture. */
  unlock() {
    if (this.info?.mode === 'element') return
    const nav = navigator as Nav // play through the ringer switch, like any media
    if (nav.audioSession) nav.audioSession.type = 'playback'
    else if (!this.unlocked && /iP(hone|ad|od)|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document) {
      const a = new Audio(SILENCE)
      a.setAttribute('playsinline', '')
      void a.play().catch(() => {})
    }
    this.unlocked = true
    const ctx = this.context()
    if (ctx.state !== 'running') void ctx.resume()
  }

  /** Peaks of the decoded preview for drawing, `n` bars. */
  peaks(n: number): number[] | null {
    if (!this.buffer) return null
    const d = this.buffer.getChannelData(0)
    const step = Math.floor(d.length / n)
    const out: number[] = []
    for (let i = 0; i < n; i++) {
      let m = 0
      for (let j = i * step; j < (i + 1) * step; j += 16) m = Math.max(m, Math.abs(d[j]))
      out.push(m)
    }
    const top = Math.max(...out) || 1
    return out.map((v) => v / top)
  }

  get sampleRate() {
    return this.buffer?.sampleRate ?? 44100
  }

  /** length in samples (element mode: from the element's duration once known) */
  get length() {
    if (this.buffer) return this.buffer.length
    return this.el && Number.isFinite(this.el.duration) ? this.el.duration * 44100 : 0
  }

  private now() {
    return this.ctx?.currentTime ?? 0
  }

  private source(from: number, loop: Region | null, when: number) {
    const src = this.ctx!.createBufferSource()
    src.buffer = this.buffer
    if (loop) {
      src.loop = true
      src.loopStart = loop[0] / this.sampleRate
      src.loopEnd = loop[1] / this.sampleRate
    }
    src.connect(this.gain!)
    src.onended = () => {
      if (this.src !== src || !this.playing) return
      // a play-through reached the end
      this.playing = false
      this.src = null
      this.paused = 0
      this.seg = { when: 0, from: 0, loop: null }
      this.onEnd?.()
    }
    src.start(when, from / this.sampleRate)
    return src
  }

  private settle() {
    if (this.next && this.now() >= this.next.when) {
      this.seg = this.next
      this.next = null
    }
  }

  /** Current position in buffer samples. */
  position(): number {
    if (this.info?.mode === 'element') return this.el ? this.el.currentTime * 44100 : this.paused
    if (!this.playing) return this.paused
    this.settle()
    const { when, from, loop } = this.seg
    const p = from + Math.max(0, this.now() - when) * this.sampleRate
    if (!loop) return Math.min(p, this.length)
    const [a, b] = loop
    return p < b ? p : a + ((p - a) % (b - a))
  }

  /** The loop region that is sounding right now (a scheduled jump counts once it has happened). */
  loop(): Region | null {
    this.settle()
    return this.playing ? this.seg.loop : null
  }

  /** Start at `from` (samples), looping `loop` if given. Call from a tap: iOS unlocks audio in a gesture. */
  async play(from: number, loop: Region | null) {
    if (this.info?.mode === 'element') return this.playElement(from, !!loop)
    if (!this.ctx || !this.buffer) return
    const nav = navigator as Nav // iOS: play through the ringer switch, like any media
    if (nav.audioSession) nav.audioSession.type = 'playback'
    // iOS can leave resume() pending ("interrupted" after a call): don't wait on it forever; a source
    // scheduled on a suspended context simply starts when the context runs
    if (this.ctx.state !== 'running') await Promise.race([this.ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 250))])
    this.kill()
    if (loop && (from < loop[0] || from >= loop[1])) from = loop[0]
    if (from >= this.buffer.length - 1) from = 0
    this.gain = this.ctx.createGain()
    this.gain.connect(this.ctx.destination)
    const when = this.now() + 0.03
    this.gain.gain.setValueAtTime(0, when)
    this.gain.gain.linearRampToValueAtTime(1, when + 0.008)
    this.seg = { when, from, loop }
    this.next = null
    this.src = this.source(from, loop, when)
    this.playing = true
  }

  pause() {
    if (this.info?.mode === 'element') {
      this.el?.pause()
      this.playing = false
      return
    }
    if (!this.playing || !this.ctx || !this.src || !this.gain) {
      this.playing = false
      return
    }
    this.paused = this.position()
    const t = this.now()
    this.gain.gain.cancelScheduledValues(t)
    this.gain.gain.setValueAtTime(this.gain.gain.value, t)
    this.gain.gain.linearRampToValueAtTime(0, t + 0.008)
    const src = this.src
    this.src = null
    src.stop(t + 0.01)
    this.next = null
    this.playing = false
  }

  /** Jump to `at` (samples). Playing: restarts there now; stopped: the next play starts there. */
  async seek(at: number, loop: Region | null) {
    if (this.info?.mode === 'element') {
      if (this.el) this.el.currentTime = at / 44100
      this.paused = at
      return
    }
    if (this.playing) await this.play(at, loop)
    else this.paused = at
  }

  /**
   * Set or clear the loop.
   * - clear: plays on through to the end, from where it is.
   * - a region holding the playhead: live loop points, nothing restarts.
   * - a region elsewhere: jumps there on the next bar line of `grid`, so it lands on the one.
   * Stopped: the next play starts in the region.
   */
  setLoop(loop: Region | null, grid?: { t0: number; bar: number }) {
    if (this.info?.mode === 'element') {
      this.elLoop = !!loop
      if (this.el) this.el.loop = this.elLoop
      return
    }
    if (!this.playing || !this.src || !this.ctx) {
      if (loop && (this.paused < loop[0] || this.paused >= loop[1])) this.paused = loop[0]
      return
    }
    this.settle()
    if (this.next) {
      // a jump is queued and hasn't sounded: retarget it, same moment
      const when = this.next.when
      this.src.onended = null
      this.src.stop()
      this.src.disconnect()
      const from = loop ? loop[0] : this.next.from
      this.src = this.source(from, loop, when)
      this.next = { when, from, loop }
      return
    }
    const pos = this.position()
    const now = this.now()
    if (!loop || (pos >= loop[0] && pos < loop[1] - 64)) {
      this.src.loop = !!loop
      if (loop) {
        this.src.loopStart = loop[0] / this.sampleRate
        this.src.loopEnd = loop[1] / this.sampleRate
      }
      this.seg = { when: now, from: pos, loop }
      return
    }
    let wait = (this.seg.loop?.[1] ?? this.length) - pos
    if (grid && grid.bar > 0) {
      const k = Math.ceil((pos - grid.t0) / grid.bar + 1e-6)
      wait = Math.min(wait, grid.t0 + k * grid.bar - pos)
    }
    let when = now + wait / this.sampleRate
    if (when - now < 0.04) when += grid && grid.bar > 0 ? grid.bar / this.sampleRate : 0.04
    const old = this.src
    old.onended = null
    old.stop(when)
    this.src = this.source(loop[0], loop, when)
    this.next = { when, from: loop[0], loop }
  }

  private kill() {
    if (this.src) {
      this.src.onended = null
      try {
        this.src.stop()
      } catch {
        // never started
      }
      this.src.disconnect()
    }
    this.gain?.disconnect()
    this.src = null
  }

  private async playElement(from: number, loop: boolean) {
    if (!this.el) {
      this.el = Object.assign(new Audio(this.url), { preload: 'auto' })
      this.el.setAttribute('playsinline', '')
      this.el.addEventListener('ended', () => {
        this.playing = false
        this.paused = 0
        this.onEnd?.()
      })
    }
    this.el.loop = loop || this.elLoop
    try {
      if (Math.abs(this.el.currentTime * 44100 - from) > 4410) this.el.currentTime = from / 44100
      await this.el.play()
      this.playing = true
    } catch {
      this.playing = false
    }
  }

  dispose() {
    this.kill()
    this.el?.pause()
    this.el?.removeAttribute('src')
    this.el = null
    void this.ctx?.close()
    this.ctx = null
    this.buffer = null
    this.playing = false
  }
}
