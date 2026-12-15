-- Direct sales, part 2: several beats per sale, upload slots, and a custom label for "other" payments.
-- Additive only: one new table and three new nullable / defaulted columns. No existing row is changed.
-- Docs: docs/direct-sales.md

-- One row per beat on a sale, each with its own license copy. A sale made before this migration has no rows
-- here: it keeps working as one beat, read from its own sales.beat_* / license_* columns. New sales write a row
-- per beat and also copy the first beat into those sales columns (so older code and the list still read them).
CREATE TABLE IF NOT EXISTS sale_items (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  beat_title TEXT NOT NULL,
  beat_ref TEXT,
  beat_key TEXT NOT NULL,
  license_type TEXT NOT NULL,
  license_name TEXT NOT NULL,
  license_version INTEGER NOT NULL,
  license_terms TEXT NOT NULL,
  custom_terms TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sale_items_sale ON sale_items (sale_id, position);
CREATE INDEX IF NOT EXISTS sale_items_beat ON sale_items (beat_key, license_type);

-- Which beat a file belongs to (null = a single-beat sale from before) and which slot it fills (mp3, stems,
-- artwork; null = an older upload without a slot).
ALTER TABLE sale_files ADD COLUMN item_id TEXT;
ALTER TABLE sale_files ADD COLUMN slot TEXT;

-- Free-text name for an "other" payment (e.g. "Service"). Empty for every other method.
ALTER TABLE sales ADD COLUMN payment_label TEXT NOT NULL DEFAULT '';
