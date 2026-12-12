-- Contact form submissions (POST /api/contact). Read/deleted in /admin > messages.
-- ip_hash: SHA-256 of the sender's IP, only for the rate limit. emailed: 1 once Resend accepted it.
CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  emailed INTEGER NOT NULL DEFAULT 0,
  email_error TEXT,
  ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS contact_messages_created ON contact_messages (created_at);
CREATE INDEX IF NOT EXISTS contact_messages_ip ON contact_messages (ip_hash, created_at);
