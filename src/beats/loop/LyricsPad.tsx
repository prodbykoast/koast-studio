import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Beat } from '../feed.ts'
import PlayGlyph from '../PlayGlyph.tsx'
import { playPause, usePlayingFlag } from '../player.tsx'
import { cachedRhymes, insertWord, rhymes, targetWord } from './rhymes.ts'

const PAUSE = 600 // ms after the last keystroke before rhymes show

/* Lyrics for one beat, saved in this browser (no account). Rhymes for the word at the caret. */
const lyricsKey = (id: string) => `koast-lyrics:${id}`

function readLyrics(id: string) {
  try {
    return localStorage.getItem(lyricsKey(id)) ?? ''
  } catch {
    return ''
  }
}

const barsIn = (t: string) => t.split('\n').filter((l) => l.trim()).length

/**
 * The beat page's lyrics: a "write lyrics" pill. It opens the notepad in a sheet that leaves the
 * player usable: phones pin the deck under the header and the sheet rises beneath it (above the
 * keyboard); desktop slides a drawer over the cover column, the deck stays live on the right.
 * Not modal: the beat keeps playing, loops stay tappable. Esc or close returns to the page.
 */
export default function LyricsPad({ beat }: { beat: Beat }) {
  const [open, setOpen] = useState(false)
  const [shut, setShut] = useState(false) // playing the close animation
  const [bars, setBars] = useState(() => barsIn(readLyrics(beat.id)))
  const btn = useRef<HTMLButtonElement>(null)

  useEffect(() => setBars(barsIn(readLyrics(beat.id))), [beat.id])

  const show = () => {
    // phones: pin the player under the header first, so the sheet can sit right under it
    if (window.matchMedia('(max-width: 767.98px)').matches) {
      const deck = document.querySelector<HTMLElement>('[data-testid=deck]')
      const head = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 64
      if (deck) window.scrollTo({ top: window.scrollY + deck.getBoundingClientRect().top - head, behavior: 'instant' as ScrollBehavior })
    }
    setShut(false)
    setOpen(true)
  }
  const hide = () => {
    setShut(true)
    setBars(barsIn(readLyrics(beat.id)))
    window.setTimeout(() => {
      setOpen(false)
      setShut(false)
      btn.current?.focus({ preventScroll: true })
    }, 260)
  }

  return (
    <>
      <button ref={btn} type="button" onClick={show} className="btn-line lyrics-launch" aria-haspopup="dialog" aria-expanded={open} data-testid="lyrics-open">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
        write lyrics
        {bars > 0 && <span className="text-dim tabular-nums">· {bars} {bars === 1 ? 'bar' : 'bars'}</span>}
      </button>
      {open && createPortal(<LyricsSheet beat={beat} closing={shut} onClose={hide} />, document.body)}
    </>
  )
}

function LyricsSheet({ beat, closing, onClose }: { beat: Beat; closing: boolean; onClose: () => void }) {
  const [box, setBox] = useState<{ top: number; height: number; full: boolean; kb: boolean } | null>(null)
  const phone = typeof window !== 'undefined' && window.matchMedia('(max-width: 767.98px)').matches

  // phones (iOS first): the sheet lives in the *visual* viewport, from under the pinned deck down to
  // the keyboard's top edge. When that leaves too little room (keyboard up on a small phone) it takes
  // the whole visible area instead, with its own play/pause. The page behind is locked the iOS way
  // (body fixed at its scroll offset: overflow:hidden alone doesn't stop iOS scrolling to the caret).
  useLayoutEffect(() => {
    if (!phone) return
    const y = window.scrollY
    const body = document.body.style, html = document.documentElement.style
    const was = { position: body.position, top: body.top, left: body.left, right: body.right, width: body.width, overflow: html.overflow }
    body.position = 'fixed'
    body.top = `-${y}px`
    body.left = '0'
    body.right = '0'
    body.width = '100%'
    html.overflow = 'hidden'

    const deck = document.querySelector<HTMLElement>('[data-testid=deck]')
    const vv = window.visualViewport
    const on = () => {
      const vTop = vv ? vv.offsetTop : 0
      const vH = vv ? vv.height : window.innerHeight
      // under the deck only while the whole deck is on screen (Safari pans the view to the caret: a
      // half-visible deck reads as the sheet clipping); and only with room to write
      const r = deck?.getBoundingClientRect()
      const fits = !!r && r.top >= vTop - 1 && vTop + vH - r.bottom >= ROOM
      const top = fits && r ? r.bottom : vTop
      const next = { top: Math.round(top), height: Math.round(vTop + vH - top), full: top === vTop, kb: vH < window.innerHeight - 120 }
      setBox((b) => (b && b.top === next.top && b.height === next.height && b.kb === next.kb ? b : next))
    }
    on()
    vv?.addEventListener('resize', on)
    vv?.addEventListener('scroll', on)
    window.addEventListener('resize', on)
    return () => {
      vv?.removeEventListener('resize', on)
      vv?.removeEventListener('scroll', on)
      window.removeEventListener('resize', on)
      Object.assign(body, { position: was.position, top: was.top, left: was.left, right: was.right, width: was.width })
      html.overflow = was.overflow
      window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior })
    }
  }, [phone])

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={`lyrics for ${beat.title.split('|')[0].trim()}`}
      className="lyrics-sheet"
      data-closing={closing || undefined}
      data-full={(phone && box?.full) || undefined}
      data-kb={(phone && box?.kb) || undefined}
      style={phone && box ? { top: box.top, height: box.height, bottom: 'auto' } : undefined}
      data-testid="lyrics-sheet"
    >
      <Notepad beat={beat} onClose={onClose} transport={phone && !!box?.full} />
    </div>
  )
}

/** Header + a few lines + copy/clear: below this the sheet covers the deck instead of squeezing. */
const ROOM = 300

/** The sheet's own play/pause, for when it covers the deck (keyboard up on a small phone). */
function SheetPlay() {
  const playing = usePlayingFlag()
  return (
    <button
      type="button"
      onPointerDown={(e) => e.preventDefault()} // keep the keyboard up
      onClick={playPause}
      aria-label={playing ? 'pause' : 'play'}
      aria-pressed={playing}
      className="lyrics-play"
      data-testid="lyrics-play"
    >
      <PlayGlyph playing={playing} size={10} />
    </button>
  )
}

function Notepad({ beat, onClose, transport = false }: { beat: Beat; onClose: () => void; transport?: boolean }) {
  const [text, setText] = useState(() => readLyrics(beat.id))
  const [saved, setSaved] = useState<'saved' | 'saving' | 'failed' | null>(null)
  const [caret, setCaret] = useState(0)
  const [focused, setFocused] = useState(false)
  const [touched, setTouched] = useState(false) // no rhymes until the pad is used
  const [copied, setCopied] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const mirror = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLSpanElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  const placeCaret = useRef<number | null>(null)

  // after an inserted rhyme renders: caret right after it, before the next keystroke can land
  useLayoutEffect(() => {
    const el = ref.current
    if (el && placeCaret.current !== null) {
      el.setSelectionRange(placeCaret.current, placeCaret.current)
      placeCaret.current = null
    }
  }, [text])

  useEffect(() => {
    setText(readLyrics(beat.id))
    first.current = true
  }, [beat.id])

  // autosave, debounced; leaving the page flushes it
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setSaved('saving')
    const save = () => {
      try {
        if (text) localStorage.setItem(lyricsKey(beat.id), text)
        else localStorage.removeItem(lyricsKey(beat.id))
        setSaved('saved')
      } catch {
        setSaved('failed')
      }
    }
    const t = setTimeout(save, 350)
    window.addEventListener('pagehide', save)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pagehide', save)
    }
  }, [text, beat.id])

  useEffect(() => {
    if (!confirm) return
    const t = setTimeout(() => setConfirm(false), 3000)
    return () => clearTimeout(t)
  }, [confirm])

  const lines = text.split('\n')
  const bars = lines.filter((l) => l.trim()).length
  // typing can scroll the textarea without a scroll event reaching React first: keep the mirror level
  useLayoutEffect(() => {
    if (mirror.current && ref.current) mirror.current.scrollTop = ref.current.scrollTop
  })

  const curLine = text.slice(0, caret).split('\n').length - 1
  const caretCol = caret - (text.lastIndexOf('\n', caret - 1) + 1)
  const curBar = text.slice(0, caret).split('\n').slice(0, -1).filter((l) => l.trim()).length + 1

  const copy = async () => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      ref.current?.select()
      document.execCommand('copy')
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }
  const clear = () => {
    if (!confirm) return setConfirm(true)
    setConfirm(false)
    setText('')
    ref.current?.focus()
  }
  const track = () => setCaret(ref.current?.selectionStart ?? 0)
  // rhymes only right after the last word on a line (nothing to the right to cover); Esc hushes them
  // until the text changes
  const [hush, setHush] = useState<string | null>(null)
  const [rhymesUp, setRhymesUp] = useState(false)
  const [scrolls, setScrolls] = useState(0) // the pad scrolled: rhymes placed for the old spot go

  // open = straight to writing (the tap that opened it lets iOS raise the keyboard)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    const end = el.value.length
    el.setSelectionRange(end, end)
    setCaret(end)
  }, [])
  const lineEnd = text.indexOf('\n', caret)
  const atEnd = !text.slice(caret, lineEnd < 0 ? text.length : lineEnd).trim()

  const insert = (word: string) => {
    const el = ref.current
    if (!el) return
    const next = insertWord(el.value, el.selectionStart ?? caret, word)
    placeCaret.current = next.caret
    setText(next.text)
    setCaret(next.caret)
    if (document.activeElement !== el) el.focus()
  }

  return (
    <div className="lyrics" data-testid="lyrics-pad" onKeyDown={(e) => e.key === 'Escape' && e.target === e.currentTarget && onClose()}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={`lyrics-${beat.id}`} className="lyrics-title" data-testid="lyrics-title">
          lyrics
        </label>
        <div className="flex items-center gap-3">
          {transport && <SheetPlay />}
          <p className="t-small text-dim tabular-nums" aria-live="polite" data-testid="lyrics-saved">
            {saved === 'saving' ? 'saving…' : saved === 'failed' ? "couldn't save on this device" : text ? 'saved' : ''}
          </p>
          <button type="button" onClick={onClose} className="lyrics-close" aria-label="close lyrics" data-testid="lyrics-close">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      </div>
      {/* the pad: a mirror of the text sits under the textarea (same box, same wrapping) and draws
          a faint line under the bar you're on; the textarea itself stays a plain textarea */}
      <div ref={wrap} className="lyrics-wrap mt-3">
      <div ref={mirror} className="lyrics-mirror" aria-hidden="true" data-testid="lyrics-mirror">
        {lines.map((l, i) =>
          i === curLine ? (
            <div key={i} className={focused ? 'lyrics-cur' : undefined}>
              {l.slice(0, caretCol)}
              <span ref={marker} data-caret="" />
              {l.slice(caretCol) || (l ? '' : '\u200b')}
            </div>
          ) : (
            <div key={i}>{l || '\u200b'}</div>
          ),
        )}
      </div>
      <textarea
        id={`lyrics-${beat.id}`}
        ref={ref}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setCaret(e.target.selectionStart)
        }}
        onSelect={track}
        onKeyUp={track}
        onClick={track}
        onFocus={() => {
          setFocused(true)
          setTouched(true)
          track()
        }}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          // first Esc hushes the rhymes; with none showing, Esc closes the pad
          if (rhymesUp) setHush(text)
          else onClose()
        }}
        onScroll={(e) => {
          if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop
          setScrolls((n) => n + 1)
        }}
        // no iOS typing aids: inline next-word predictions sit exactly where the ghost rhymes go
        spellCheck={false}
        autoCorrect="off"
        autoComplete="off"
        autoCapitalize="off"
        {...{ writingsuggestions: 'false' }}
        placeholder="start writing..."
        className="lyrics-area"
        data-testid="lyrics-input"
      />
        <InlineRhymes
          word={touched && focused && atEnd && hush !== text ? targetWord(text, caret) : null}
          stamp={`${text.length}:${caret}:${scrolls}`}
          wrap={wrap}
          marker={marker}
          onPick={insert}
          onVisible={setRhymesUp}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <p className="t-small text-mute tabular-nums" data-testid="lyrics-count">
          <span className="text-bone">bar {curBar}</span> · {bars} {bars === 1 ? 'bar' : 'bars'}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={copy} disabled={!text} className="btn-line min-w-24" data-added={copied || undefined} data-testid="lyrics-copy">
            {copied ? 'copied ✓' : 'copy'}
          </button>
          <button type="button" onClick={clear} disabled={!text} className="btn-line min-w-24" data-confirm={confirm || undefined} data-testid="lyrics-clear">
            {confirm ? 'sure?' : 'clear'}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Rhymes inline, right after the word you just wrote: a quiet strip on the pad's own line, shown
 * once you pause (PAUSE ms), gone the moment you type again. It floats over the pad (absolute, inside
 * the pad's box), so nothing moves; on the line below when there's no room, above it when the
 * keyboard would cover that. Tapping a word never takes focus from the pad, so the keyboard stays.
 */
function InlineRhymes({
  word,
  stamp,
  wrap,
  marker,
  onPick,
  onVisible,
}: {
  onVisible?: (v: boolean) => void
  word: string | null
  stamp: string
  wrap: React.RefObject<HTMLDivElement | null>
  marker: React.RefObject<HTMLSpanElement | null>
  onPick: (w: string) => void
}) {
  type Shown = { word: string; rhymes: string[]; x: number; y: number; w: number; h: number }
  const [shown, setShown] = useState<Shown | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [edges, setEdges] = useState({ left: false, right: false })
  const strip = useRef<HTMLDivElement>(null)

  // every keystroke or caret move fades it out; a pause brings it back for the word at the caret
  useEffect(() => {
    setLeaving(true)
    const out = window.setTimeout(() => setShown(null), 140)
    if (!word) return () => window.clearTimeout(out)
    const ctrl = new AbortController()
    const t = window.setTimeout(async () => {
      let list = cachedRhymes(word)
      if (!list) {
        try {
          list = await rhymes(word, ctrl.signal)
        } catch {
          return
        }
      }
      const box = wrap.current, m = marker.current
      if (!list.length || !box || !m || ctrl.signal.aborted) return
      const b = box.getBoundingClientRect(), r = m.getBoundingClientRect()
      const lh = parseFloat(getComputedStyle(m.parentElement ?? m).lineHeight) || r.height || 30
      const pad = 18
      const room = b.right - pad - (r.left + 6)
      const below = room < 150
      // the caret line scrolled out of the pad's view: wait for the next pause
      if (r.top < b.top || r.top + lh > b.bottom + 2) return
      // the caret's line box: ghost words take the same box (same type, line height, so the same baseline)
      const lineTop = r.top - b.top // the marker is one line box tall, top-aligned
      let y = below ? lineTop + lh : lineTop
      const vv = window.visualViewport
      if (below && vv && b.top + y + lh > vv.offsetTop + vv.height) y = lineTop - lh
      window.clearTimeout(out)
      setLeaving(false)
      setShown({ word, rhymes: list, x: below ? pad : r.left - b.left + 7, y, w: below ? b.width - pad * 2 : room, h: lh })
    }, PAUSE)
    return () => {
      window.clearTimeout(t)
      window.clearTimeout(out)
      ctrl.abort()
    }
  }, [word, stamp, wrap, marker])

  useEffect(() => onVisible?.(!!shown && !leaving), [shown, leaving, onVisible])

  // fade the edges only where there's more to scroll to (iOS style)
  const measure = () => {
    const el = strip.current
    if (!el) return
    const left = el.scrollLeft > 1, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }))
  }
  useLayoutEffect(() => {
    if (strip.current) strip.current.scrollLeft = 0
    measure()
    const raf = requestAnimationFrame(measure) // again once fonts and layout have settled
    return () => cancelAnimationFrame(raf)
  }, [shown])

  if (!shown) return null
  return (
    <div
      ref={strip}
      className="rhyme-inline"
      onScroll={measure}
      onAnimationEnd={measure}
      style={{ left: shown.x, top: shown.y, maxWidth: shown.w, height: shown.h, lineHeight: `${shown.h}px` }}
      data-leaving={leaving || undefined}
      data-fade-left={edges.left || undefined}
      data-fade-right={edges.right || undefined}
      data-testid="rhyme-inline"
      role="group"
      aria-label={`rhymes for ${shown.word}`}
    >
      {shown.rhymes.map((r, i) => (
        <button
          key={`${shown.word}-${r}`}
          type="button"
          tabIndex={-1}
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(r)}
          className="rhyme-pick"
          style={{ animationDelay: `${Math.min(i, 6) * 25}ms` }}
        >
          {r}
        </button>
      ))}
    </div>
  )
}
