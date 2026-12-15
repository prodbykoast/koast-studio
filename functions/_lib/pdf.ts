// Minimal PDF writer (no dependency): Helvetica / Helvetica-Bold (built-in PDF fonts, WinAnsi encoding), US Letter,
// word-wrapped with the real Helvetica glyph widths, as many pages as needed. Text stays real, selectable text.
// Used for the license download. Text content is plain (uncompressed), so it is easy to inspect; the one image (the
// logo at the top of page 1) is a FlateDecode grayscale image.
//
// Content items: a text block, a two-column table row ({ row: [label, value] }, the value wraps in its column and a
// row never splits across pages), or a hairline rule.

export type PdfLine =
  | { text: string; bold?: boolean; size?: number; gap?: number; color?: 'ink' | 'dim'; keep?: number }
  | { row: [string, string]; size?: number; gap?: number; labelWidth?: number; pad?: number; stack?: boolean }
  | { rule: true; gap?: number }

/** A grayscale image as zlib-compressed PNG scanlines (filter byte per row), drawn at the top of page 1. */
export type PdfImage = { width: number; height: number; data: Uint8Array; drawWidth: number }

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

export function textPdf(content: PdfLine[], opts: { title: string; footer?: string; logo?: PdfImage }): Uint8Array {
  const PW = 612
  const PH = 792
  const M = 48
  const maxW = PW - M * 2
  const bottom = M + 18

  // lay out
  type Placed = { kind: 'text'; bytes: number[]; size: number; bold: boolean; x: number; y: number; dim: boolean } | { kind: 'rule'; y: number }
  const pages: Placed[][] = [[]]
  let y = PH - M
  const newPage = () => {
    pages.push([])
    y = PH - M
  }
  // the logo, top left of page 1
  let logoH = 0
  if (opts.logo) {
    logoH = (opts.logo.height * opts.logo.drawWidth) / opts.logo.width
    y -= logoH
  }
  for (const item of content) {
    y -= item.gap ?? 0
    if ('rule' in item) {
      if (y - 4 < bottom) newPage()
      y -= 4
      pages[pages.length - 1].push({ kind: 'rule', y })
      continue
    }
    if ('row' in item) {
      const size = item.size ?? 9.5
      const lead = size * 1.4
      if (item.stack) {
        // one field per row, the label small above its value: no side-by-side columns
        const ls = Math.max(6.5, size - 2)
        const llead = ls * 1.3
        const value = item.row[1].split('\n').flatMap((para) => wrap(toWin(para), maxW, size, false))
        const pad = item.pad ?? 8
        const h = llead + value.length * lead + pad
        if (y - h < bottom) newPage() // a field never splits across pages
        let ly = y - pad / 2 - llead + 1
        pages[pages.length - 1].push({ kind: 'text', bytes: wrap(toWin(item.row[0].toUpperCase()), maxW, ls, true)[0], size: ls, bold: true, x: M, y: ly, dim: true })
        for (const v of value) {
          ly -= lead
          pages[pages.length - 1].push({ kind: 'text', bytes: v, size, bold: false, x: M, y: ly, dim: false })
        }
        y -= h
        continue
      }
      const lw = item.labelWidth ?? 110
      const label = wrap(toWin(item.row[0]), lw - 12, size, false)
      const value = item.row[1].split('\n').flatMap((para) => wrap(toWin(para), maxW - lw, size, false))
      const rows = Math.max(label.length, value.length)
      const pad = item.pad ?? 10
      const h = rows * lead + pad
      if (y - h < bottom) newPage() // a row never splits across pages
      const top = y - pad / 2
      for (let r = 0; r < rows; r++) {
        const ly = top - (r + 1) * lead + 2
        if (label[r]?.length) pages[pages.length - 1].push({ kind: 'text', bytes: label[r], size, bold: false, x: M, y: ly, dim: true })
        if (value[r]?.length) pages[pages.length - 1].push({ kind: 'text', bytes: value[r], size, bold: false, x: M + lw, y: ly, dim: false })
      }
      y -= h
      pages[pages.length - 1].push({ kind: 'rule', y })
      continue
    }
    const size = item.size ?? 10
    const lead = size * 1.38
    // a heading keeps at least `keep` more lines with it on the same page
    if (item.keep && y - lead * (1 + item.keep) < bottom) newPage()
    const paras = item.text.replace(/\r\n/g, '\n').split('\n')
    for (const para of paras) {
      // a blank line between paragraphs is half a line: the break reads, without the gaps of a typed page
      if (!para.trim()) {
        y -= lead * 0.5
        continue
      }
      for (const bytes of wrap(toWin(para), maxW, size, !!item.bold)) {
        if (y - lead < bottom) newPage()
        y -= lead
        pages[pages.length - 1].push({ kind: 'text', bytes, size, bold: !!item.bold, x: M, y, dim: item.color === 'dim' })
      }
    }
  }

  // objects: 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then per page: page + content
  const objs: string[] = []
  const pageIds: number[] = []
  const total = pages.length
  pages.forEach((placed, i) => {
    let stream = ''
    if (i === 0 && opts.logo) stream += `q ${opts.logo.drawWidth.toFixed(2)} 0 0 ${logoH.toFixed(2)} ${M} ${(PH - M - logoH).toFixed(2)} cm /Im1 Do Q\n`
    for (const p of placed) {
      if (p.kind === 'rule') {
        stream += `q 0.82 G 0.5 w ${M} ${p.y.toFixed(2)} m ${PW - M} ${p.y.toFixed(2)} l S Q\n`
        continue
      }
      const gray = p.dim ? '0.42 g' : '0 g'
      stream += `BT ${gray} /${p.bold ? 'F2' : 'F1'} ${p.size} Tf ${p.x} ${p.y.toFixed(2)} Td ${lit(p.bytes)} Tj ET\n`
    }
    if (opts.footer) {
      const f = toWin(`${opts.footer}   ·   page ${i + 1} of ${total}`)
      stream += `BT 0.42 g /F1 7.5 Tf ${M} ${M - 12} Td ${lit(f)} Tj ET\n`
    }
    const contentId = 6 + i * 2 + 1
    const pageId = 6 + i * 2
    pageIds.push(pageId)
    const xobj = i === 0 && opts.logo ? ` /XObject << /Im1 ${6 + total * 2} 0 R >>` : ''
    objs[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobj} >> /Contents ${contentId} 0 R >>`
    objs[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}endstream`
  })
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objs[2] = `<< /Type /Pages /Kids [${pageIds.map((p) => `${p} 0 R`).join(' ')}] /Count ${total} >>`
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  objs[5] = `<< /Title ${lit(toWin(opts.title))} /Producer (koast.studio) >>`
  if (opts.logo) {
    const { width: w, height: h, data } = opts.logo
    let bin = ''
    for (const b of data) bin += String.fromCharCode(b)
    objs[6 + total * 2] =
      `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode ` +
      `/DecodeParms << /Predictor 15 /Colors 1 /BitsPerComponent 8 /Columns ${w} >> /Length ${data.length} >>\nstream\n${bin}\nendstream`
  }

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
