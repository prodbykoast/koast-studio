import { clearCookie } from '../../_lib/auth'
import { json, type Env } from '../../_lib/env'

export const onRequestPost: PagesFunction<Env> = async () =>
  json({ ok: true }, { headers: { 'Set-Cookie': clearCookie() } })
