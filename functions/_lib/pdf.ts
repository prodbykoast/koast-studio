// Minimal text-only PDF writer (no dependency): Helvetica / Helvetica-Bold (built-in PDF fonts, WinAnsi
// encoding), US Letter, word-wrapped with the real Helvetica glyph widths, as many pages as needed.
// Used for the license download. Output is plain ASCII PDF (uncompressed), so it is easy to inspect.

export type PdfLine = { text: string; bold?: boolean; size?: number; gap?: number; color?: 'ink' | 'dim' }

// Helvetica advance widths (1/1000 em) for ASCII 32..126, from the standard Adobe AFM.
const W = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611,
  778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556,
  556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]

// Unicode -> WinAnsi (cp1252) for the characters licenses actually use.
const WIN: Record<string, number> = {
  '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99,
}

/** One WinAnsi byte per character; anything outside cp1252 becomes "?". */
function toWin(s: string): number[] {
  const out: number[] = []
  for (const ch of s.normalize('NFC')) {
    const c = ch.codePointAt(0)!
    if (c === 9) out.push(32, 32, 32, 32)
    else if (c >= 32 && c <= 126) out.push(c)
    else if (WIN[ch]) out.push(WIN[ch])
    else if (c >= 0xa0 && c <= 0xff) out.push(c)
    else out.push(63)
  }
  return out
}

const width = (bytes: number[], size: number, bold: boolean) =>
  (bytes.reduce((a, b) => a + (b >= 32 && b <= 126 ? W[b - 32] : 556), 0) * size * (bold ? 1.06 : 1)) / 1000

/** PDF string literal: printable ASCII as is (with \ ( ) escaped), everything else as octal. */
function lit(bytes: number[]): string {
  let s = '('
  for (const b of bytes) {
    if (b === 0x5c || b === 0x28 || b === 0x29) s += '\\' + String.fromCharCode(b)
    else if (b >= 32 && b <= 126) s += String.fromCharCode(b)
    else s += '\\' + b.toString(8).padStart(3, '0')
  }
  return s + ')'
}

/** Greedy word wrap. Splits on single spaces only, so runs of spaces (indents, aligned text) come out as written. */
function wrap(bytes: number[], max: number, size: number, bold: boolean): number[][] {
  if (!bytes.length) return [[]]
  const words: number[][] = [[]]
  for (const b of bytes) {
    if (b === 32) words.push([])
    else words[words.length - 1].push(b)
  }
  const lines: number[][] = []
  let line: number[] | null = null
  for (let word of words) {
    const candidate: number[] = line === null ? word : [...line, 32, ...word]
    if (width(candidate, size, bold) <= max) {
      line = candidate
      continue
    }
    if (line !== null) lines.push(line)
    // a single word longer than the line: hard-break it
    while (width(word, size, bold) > max && word.length > 1) {
      let n = word.length
      while (n > 1 && width(word.slice(0, n), size, bold) > max) n--
      lines.push(word.slice(0, n))
      word = word.slice(n)
    }
    line = word
  }
  lines.push(line ?? [])
  return lines
}

export function textPdf(content: PdfLine[], opts: { title: string; footer?: string }): Uint8Array {
  const PW = 612
  const PH = 792
  const M = 64
  const maxW = PW - M * 2
  const bottom = M + 24

  // lay out
  type Placed = { bytes: number[]; size: number; bold: boolean; y: number; dim: boolean }
  const pages: Placed[][] = [[]]
  let y = PH - M
  for (const item of content) {
    const size = item.size ?? 10
    const lead = size * 1.45
    y -= item.gap ?? 0
    const paras = item.text.replace(/\r\n/g, '\n').split('\n')
    for (const para of paras) {
      for (const bytes of wrap(toWin(para), maxW, size, !!item.bold)) {
        if (y - lead < bottom) {
          pages.push([])
          y = PH - M
        }
        y -= lead
        pages[pages.length - 1].push({ bytes, size, bold: !!item.bold, y, dim: item.color === 'dim' })
      }
    }
  }

  // objects: 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then per page: page + content
  const objs: string[] = []
  const pageIds: number[] = []
  const total = pages.length
  pages.forEach((placed, i) => {
    let stream = ''
    for (const p of placed) {
      const gray = p.dim ? '0.42 g' : '0 g'
      stream += `BT ${gray} /${p.bold ? 'F2' : 'F1'} ${p.size} Tf ${M} ${p.y.toFixed(2)} Td ${lit(p.bytes)} Tj ET\n`
    }
    if (opts.footer) {
      const f = toWin(`${opts.footer}   ·   page ${i + 1} of ${total}`)
      stream += `BT 0.42 g /F1 8 Tf ${M} ${M - 8} Td ${lit(f)} Tj ET\n`
    }
    const contentId = 6 + i * 2 + 1
    const pageId = 6 + i * 2
    pageIds.push(pageId)
    objs[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`
    objs[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}endstream`
  })
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objs[2] = `<< /Type /Pages /Kids [${pageIds.map((p) => `${p} 0 R`).join(' ')}] /Count ${total} >>`
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  objs[5] = `<< /Title ${lit(toWin(opts.title))} /Producer (koast.studio) >>`

  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'
  const offsets: number[] = []
  for (let id = 1; id < objs.length; id++) {
    offsets[id] = out.length
    out += `${id} 0 obj\n${objs[id]}\nendobj\n`
  }
  const xref = out.length
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`
  for (let id = 1; id < objs.length; id++) out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`

  // every char above is a single byte (latin1), so offsets == byte offsets
  const bytes = new Uint8Array(out.length)
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff
  return bytes
}
