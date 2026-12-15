# admin audit (sales)

Walked every admin tab (home, beats, sounds, music, about, contact, messages, sales, settings) and every sales flow
(list, new sale + validation errors, multi-beat draft, $0 Other-label draft, Stripe awaiting payment, paid / delivered,
licenses) at 1280px and 390px, with seeded data, local runtime only. Script: run against `npm run build` output with a
throwaway D1/R2 and mock Stripe / Resend (nothing real is called).

## fixed (high value, low risk)

1. **Did they download it?** Delivered sales now show per file "not downloaded yet" or "N× downloaded" (cover art excluded).
2. **Misleading license in the list**: a multi-beat row showed only beat 1's license ("Night Drive + 1 more · unlimited"
   when beat 2 is a lease). Multi-beat rows now show the beats only; single-beat rows keep the license.
3. **Tap targets on phone**: the small text actions (remove, minimize, expand) were 32px tall; on touch screens they're 44px.
4. **Timeline noise**: "custom terms: Beat: custom terms edited" is now "custom terms: Beat: edited (N chars)".
5. **Short receipt email** (Cory's call): summary + button + next step + pointer to the full license; no license body.
6. (rounds A to C) amount / $0 / Other label shown the same everywhere; cover art never a file; minimize per beat.

## done in round F

1. **Edit amount / method on a draft** (was deferred #1): "edit amount / method" in the draft's get-paid block. Same
   rules as a new sale; the license fee sentence is restated on every beat; logged as `payment_edited`. Draft only: once
   a Stripe link exists (cancel + recreate) or the payment is recorded, it is locked (409).
2. **List filters** (was #2): all / drafts / awaiting payment / paid / revoked / cancelled-refunded, with counts, server
   side (`?status=`), combined with search, kept for the browser session.
3. **Default method** (was #3): kept on Stripe on purpose (the usual way to get paid); now covered by a test, and an
   autosaved form keeps whatever method was picked.
4. **Unsaved new-sale form** (was #4): autosaved on this device (localStorage, 7 days), restored with a notice, cleared
   the moment the sale is created or on discard. Files can't be kept: their names are, so the notice says what to re-add.
5. **Cover art in the list**: each row shows the first beat's cover as a small square (40px, cropped, never stretched);
   rows without art keep an empty square so the column lines up.
6. **License-only wording**: the download page and the email mark beats with no files "license only", and the
   retention line says license instead of files; the admin's share text follows.

## still deferred, ranked

1. **Customer "save" button** is near-invisible while disabled (ghost style). Fine on purpose, could read "saved".
2. **Stripe link id in the timeline** ("plink_..."): internal, harmless, could be hidden.
3. **Phone tab strip** scrolls sideways with only a clipped pill as the hint. A fade on the right edge would say "more"
   (the new sales filter row already has one).
4. **License copy on license-only sales**: the built-in templates list "Files: ... as delivered with this order"; on a
   license-only sale that line is true but empty. It is license text, so it is left for Cory to word, not auto-edited.
