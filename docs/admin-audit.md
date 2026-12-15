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

## round G: admin + direct sales + public site (after the overhaul)

Audited auth / request protection, uploads and media, download routes and caching, the sales API and its delete /
duplicate / save-draft paths, admin UX and accessibility, bundle sizes, and how the admin touches the public site.

**Already solid (no change):** HMAC session cookie (HttpOnly, Secure, SameSite=Strict, scoped to `/api/admin`),
timing-safe password compare, login rate limit, every JSON response `no-store`, uploads sniffed by magic bytes (no SVG),
`/media/*` keys pattern-locked with `nosniff`, paid files only in the private bucket behind signed `/d/` links
(`private, no-store`, noindex), admin code in its own lazy chunk, KST-403 refused server-side.

**Fixed:**
1. **Cross-site writes without an Origin header.** The admin middleware refused a foreign `Origin` but let a request
   with none through. It now also refuses `Sec-Fetch-Site: cross-site` on every non-GET admin request (login included).
2. **Enter could undo things.** In-page confirms for revoke, cancel, new link and clearing custom terms now start focused
   on "go back" (`showModal` was focusing the first button, the destructive one). Sending / paying confirms keep focus
   on the action the admin just chose.
3. **Delete dialog**: enter submits only once the order number matches (it's a form now), with a line saying why the
   button is off until then.
4. **Silent list cap**: the sales list shows at most 200 rows; past that it now says so and points to search.
5. **Unread badge** announced its count through `aria-label` on a plain span (ignored by screen readers); now real
   screen-reader text.

**Deferred (with reasons):**
- *Logout can't revoke a copied session token* (stateless, 7-day expiry). Needs a server-side session table: a schema
  change. Changing `ADMIN_PASSWORD` still ends every session.
- *Public bundle is 531 kB (181 kB gzip).* Splitting the public routes changes how the live site loads; worth its own
  measured pass, not a side effect of an admin round.
- *Admin CSS ships in the shared stylesheet* (scoped `.admin-*` / `.sale-*`, so it can't style public pages, but it is
  downloaded there). Moving it into the admin chunk is a build change with flash-of-unstyled-admin risk.
- *Real pagination for sales* past 200: an API change; search covers older sales today.
- *Paid sales can be deleted* (typed confirmation, the customer's link stops). An archive state instead would change
  the data model and the agreed delete behaviour.
