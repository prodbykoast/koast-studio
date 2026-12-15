-- Direct sales, part 4: a sale can leave its amount blank (e.g. a trade, or a gift you don't want to price).
-- Additive only: one new column with a default. No existing row is changed (every existing sale keeps 0 = the
-- amount it was given counts, exactly as before).
-- Docs: docs/direct-sales.md ("amount and label")

-- 1 when the admin left the amount blank: amount_cents is then 0 but is never shown as "$0" or "free".
ALTER TABLE sales ADD COLUMN amount_omitted INTEGER NOT NULL DEFAULT 0;
