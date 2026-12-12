import { analyze, type Grid } from './analyze.ts'

/**
 * Seamless loop playback on Web Audio.
 *
 * The loop itself is AudioBufferSourceNode.loop with loopStart/loopEnd: the audio thread wraps at
 * the exact sample, no JS timer is involved, so the seam can't drift or hiccup when the page is
 * busy (typing, scrolling, a background tab). Changing the region while playing is scheduled on the
 * audio clock for the moment the current pass reaches its end: the new region starts on that exact
 * sample and the old one stops there, so a 4 -> 8 bar switch lands on the bar line, never mid-bar.
 * Only start and stop get a 8ms gain ramp (no clicks); the seam itself is never faded.
 *
 * If the preview can't be decoded (the file host refuses cross-origin reads, an old browser) the
 * engine falls back to an <audio loop> element: full-beat loop only, and `exact` is false.
 */
export type LoopInfo = { mode: 'buffer'; grid: Grid; duration: number } | { mode: 'element'; reason: string }

type Pending = { when: number; region: [number, number]; from: number }

type Nav = Navigator & { audioSession?: { type: string } }

export class LoopEngine {
  private ctx: AudioContext | null = null
  private buffer: AudioBuffer | null = null
  private src: AudioBufferSourceNode | null = null
  private gain: GainNode | null = null
  private el: HTMLAudioElement | null = null
  private region: [number, number] = [0, 0]
  private origin = 0 // ctx time at which buffer sample `from` played
  private from = 0
  private pending: Pending | null = null
  info: LoopInfo | null = null
  playing = false

  constructor(private url: string) {}

  /** Fetch + decode + measure the bar grid. Safe to call before any user gesture. */
  async load(bpm: number | null, signal?: AbortSignal): Promise<LoopInfo> {
    try {
      const res = await fetch(this.url, { mode: 'cors', signal })
      if (!res.ok) throw new Error(`preview ${res.status}`)
      const data = await res.arrayBuffer()
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.ctx = new Ctx({ latencyHint: 'playback' })
      this.buffer = await this.ctx.decodeAudioData(data)
      const chans = Array.from({ length: this.buffer.numberOfChannels }, (_, i) => this.buffer!.getChannelData(i))
      const grid = analyze(chans, this.buffer.sampleRate, bpm)
      this.info = { mode: 'buffer', grid, duration: this.buffer.duration }
    } catch (e) {
      if (signal?.aborted) throw e
      this.info = { mode: 'element', reason: e instanceof Error ? e.message : 'preview unavailable' }
    }
    return this.info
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

  private now() {
    return this.ctx?.currentTime ?? 0
  }

  private startSource(region: [number, number], from: number, when: number) {
    const ctx = this.ctx!
    const src = ctx.createBufferSource()
    src.buffer = this.buffer
    src.loop = true
    src.loopStart = region[0] / this.sampleRate
    src.loopEnd = region[1] / this.sampleRate
    src.connect(this.gain!)
    src.start(when, from / this.sampleRate)
    return src
  }

  /** Start looping `region` (samples). Call from a tap/click: iOS only unlocks audio in a gesture. */
  async play(region: [number, number]) {
    if (this.info?.mode === 'element') return this.playElement()
    if (!this.ctx || !this.buffer) return
    // iOS: Web Audio follows the ringer switch unless the session says it's media playback
    const nav = navigator as Nav
    if (nav.audioSession) nav.audioSession.type = 'playback'
    if (this.ctx.state !== 'running') await this.ctx.resume()
    this.stopNow()
    this.gain = this.ctx.createGain()
    this.gain.connect(this.ctx.destination)
    const when = this.now() + 0.03
    this.gain.gain.setValueAtTime(0, when)
    this.gain.gain.linearRampToValueAtTime(1, when + 0.008)
    this.region = region
    this.from = region[0]
    this.origin = when
    this.pending = null
    this.src = this.startSource(region, region[0], when)
    this.playing = true
  }

  /** Switch region. Playing: lands exactly where the current pass ends. Stopped: just remembered. */
  setRegion(region: [number, number]) {
    if (!this.playing || !this.ctx || !this.src) {
      this.region = region
      this.from = region[0]
      return
    }
    this.commit()
    if (this.pending) {
      // a switch is already queued and hasn't sounded yet: replace it, same boundary
      const when = this.pending.when
      this.src.stop()
      this.src.disconnect()
      this.src = this.startSource(region, region[0], when)
      this.pending = { when, region, from: region[0] }
      return
    }
    const pos = this.position()
    const sr = this.sampleRate
    let toEnd = (this.region[1] - pos) / sr
    // too close to the seam to schedule safely: take the one after
    if (toEnd < 0.04) toEnd += (this.region[1] - this.region[0]) / sr
    const when = this.now() + toEnd
    const next = this.startSource(region, region[0], when)
    this.src.stop(when)
    this.src = next
    this.pending = { when, region, from: region[0] }
  }

  private commit() {
    if (this.pending && this.now() >= this.pending.when) {
      this.region = this.pending.region
      this.from = this.pending.from
      this.origin = this.pending.when
      this.pending = null
    }
  }

  /** Current playback position in buffer samples (for the bar counter / playhead). */
  position(): number {
    if (this.info?.mode === 'element') return this.el ? this.el.currentTime * 44100 : 0
    if (!this.playing) return this.region[0]
    this.commit()
    const [a, b] = this.region
    const p = this.from + Math.max(0, this.now() - this.origin) * this.sampleRate
    return p < b ? p : a + ((p - a) % (b - a))
  }

  /** Region that is audible right now (a scheduled switch counts once it has happened). */
  current(): [number, number] {
    this.commit()
    return this.region
  }

  stop() {
    if (this.el) this.el.pause()
    if (!this.ctx || !this.src || !this.gain) {
      this.playing = false
      return
    }
    const t = this.now()
    this.gain.gain.cancelScheduledValues(t)
    this.gain.gain.setValueAtTime(this.gain.gain.value, t)
    this.gain.gain.linearRampToValueAtTime(0, t + 0.008)
    this.src.stop(t + 0.01)
    this.src = null
    this.pending = null
    this.playing = false
  }

  private stopNow() {
    try {
      this.src?.stop()
    } catch {
      // never started
    }
    this.src?.disconnect()
    this.gain?.disconnect()
    this.src = null
  }

  private async playElement() {
    this.el ??= Object.assign(new Audio(this.url), { loop: true, preload: 'auto' })
    try {
      await this.el.play()
      this.playing = true
    } catch {
      this.playing = false
    }
  }

  dispose() {
    this.stopNow()
    this.el?.pause()
    this.el?.removeAttribute('src')
    this.el = null
    void this.ctx?.close()
    this.ctx = null
    this.buffer = null
    this.playing = false
  }
}
