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

## deferred, ranked

1. **Edit amount / method on a draft.** Today a wrong amount means cancel and recreate. Worth doing, but it touches the
   Stripe link (must be voided and remade) and the stored license fee: a real change, not a polish item.
2. **List filters** (draft / awaiting / paid / revoked). Search covers it for now; worth it once sales pile up.
3. **New-sale default method** is Stripe. If most sales are manual (Zelle / Venmo / Other), default to the most used one.
4. **Unsaved new-sale form is lost on reload.** A draft in sessionStorage would fix it; low risk but needs care with files.
5. **Customer "save" button** is near-invisible while disabled (ghost style). Fine on purpose, could read "saved".
6. **Stripe link id in the timeline** ("plink_..."): internal, harmless, could be hidden.
7. **Phone tab strip** scrolls sideways with only a clipped pill as the hint. A fade on the right edge would say "more".
