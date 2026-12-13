/**
 * Where the playhead is in musical terms. Pure, so the counter can't drift from the loop.
 *
 * Bars are counted from the loop's own start. Loop points are whole samples (rounded from the
 * fractional grid), so a loop start can sit up to half a sample before its true bar line; flooring
 * absolute positions then named the previous bar and the count opened on "2/4". Here the origin
 * is the exact bar line the loop start was rounded from, with half a sample of slack, so the first
 * sample of a loop is always 1 and its last sample is always the last bar.
 */
export type Count = {
  /** 1-based bar: inside the loop when looping, else from bar 1 of the beat */
  bar: number
  /** loop length in bars, null when not looping */
  of: number | null
  /** 0..3 beat in the bar */
  beat: number
}

export function countAt(pos: number, grid: { t0: number; bar: number }, loop: [number, number] | null): Count | null {
  const { t0, bar } = grid
  if (!(bar > 0)) return null
  const origin = loop ? t0 + Math.round((loop[0] - t0) / bar) * bar : t0
  const into = pos - origin + 0.5 // samples past the bar line; covers the rounding of the loop point
  if (into < 0) return null // before bar 1 (producer tag, intro silence)
  const bars = into / bar
  const whole = Math.floor(bars)
  const beat = Math.min(3, Math.floor((bars - whole) * 4))
  if (!loop) return { bar: whole + 1, of: null, beat }
  const of = Math.max(1, Math.round((loop[1] - loop[0]) / bar))
  // the loop end is exclusive: a reading at or past it is the last sample(s) of the last bar
  if (whole >= of) return { bar: of, of, beat: 3 }
  return { bar: whole + 1, of, beat }
}
