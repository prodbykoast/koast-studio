-- Direct sales, part 6: an optional per-beat "value price" for a trade / $0 sale. Display only: the email receipt
-- shows it crossed out next to "$0 / trade". It never changes the amount charged, the payment, downloads or the license.
-- Additive only: one nullable column. Existing beats keep NULL (no value price), exactly as before.
-- Docs: docs/direct-sales.md ("value price")

-- the beat's stated value in cents (non-negative); NULL = none given
ALTER TABLE sale_items ADD COLUMN value_cents INTEGER;
