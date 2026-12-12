/**
 * Byte-range responses for audio. iOS Safari won't play an <audio> source that can't answer
 * `Range: bytes=…` with a 206, so previews are served whole (200) or in parts (206) from one buffer.
 */
export function rangeResponse(body: ArrayBuffer, range: string | null, headers: Record<string, string>, head = false): Response {
  const size = body.byteLength
  const base = { ...headers, 'Accept-Ranges': 'bytes' }
  const m = range?.match(/^bytes=(\d*)-(\d*)$/)
  if (!range || !m || (m[1] === '' && m[2] === '')) {
    return new Response(head ? null : body, { status: 200, headers: { ...base, 'Content-Length': String(size) } })
  }
  let start: number, end: number
  if (m[1] === '') {
    // suffix: the last N bytes
    start = Math.max(0, size - Number(m[2]))
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } })
  }
  return new Response(head ? null : body.slice(start, end + 1), {
    status: 206,
    headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
  })
}
