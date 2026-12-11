// POST /api/admin/upload (multipart/form-data): file=<File>, kind=video|image|favicon
// Stores in R2 and returns { url: "/media/<key>" }.
import { json, type Env } from '../../_lib/env'

const MB = 1024 * 1024

const RULES = {
  video: { max: 95 * MB, types: { 'video/mp4': 'mp4' } as Record<string, string> },
  image: {
    max: 10 * MB,
    types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif' } as Record<string, string>,
  },
  favicon: {
    max: 1 * MB,
    types: { 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'image/png': 'png' } as Record<string, string>,
  },
} as const
type Kind = keyof typeof RULES

// Check the real bytes, not just the browser-supplied type.
function sniff(head: Uint8Array, ext: string): boolean {
  const s = (a: number, b: number) => String.fromCharCode(...head.slice(a, b))
  switch (ext) {
    case 'mp4':
      return s(4, 8) === 'ftyp'
    case 'jpg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
    case 'png':
      return head[0] === 0x89 && s(1, 4) === 'PNG'
    case 'webp':
      return s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP'
    case 'avif':
      return s(4, 8) === 'ftyp' && /avi[fs]/.test(s(8, 12))
    case 'gif':
      return s(0, 4) === 'GIF8'
    case 'ico':
      return head[0] === 0 && head[1] === 0 && head[2] === 1 && head[3] === 0
    default:
      return false
  }
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.MEDIA_BUCKET) return json({ error: 'media storage not configured (MEDIA_BUCKET binding missing)' }, { status: 503 })

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return json({ error: 'expected multipart form data' }, { status: 400 })
  }
  const kind = form.get('kind')
  const file = form.get('file')
  if (typeof kind !== 'string' || !(kind in RULES)) return json({ error: 'bad kind' }, { status: 400 })
  if (!file || typeof file === 'string') return json({ error: 'no file' }, { status: 400 })

  const rule = RULES[kind as Kind]
  const ext = rule.types[file.type]
  if (!ext) return json({ error: `file type not allowed for ${kind}: ${file.type || 'unknown'}` }, { status: 415 })
  if (file.size === 0) return json({ error: 'empty file' }, { status: 400 })
  if (file.size > rule.max) return json({ error: `file too large (max ${rule.max / MB} MB)` }, { status: 413 })

  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  if (!sniff(head, ext)) return json({ error: 'file contents do not match its type' }, { status: 415 })

  const id = crypto.randomUUID().slice(0, 8)
  const key = `${kind}/${Date.now()}-${id}.${ext}`
  await env.MEDIA_BUCKET.put(key, file.stream(), {
    httpMetadata: { contentType: file.type === 'image/vnd.microsoft.icon' ? 'image/x-icon' : file.type },
  })
  return json({ ok: true, url: `/media/${key}`, size: file.size, type: file.type })
}
