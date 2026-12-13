import type { Grid } from './loop/analyze.ts'

/**
 * The site's one audio engine. Lives for the whole visit (outside React), so nothing restarts
 * on navigation: the grid, the mini bar and the beat page all drive this same instance.
 *
 * Two ways to sound one track, never both at once:
 * - element: one reused <audio>, streams from the first byte. Grid taps start here: no waiting
 *   for a 3 MB download, and iOS keeps it going with the screen off.
 * - buffer: the decoded preview on Web Audio, for sample-exact loops. AudioBufferSourceNode.loop
 *   wraps on the audio thread, so the seam can't drift when the page is busy. Only beat pages
 *   decode (prepare), never the grid.
 * Turning a loop on while the element plays hands over on the next bar line: the buffer starts on
 * the one and the element stops there, so the music keeps going, no restart.
 *
 * All times are seconds. A region is [start, end) in seconds of the preview file.
 */
export type Region = [number, number]
export type Track = { id: string; urls: string[]; bpm: number | null }
export type Prepared = { mode: 'buffer'; grid: Grid; duration: number; peaks: number[]; wave: Float32Array } | { mode: 'element'; reason: string }
type BarGrid = { t0: number; bar: number } // seconds

type Seg = { when: number; from: number; loop: Region | null }
type Nav = Navigator & { audioSession?: { type: string } }

// 50ms of silence. On iOS without navigator.audioSession, playing any media element inside the tap
// moves the page into the "playback" audio category, so Web Audio isn't muted by the ringer switch.
const SILENCE =
  'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYwLjE2LjEwMAAAAAAAAAAAAAAA//NwwAAAAAAAAAAAAEluZm8AAAAPAAAABAAAAR8Aubm5ubm5ubm5ubm5ubm5ubm5ubm5ubm50dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0ejo6Ojo6Ojo6Ojo6Ojo6Ojo6Ojo6Ojo6Oj/////////////////////////////////AAAAAExhdmM2MC4zMQAAAAAAAAAAAAAAACQCcQAAAAAAAAEfOUAvBwAAAAAAAAAAAAAAAAD/8xDEAAAAA0gAAAAATEFNRTMuMTAwVVVVVf/zEsQNAAADSAAAAABVVVVVVVVVVVVVVVVVVf/zEMQbAAADSAAAAABVVVVVVVVVVVVVVVVV//MQxCgAAANIAAAAAFVVVVVVVVVVVVVVVVU='

type Entry = { buffer: AudioBuffer | null; info: Prepared }

export class AudioEngine {
  track: Track | null = null
  playing = false
  mode: 'element' | 'buffer' = 'element'

  private ctx: AudioContext | null = null
  private el: HTMLAudioElement | null = null
  private unlocked = false
  private listeners = new Set<() => void>()

  // decoded previews: the current track's and the last prepared one (two at most: ~60 MB each)
  private entries = new Map<string, Entry>()
  private pending = new Map<string, Promise<Prepared>>()

  // buffer playback
  private buffer: AudioBuffer | null = null
  private src: AudioBufferSourceNode | null = null
  private gain: GainNode | null = null
  private seg: Seg = { when: 0, from: 0, loop: null }
  private prev: Seg | null = null // the segment before `seg`, still audible for the output latency
  private next: Seg | null = null
  private handoff: { at: number; timer: number } | null = null // element -> buffer, scheduled
  private paused = 0 // position while stopped
  private selfPause = false
  private pendingSeek: number | null = null
  private pendingRatio: number | null = null

  // element: loop the whole file (no decoded buffer to loop sections with)
  private elLoop = false

  subscribe(fn: () => void) {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  private emit() {
    for (const fn of this.listeners) fn()
  }

  /* ---------- the <audio> element ---------- */

  private element() {
    if (this.el) return this.el
    const a = new Audio()
    a.preload = 'none'
    a.setAttribute('playsinline', '')
    a.addEventListener('play', () => {
      if (this.mode === 'element' && !this.playing) {
        this.playing = true
        this.emit()
      }
    })
    // paused from outside (headphones out, lock screen, a call): reflect it
    a.addEventListener('pause', () => {
      if (this.selfPause || this.mode !== 'element' || this.handoff) return
      if (this.playing) {
        this.playing = false
        this.paused = a.currentTime
        this.emit()
      }
    })
    a.addEventListener('ended', () => {
      if (this.mode !== 'element' || this.elLoop) return
      this.playing = false
      this.paused = 0
      this.emit()
    })
    a.addEventListener('loadedmetadata', () => {
      if (this.pendingRatio != null && Number.isFinite(a.duration)) {
        this.pendingSeek = this.pendingRatio * a.duration
        this.pendingRatio = null
      }
      if (this.pendingSeek != null) {
        a.currentTime = this.pendingSeek
        this.pendingSeek = null
      }
      this.emit()
    })
    // our preview route failed (not deployed, upstream down): the BeatStars URL, once
    a.addEventListener('error', () => {
      const next = a.dataset.fallback
      if (next && a.src !== next) {
        a.dataset.fallback = ''
        a.src = next
        if (this.playing && this.mode === 'element') a.play().catch(() => this.stopped())
        return
      }
      if (this.mode === 'element') this.stopped()
    })
    this.el = a
    return a
  }

  private stopped() {
    this.playing = false
    this.emit()
  }

  private elPause() {
    if (!this.el || this.el.paused) return
    this.selfPause = true
    this.el.pause()
    this.selfPause = false
  }

  /* ---------- Web Audio ---------- */

  private context() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.ctx = new Ctx()
    }
    return this.ctx
  }

  /** Call synchronously inside a tap, before anything awaits: iOS only starts Web Audio in a gesture. */
  unlock() {
    const nav = navigator as Nav // play through the ringer switch, like any media
    if (nav.audioSession) nav.audioSession.type = 'playback'
    // (skipped while our element streams: the page is already in the playback category, and a second
    // media element starting could interrupt it)
    else if (!this.unlocked && !(this.el && !this.el.paused) && /iP(hone|ad|od)|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document) {
      const a = new Audio(SILENCE)
      a.setAttribute('playsinline', '')
      void a.play().catch(() => {})
    }
    this.unlocked = true
    const ctx = this.context()
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  }

  private now() {
    return this.ctx?.currentTime ?? 0
  }

  /** Fetch + decode + measure the bar grid. Safe before any gesture; cached per beat. */
  prepare(t: Track): Promise<Prepared> {
    const have = this.entries.get(t.id)
    if (have) return Promise.resolve(have.info)
    const wait = this.pending.get(t.id)
    if (wait) return wait
    const job = (async (): Promise<Prepared> => {
      let why = 'preview unavailable'
      for (const url of t.urls) {
        try {
          const res = await fetch(url, { mode: 'cors' })
          if (!res.ok) {
            res.body?.cancel().catch(() => {}) // don't leave the error body hanging open
            throw new Error(`preview ${res.status}`)
          }
          const buffer = await this.decode(await res.arrayBuffer())
          const { analyze } = await import('./loop/analyze.ts')
          const chans = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))
          const grid = analyze(chans, buffer.sampleRate, t.bpm)
          const info: Prepared = { mode: 'buffer', grid, duration: buffer.duration, peaks: peaksOf(buffer, 64), wave: waveOf(buffer, WAVE_POINTS) }
          this.keep(t.id, { buffer, info })
          return info
        } catch (e) {
          why = e instanceof Error ? e.message : why
        }
      }
      const info: Prepared = { mode: 'element', reason: why }
      this.keep(t.id, { buffer: null, info })
      return info
    })()
    this.pending.set(t.id, job)
    void job.finally(() => this.pending.delete(t.id))
    return job
  }

  /** Already prepared (sync), or null. */
  prepared(id: string): Prepared | null {
    return this.entries.get(id)?.info ?? null
  }

  private keep(id: string, e: Entry) {
    this.entries.delete(id)
    this.entries.set(id, e)
    // drop the oldest decoded previews, never the one that's loaded
    for (const k of this.entries.keys()) {
      if (this.entries.size <= 2) break
      if (k !== this.track?.id && k !== id) this.entries.delete(k)
    }
  }

  /** decodeAudioData, promise or (old WebKit) callback form */
  private decode(data: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = this.context()
    return new Promise((resolve, reject) => {
      const p = ctx.decodeAudioData(data, resolve, reject) as Promise<AudioBuffer> | undefined
      p?.then(resolve, reject)
    })
  }

  private source(from: number, loop: Region | null, when: number) {
    const src = this.ctx!.createBufferSource()
    src.buffer = this.buffer
    if (loop) {
      src.loop = true
      src.loopStart = loop[0]
      src.loopEnd = loop[1]
    }
    src.connect(this.gain!)
    src.onended = () => {
      if (this.src !== src || !this.playing) return
      // a play-through reached the end
      this.playing = false
      this.src = null
      this.paused = 0
      this.seg = { when: 0, from: 0, loop: null }
      this.emit()
    }
    src.start(when, from)
    return src
  }

  private settle() {
    if (this.next && this.now() >= this.next.when) {
      this.prev = this.seg
      this.seg = this.next
      this.next = null
    }
    if (this.handoff && this.now() >= this.handoff.at) this.finishHandoff()
  }

  private kill() {
    if (this.handoff) {
      clearTimeout(this.handoff.timer)
      this.handoff = null
    }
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
    this.gain = null
    this.next = null
  }

  private startBuffer(from: number, loop: Region | null, when: number) {
    const ctx = this.ctx!
    this.gain = ctx.createGain()
    this.gain.connect(ctx.destination)
    this.gain.gain.setValueAtTime(0, when)
    this.gain.gain.linearRampToValueAtTime(1, when + 0.008)
    this.seg = { when, from, loop }
    this.prev = null
    this.next = null
    this.src = this.source(from, loop, when)
  }

  /* ---------- transport ---------- */

  /** Seconds into the preview: what the engine is playing now (transport: pause, seek, loops). */
  position(): number {
    return this.at(0)
  }

  /**
   * What the listener hears now: the position minus the output latency (speaker / Bluetooth
   * buffer). Drives the counter and playhead so they land with the sound, not ahead of it.
   */
  heard(): number {
    return this.at(this.lag())
  }

  /** The loop the listener hears now (same latency as heard()). */
  heardLoop(): Region | null {
    if (!this.playing) return null
    this.settle()
    if (this.mode === 'element') return this.loop()
    if (this.handoff) return null
    return this.segAt(this.now() - this.lag()).loop
  }

  private lag() {
    const lat = this.mode === 'buffer' && this.ctx ? this.ctx.outputLatency || this.ctx.baseLatency || 0 : 0
    return Math.min(0.5, Math.max(0, lat))
  }

  // a change (jump, live loop edit) made within the output latency isn't audible yet
  private segAt(t: number): Seg {
    return this.prev && t < this.seg.when ? this.prev : this.seg
  }

  private at(lag: number): number {
    if (!this.track) return 0
    if (this.mode === 'element') return this.el && this.el.src ? (this.pendingSeek ?? this.el.currentTime) : this.paused
    if (!this.playing) return this.paused
    this.settle()
    if (this.handoff && this.el) return this.el.currentTime // the element still sounds until the bar line
    const t = this.now() - lag
    const seg = this.segAt(t)
    const p = seg.from + Math.max(0, t - seg.when)
    if (!seg.loop) return Math.min(p, this.duration())
    const [a, b] = seg.loop
    return p < b ? p : a + ((p - a) % (b - a))
  }

  duration(): number {
    if (this.mode === 'buffer' && this.buffer) return this.buffer.duration
    if (this.el && Number.isFinite(this.el.duration)) return this.el.duration
    const e = this.track && this.entries.get(this.track.id)
    return e?.info.mode === 'buffer' ? e.info.duration : 0
  }

  /** The loop that is sounding (a scheduled jump counts once it has happened). */
  loop(): Region | null {
    if (!this.playing) return null
    this.settle()
    if (this.mode === 'element') return this.elLoop && this.duration() ? [0, this.duration()] : null
    if (this.handoff) return null
    return this.seg.loop
  }

  private setTrack(t: Track) {
    if (this.track?.id === t.id) {
      this.track = t
      return
    }
    this.kill()
    this.elPause()
    this.track = t
    this.playing = false
    this.wanted = null
    this.mode = 'element'
    this.buffer = null
    this.paused = 0
    this.pendingSeek = null
    this.pendingRatio = null
    this.elLoop = false
    const a = this.element()
    const [first, second] = t.urls
    a.dataset.fallback = second ?? ''
    a.src = first ?? ''
    // keep the freshest decode, drop the rest beyond two
    const e = this.entries.get(t.id)
    if (e) this.keep(t.id, e)
  }

  /**
   * Play `t` (or the current track) from `from` seconds (default: where it is), looping `loop`.
   * Call synchronously from a tap: iOS starts media only inside the gesture, so the element's
   * play() and the context resume happen before anything awaits.
   */
  play(t?: Track, opts: { from?: number; loop?: Region | null } = {}) {
    if (t) this.setTrack(t)
    const track = this.track
    if (!track) return
    const entry = this.entries.get(track.id)
    let from = opts.from ?? this.position()
    const loop = opts.loop === undefined ? this.loop() ?? this.wanted : opts.loop
    this.wanted = loop
    // looping and no explicit start: always from the top of the loop (the one), never mid-loop
    if (opts.from === undefined && loop) from = loop[0]
    if (this.playing) this.pauseNow()

    if (entry?.buffer) {
      // decoded: Web Audio, exact loops
      this.unlock()
      this.kill()
      this.elPause()
      this.mode = 'buffer'
      this.buffer = entry.buffer
      if (loop && (from < loop[0] || from >= loop[1])) from = loop[0]
      if (from >= this.buffer.duration - 0.01) from = 0
      this.playing = true
      // scheduled on the context clock: if iOS leaves resume() pending (after a call), a suspended
      // clock doesn't move, so it still starts 30ms after the context runs
      this.startBuffer(from, loop, this.now() + 0.03)
      this.emit()
      return
    }

    // streaming element
    this.mode = 'element'
    const a = this.element()
    this.elLoop = !!loop
    a.loop = this.elLoop
    if (a.readyState >= 1) {
      if (Math.abs(a.currentTime - from) > 0.1) a.currentTime = from
    } else if (from > 0) this.pendingSeek = from
    this.playing = true
    a.play().catch(() => this.stopped())
    this.emit()
  }

  /** what the next play loops, when nothing is sounding */
  private wanted: Region | null = null

  private pauseNow() {
    if (this.mode === 'element') {
      this.paused = this.el?.currentTime ?? 0
      this.elPause()
    } else {
      this.paused = this.position()
      if (this.handoff) {
        this.kill()
        this.elPause()
      } else if (this.ctx && this.src && this.gain) {
        const t = this.now()
        this.gain.gain.cancelScheduledValues(t)
        this.gain.gain.setValueAtTime(this.gain.gain.value, t)
        this.gain.gain.linearRampToValueAtTime(0, t + 0.008)
        const src = this.src
        src.onended = null
        src.stop(t + 0.01)
        this.src = null
        this.next = null
      }
    }
    this.playing = false
  }

  pause() {
    if (!this.playing) return
    this.wanted = this.loop()
    this.pauseNow()
    this.emit()
  }

  toggle(t?: Track) {
    if (t && this.track?.id !== t.id) return this.play(t)
    if (this.playing) this.pause()
    else this.play()
  }

  /** Stop and forget the track: the mini bar goes away. */
  close() {
    this.pauseNow()
    this.kill()
    this.track = null
    this.buffer = null
    this.mode = 'element'
    this.wanted = null
    if (this.el) {
      this.el.removeAttribute('src')
      this.el.load()
    }
    this.emit()
  }

  /** Jump to `at` seconds. Playing: from there now; stopped: the next play starts there. */
  seek(at: number) {
    if (!this.track) return
    if (this.mode === 'element') {
      const a = this.element()
      if (a.readyState >= 1) a.currentTime = at
      else this.pendingSeek = at
      this.paused = at
      this.emit()
      return
    }
    if (this.playing) this.play(undefined, { from: at, loop: this.loop() })
    else this.paused = at
    this.emit()
  }

  /** Seek to a fraction of the preview; before its length is known, as soon as it is. */
  seekRatio(r: number) {
    const d = this.duration()
    if (d > 0) return this.seek(r * d)
    this.pendingRatio = r
  }

  /**
   * Set or clear the loop of the current track.
   * - clear: plays on through to the end, from where it is.
   * - a region holding the playhead: live loop points, nothing restarts.
   * - a region elsewhere: jumps there on the next bar line of `grid`, so it lands on the one.
   * - element playing and the preview decoded: hands over to the buffer on the next bar line.
   * Stopped: the next play starts in the region.
   */
  setLoop(loop: Region | null, grid?: BarGrid) {
    if (!this.track) return
    this.wanted = loop
    const entry = this.entries.get(this.track.id)
    if (!this.playing) {
      if (loop && (this.paused < loop[0] || this.paused >= loop[1])) {
        this.paused = loop[0]
        if (this.mode === 'element') this.seek(loop[0])
      }
      this.emit()
      return
    }
    if (this.mode === 'element') {
      if (loop && entry?.buffer) this.toBuffer(entry.buffer, grid)
      else {
        this.elLoop = !!loop
        if (this.el) this.el.loop = this.elLoop
      }
      this.emit()
      return
    }
    if (!this.src || !this.ctx) return
    this.settle()
    if (this.next || this.handoff) {
      // a jump is queued and hasn't sounded: retarget it, same moment
      const when = this.next?.when ?? this.handoff!.at
      const from = loop ? loop[0] : (this.next?.from ?? this.seg.from)
      this.src.onended = null
      this.src.stop()
      this.src.disconnect()
      this.src = this.source(from, loop, when)
      this.seg = { when, from, loop }
      if (this.next) this.next = { when, from, loop }
      this.emit()
      return
    }
    const pos = this.position()
    const now = this.now()
    if (!loop || (pos >= loop[0] && pos < loop[1] - 0.0015)) {
      this.src.loop = !!loop
      if (loop) {
        this.src.loopStart = loop[0]
        this.src.loopEnd = loop[1]
      }
      this.prev = this.seg
      this.seg = { when: now, from: pos, loop }
      this.emit()
      return
    }
    const when = now + this.untilBar(pos, this.seg.loop?.[1] ?? this.duration(), grid)
    const old = this.src
    old.onended = null
    old.stop(when)
    this.src = this.source(loop[0], loop, when)
    this.next = { when, from: loop[0], loop }
    this.emit()
  }

  /** seconds from `pos` to the next bar line (or `end`), at least 40ms out */
  private untilBar(pos: number, end: number, grid?: BarGrid) {
    let wait = end - pos
    if (grid && grid.bar > 0) {
      const k = Math.ceil((pos - grid.t0) / grid.bar + 1e-6)
      wait = Math.min(wait, grid.t0 + k * grid.bar - pos)
    }
    if (wait < 0.04) wait += grid && grid.bar > 0 ? grid.bar : 0.04
    return wait
  }

  /** The element is playing; start the decoded buffer on the next bar line and stop the element there. */
  private toBuffer(buffer: AudioBuffer, grid?: BarGrid) {
    this.unlock() // a chip tap: still inside the gesture
    const ctx = this.ctx!
    const id = this.track?.id
    const go = () => {
      const loop = this.wanted
      if (!loop || !this.playing || this.mode !== 'element' || this.track?.id !== id || !this.el) return
      if (ctx.state !== 'running') return // iOS kept the context down: keep streaming, no section
      const pos = this.el.currentTime
      const wait = this.untilBar(pos, this.duration(), grid)
      const line = pos + wait // where the element will be at the bar line
      const from = line >= loop[0] && line < loop[1] ? line : loop[0]
      this.kill()
      this.buffer = buffer
      this.mode = 'buffer'
      const when = this.now() + wait
      this.startBuffer(from, loop, when)
      this.handoff = { at: when, timer: window.setTimeout(() => this.finishHandoff(), wait * 1000) }
      this.emit()
    }
    if (ctx.state === 'running') go()
    else void Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]).then(go)
  }

  private finishHandoff() {
    if (!this.handoff) return
    clearTimeout(this.handoff.timer)
    this.handoff = null
    this.elPause()
    this.emit()
  }
}

/** Points in the beat page's waveform: plenty for a 1440 screen at device resolution. */
const WAVE_POINTS = 2048

/**
 * Detailed waveform: per point, the peak (max |sample| over all channels) and the body (RMS),
 * interleaved [peak0, rms0, peak1, rms1, ...] and scaled so the loudest peak is 1.
 */
function waveOf(b: AudioBuffer, n: number): Float32Array {
  const chans = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i))
  const len = b.length
  const out = new Float32Array(n * 2)
  let top = 0
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * len) / n), z = Math.max(a + 1, Math.floor(((i + 1) * len) / n))
    let pk = 0, sq = 0
    for (const d of chans) {
      for (let j = a; j < z; j++) {
        const v = d[j]
        const m = v < 0 ? -v : v
        if (m > pk) pk = m
        sq += v * v
      }
    }
    out[i * 2] = pk
    out[i * 2 + 1] = Math.sqrt(sq / ((z - a) * chans.length))
    if (pk > top) top = pk
  }
  if (top > 0) for (let i = 0; i < out.length; i++) out[i] /= top
  return out
}

function peaksOf(b: AudioBuffer, n: number): number[] {
  const d = b.getChannelData(0)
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

let engine: AudioEngine | null = null
/** The one engine for the whole visit. */
export function audioEngine() {
  return (engine ??= new AudioEngine())
}
