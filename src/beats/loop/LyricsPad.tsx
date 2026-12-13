import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Beat } from '../feed.ts'
import { cachedRhymes, insertWord, rhymes, targetWord } from './rhymes.ts'

/* Lyrics for one beat, saved in this browser (no account). Rhymes for the word at the caret. */
const lyricsKey = (id: string) => `koast-lyrics:${id}`

function readLyrics(id: string) {
  try {
    return localStorage.getItem(lyricsKey(id)) ?? ''
  } catch {
    return ''
  }
}

export default function LyricsPad({ beat }: { beat: Beat }) {
  const [text, setText] = useState(() => readLyrics(beat.id))
  const [saved, setSaved] = useState<'saved' | 'saving' | 'failed' | null>(null)
  const [caret, setCaret] = useState(0)
  const [focused, setFocused] = useState(false)
  const [touched, setTouched] = useState(false) // no rhymes until the pad is used
  const [copied, setCopied] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const mirror = useRef<HTMLDivElement>(null)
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
    <div className="lyrics" data-testid="lyrics-pad">
      <div className="flex items-end justify-between gap-3">
        {/* same type as the beat's title */}
        <label htmlFor={`lyrics-${beat.id}`} className="beat-display" data-testid="lyrics-title">
          lyrics
        </label>
        <p className="t-small pb-[0.2em] text-dim tabular-nums" aria-live="polite" data-testid="lyrics-saved">
          {saved === 'saving' ? 'saving…' : saved === 'failed' ? "couldn't save on this device" : text ? 'saved' : ''}
        </p>
      </div>
      {/* the pad: a mirror of the text sits under the textarea (same box, same wrapping) and draws
          a faint line under the bar you're on; the textarea itself stays a plain textarea */}
      <div className="lyrics-wrap mt-4 md:mt-5">
      <div ref={mirror} className="lyrics-mirror" aria-hidden="true" data-testid="lyrics-mirror">
        {lines.map((l, i) => (
          <div key={i} className={focused && i === curLine ? 'lyrics-cur' : undefined}>
            {l || '\u200b'}
          </div>
        ))}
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
        onScroll={(e) => {
          if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop
        }}
        spellCheck
        autoCapitalize="off"
        placeholder="start writing..."
        className="lyrics-area"
        data-testid="lyrics-input"
      />
      </div>
      <RhymeBar word={touched && text ? targetWord(text, caret) : null} focused={focused} onPick={insert} />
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
 * Rhyme chips for `word`. Touch: pinned just above the on-screen keyboard (visualViewport), so they
 * sit where the thumb is. Mouse: a row under the pad. Tapping a chip never takes focus from the pad,
 * so the keyboard stays up.
 */
function RhymeBar({ word, focused, onPick }: { word: string | null; focused: boolean; onPick: (w: string) => void }) {
  const [list, setList] = useState<{ word: string; rhymes: string[] } | null>(null)
  const [lift, setLift] = useState(0)
  const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

  useEffect(() => {
    if (!word) return
    const hit = cachedRhymes(word)
    if (hit) {
      setList({ word, rhymes: hit })
      return
    }
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      rhymes(word, ctrl.signal).then(
        (r) => setList({ word, rhymes: r }),
        () => {},
      )
    }, 220)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [word])

  // keyboard height = layout viewport bottom minus visual viewport bottom
  useEffect(() => {
    const vv = window.visualViewport
    if (!touch || !vv || !word) return
    const on = () => setLift(Math.max(0, window.innerHeight - (vv.offsetTop + vv.height)))
    on()
    vv.addEventListener('resize', on)
    vv.addEventListener('scroll', on)
    return () => {
      vv.removeEventListener('resize', on)
      vv.removeEventListener('scroll', on)
    }
  }, [touch, word])

  // touch: only while typing (the keyboard is up). Mouse: stays put after blur, so nothing jumps.
  const show = !!word && (focused || !touch) && list?.word === word && list.rhymes.length > 0
  const bar = (
    <div
      className="rhyme-bar"
      data-floating={(touch && show) || undefined}
      data-show={show || undefined}
      style={touch ? { bottom: lift } : undefined}
      aria-hidden={!show}
      data-testid="rhyme-bar"
    >
      {show && (
        <>
          <span className="rhyme-word shrink-0 text-dim" data-testid="rhyme-word">
            {word}
          </span>
          <ul className="flex gap-1.5" aria-label={`rhymes for ${word}`}>
            {list!.rhymes.map((r) => (
              <li key={r}>
                <button
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onPick(r)}
                  className="chip inline-flex min-h-10 items-center whitespace-nowrap rounded-full border px-3 text-sm"
                >
                  {r}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
  // floating: on <body>, out of any transformed ancestor (reveals), so `fixed` means the screen
  return touch && show ? createPortal(bar, document.body) : bar
}
