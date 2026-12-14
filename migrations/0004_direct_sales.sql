-- Direct sales / beat delivery (admin > sales). Additive only: new tables, no change to existing ones.
-- Docs: docs/direct-sales.md

-- One row per sale. Status: draft -> awaiting_payment (stripe link) -> paid, or draft -> paid (manual / free).
-- paid can become cancelled (admin), refunded or disputed (stripe). Files are served only while status = 'paid'
-- and access_revoked_at is null. license_terms is a copy of the template at creation: later template edits never
-- change a past sale. token_hash = SHA-256 of the current download token (the token itself is never stored).
CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  beat_title TEXT NOT NULL,
  beat_ref TEXT,
  beat_key TEXT NOT NULL,
  license_type TEXT NOT NULL,
  license_name TEXT NOT NULL,
  license_version INTEGER NOT NULL,
  license_terms TEXT NOT NULL,
  custom_terms TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'usd',
  payment_method TEXT NOT NULL,
  payment_ref TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  paid_at TEXT,
  closed_at TEXT,
  stripe_price_id TEXT,
  stripe_link_id TEXT,
  stripe_link_url TEXT,
  stripe_session_id TEXT,
  stripe_payment_intent TEXT,
  token_version INTEGER NOT NULL DEFAULT 0,
  token_hash TEXT,
  access_revoked_at TEXT,
  email_count INTEGER NOT NULL DEFAULT 0,
  email_attempts INTEGER NOT NULL DEFAULT 0,
  email_sent_at TEXT,
  email_error TEXT
);
CREATE INDEX IF NOT EXISTS sales_created ON sales (created_at);
CREATE INDEX IF NOT EXISTS sales_email ON sales (customer_email);
CREATE INDEX IF NOT EXISTS sales_name ON sales (customer_name);
CREATE INDEX IF NOT EXISTS sales_beat ON sales (beat_key, license_type, status);
CREATE UNIQUE INDEX IF NOT EXISTS sales_token ON sales (token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS sales_stripe_link ON sales (stripe_link_id);
CREATE INDEX IF NOT EXISTS sales_stripe_pi ON sales (stripe_payment_intent);

-- Files for a sale, stored in the private DELIVERIES_BUCKET (never the public media bucket).
-- status: uploading (multipart in progress) -> ready. checked = 1 once the first bytes matched the file type.
CREATE TABLE IF NOT EXISTS sale_files (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  filename TEXT NOT NULL,
  ext TEXT NOT NULL,
  size INTEGER NOT NULL,
  content_type TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  upload_id TEXT,
  part_size INTEGER NOT NULL,
  checked INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  downloads INTEGER NOT NULL DEFAULT 0,
  last_download_at TEXT
);
CREATE INDEX IF NOT EXISTS sale_files_sale ON sale_files (sale_id, created_at);

-- Timeline per sale: created, link created, paid, emailed, resent, new link, revoked, cancelled, refunded, ...
CREATE TABLE IF NOT EXISTS sale_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id TEXT NOT NULL,
  at TEXT NOT NULL,
  type TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sale_events_sale ON sale_events (sale_id, id);

-- Stripe webhook events already handled (idempotency: a repeated delivery is acknowledged and ignored).
CREATE TABLE IF NOT EXISTS stripe_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  received_at TEXT NOT NULL
);

-- Admin-edited license templates. A missing row means "use the built-in default" (functions/_lib/licenses.ts).
CREATE TABLE IF NOT EXISTS license_templates (
  type TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

-- Failed admin logins, for the login rate limit. ip_hash only, never the IP.
CREATE TABLE IF NOT EXISTS admin_login_failures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_login_failures_ip ON admin_login_failures (ip_hash, at);
