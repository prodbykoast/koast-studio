// GET /api/admin/session: 200 if the cookie is valid (middleware already checked), else 401.
import { json, type Env } from '../../_lib/env'

export const onRequestGet: PagesFunction<Env> = async ({ env }) =>
  json({ ok: true, db: !!env.DB, media: !!env.MEDIA_BUCKET })
