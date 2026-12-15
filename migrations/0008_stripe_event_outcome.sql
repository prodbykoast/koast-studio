-- Direct sales, part 5: the Stripe account is shared with MAKE WAVS, so this endpoint also receives MAKE WAVS events.
-- Additive only: one nullable column. Existing rows keep NULL (= handled as before).
-- Docs: docs/direct-sales.md ("shared stripe account")

-- NULL: a Koast event, handled. Otherwise why it was acknowledged and ignored, e.g. "ignored: foreign app makewavs".
ALTER TABLE stripe_events ADD COLUMN outcome TEXT;
