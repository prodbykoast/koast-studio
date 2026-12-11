-- koast.studio admin content overrides.
-- One row per section: home, beats, music, about, contact, settings.
-- value is a JSON object. A missing row means "use the built-in defaults".
CREATE TABLE IF NOT EXISTS site_content (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
);
