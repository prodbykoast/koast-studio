-- Last good copy of the BeatStars catalog (functions/_lib/catalog.ts). One row, overwritten
-- whenever the live feed answers with beats; read only when the feed is down.
CREATE TABLE IF NOT EXISTS beats_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  beats TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
