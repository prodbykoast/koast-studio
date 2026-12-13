import { useEffect, useRef, useState } from 'react'

/**
 * The beat page's waveform, drawn at device resolution: thin mirrored bars (body = RMS, solid;
 * peak = faint), a hairline tick on every bar line and a taller one every 4 bars. Two identical
 * canvases: dim underneath, bone on top, clipped to what's lit (the loop, or up to the playhead),
 * so moving the playhead or the loop never redraws.
 */
type Pct = [number, number]
type Ticks = { t0: number; bar: number; bars: number } | null

export default function DeckWave({ wave, peaks, total, ticks, lit, bare = false }: { wave: Float32Array | null; peaks: number[] | null; total: number; ticks: Ticks; lit: Pct | null; bare?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const base = useRef<HTMLCanvasElement>(null)
  const top = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!size.w || !size.h) return
    const css = getComputedStyle(document.documentElement)
    const bone = css.getPropertyValue('--color-bone').trim() || '#ece6da'
    const dim = css.getPropertyValue('--color-dim').trim() || '#6b665e'
    const pts = points(wave, peaks)
    if (base.current) draw(base.current, size, pts, total, ticks, dim, 0.55, bare)
    if (top.current) draw(top.current, size, pts, total, ticks, bone, 1, bare)
  }, [size, wave, peaks, total, ticks, bare])

  const clip = lit ? `inset(0 ${100 - lit[1]}% 0 ${lit[0]}%)` : 'inset(0 100% 0 0)'
  return (
    <div ref={box} aria-hidden="true" className="pointer-events-none absolute inset-0">
      <canvas ref={base} className="absolute inset-0 size-full" />
      <canvas ref={top} className="absolute inset-0 size-full" style={{ clipPath: clip }} />
    </div>
  )
}

type Points = { pk: ArrayLike<number>; rms: ArrayLike<number>; n: number } | null

function points(wave: Float32Array | null, peaks: number[] | null): Points {
  if (wave?.length) {
    const n = wave.length / 2
    const pk = new Float32Array(n), rms = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      pk[i] = wave[i * 2]
      rms[i] = wave[i * 2 + 1]
    }
    return { pk, rms, n }
  }
  if (peaks?.length) {
    const t = Math.max(...peaks) || 1
    const pk = peaks.map((v) => v / t)
    return { pk, rms: pk.map((v) => v * 0.6), n: pk.length }
  }
  return null
}

const TICK = 6 // css px under the wave for the bar ticks

// bare: no tick band under the wave (the /beats list rows), the wave takes the full height
function draw(c: HTMLCanvasElement, size: { w: number; h: number }, pts: Points, total: number, ticks: Ticks, color: string, alpha: number, bare = false) {
  const dpr = Math.min(3, window.devicePixelRatio || 1)
  const W = Math.round(size.w * dpr), H = Math.round(size.h * dpr)
  if (c.width !== W) c.width = W
  if (c.height !== H) c.height = H
  const g = c.getContext('2d')
  if (!g) return
  g.clearRect(0, 0, W, H)
  g.fillStyle = color

  // the wave: a 1px bar every 2px, mirrored about the middle of its band. Loud masters hit the
  // ceiling everywhere, so the solid body follows loudness (RMS, scaled to the loudest moment) and
  // the peak only shows as a faint outline: sections and the drop read at a glance
  const band = bare ? H : H - Math.round((TICK + 2) * dpr)
  const mid = band / 2
  const bw = Math.max(1, Math.round(dpr)), step = bw * 2
  const cols = Math.floor(W / step)
  let loud = 0.05
  if (pts) for (let j = 0; j < pts.n; j++) if (pts.rms[j] > loud) loud = pts.rms[j]
  const shape = (v: number) => Math.min(1, Math.max(0, v)) * mid * 0.96
  for (let i = 0; i < cols; i++) {
    let pk = 0.012, rms = 0.006
    if (pts) {
      const a = Math.floor((i * pts.n) / cols), z = Math.max(a + 1, Math.floor(((i + 1) * pts.n) / cols))
      for (let j = a; j < z && j < pts.n; j++) {
        if (pts.pk[j] > pk) pk = pts.pk[j]
        if (pts.rms[j] > rms) rms = pts.rms[j]
      }
    }
    const x = i * step
    const hp = Math.max(dpr * 0.5, shape(pk)), hr = Math.max(dpr * 0.5, shape(Math.pow(rms / loud, 1.15) * 0.92))
    g.globalAlpha = alpha * 0.22
    g.fillRect(x, mid - hp, bw, hp * 2)
    g.globalAlpha = alpha
    g.fillRect(x, mid - hr, bw, hr * 2)
  }

  // bar lines: a hairline per bar when there's room, a taller one every 4 bars (bar 1, 5, 9…)
  if (ticks && total > 0 && ticks.bar > 0) {
    const px = (ticks.bar / total) * W
    const lw = Math.max(1, Math.round(dpr * 0.75))
    for (let k = 0; k <= ticks.bars; k++) {
      const phrase = k % 4 === 0
      if (!phrase && px < 4 * dpr) continue
      if (phrase && px * 4 < 5 * dpr) continue
      const x = Math.round(((ticks.t0 + k * ticks.bar) / total) * W)
      const h = Math.round((phrase ? TICK : TICK / 2) * dpr)
      g.globalAlpha = alpha * (phrase ? 0.8 : 0.45)
      g.fillRect(x, H - h, lw, h)
    }
  }
  g.globalAlpha = 1
}
