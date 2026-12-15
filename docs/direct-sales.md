# direct sales / beat delivery (/admin > sales)

Sell a beat directly (outside BeatStars), get paid by Stripe link or record a manual / free payment, and deliver the files with a
receipt and the license by email. Separate from the rest of the site: its own admin tab, its own tables, its own private bucket.

## what it does

- **New sale**: customer name + email, then **one or more beats** (add / remove). Each beat has a title, optional BeatStars id,
  its own license (lease / unlimited / exclusive / sync / custom), optional custom terms (shown word for word) and three drop
  slots: **MP3**, **STEMS** (zip), **Cover art** (jpg / png, display only). **Every slot is optional.** Drag a file onto a slot or tap it to browse. Then the order
  total, payment method (Stripe, Apple Pay, Zelle, Venmo, Other, Free; **Other needs a short label**, e.g. "Service", max 40
  characters, shown wherever the method is) and private notes. Each beat's license text is filled in and **copied into the
  sale** at this moment. Editing a template later never changes a past sale. On a multi-beat order `{{amount}}` reads
  "$X order total".
- **Order numbers** are `KST-` + 3 random digits (`KST-100` to `KST-999`, 900 numbers), stored in `sales.order_no` (migration
  `0006`) under a unique index. A new sale reads every stored number, picks a free one at random, and inserts; if another sale
  took it in between, the unique index rejects the insert and it picks again (up to 5 tries). When all 900 are used, creating a
  sale says so (503) instead of looping: the format then needs a 4th digit. Older sales keep the number they were issued,
  derived from their id: `K-XXXXXXXX`, or `KS-XXXXXXXX` for the very first ones (it's in their stored license). Those can't
  collide with `KST-`. Search finds `KST-123` (also `kst 123`), `K-` / `KS-` forms, or the bare 8-character code. No data is migrated.
- **Files**: mp3, wav, zip (stems), jpg, png. Up to 2 GB each, uploaded in 32 MB parts straight into the private `DELIVERIES_BUCKET`.
  Extension allow-list + the file's first bytes must match its type (a renamed file is rejected and nothing is kept). A slot only
  takes its type (MP3 slot: .mp3, STEMS: .zip, Cover art: .jpg / .png); dropping a new file on a filled slot replaces the old one.
  **Cover art is display only.** The artwork slot ("cover art", JPG / PNG) is the beat's cover: shown, never delivered.
  It is not in the download page's file list, not counted as a file, and `/d/<token>/<fid>` refuses it (404). Admin: a 48px
  thumbnail (instantly from the local file, then `GET /api/admin/sales/<id>/files/<fid>/preview`: admin cookie only, inline,
  `private, no-store`, `nosniff`, CSP `sandbox`), with replace / remove; no view or download link. Download page: the cover
  beside each beat title (88px phone, 112px desktop). Email: a 72px cover beside the beat title, fixed size with alt text
  ("cover art: <beat>"), so it reads the same with images blocked. Both load it from a **scoped cover address**
  `/cover/<fid>/<sig>`, sig = HMAC(`DELIVERY_LINK_SECRET`, sale + file + link version): it serves that one image only, inline
  (CORP cross-origin so mail clients can show it), never counted as a download; it isn't a download token and can't name
  another file or sale; it dies on revoke, on a new link, or when the artwork is removed or replaced. **Not resized**: Pages
  Functions here have no image transform, so the stored file (max 20 MB) is served as is. Mail clients' image proxies
  (Gmail, Apple Mail privacy) may fetch and cache the cover when the email is opened, so a cached copy of the cover (only
  the cover) can outlive a revoke. A missing or broken image leaves an empty tile; no artwork means no cover.
  No file is required: a sale goes out with any mix (MP3 only, stems only...) and no confirm. A beat with **no
  files at all** (cover art alone counts as none) asks first ("no files uploaded: the customer gets the license only. send anyway?"; the API answers 409
  `code: no_files` until the request carries `no_files: true`). Confirmed, it sends: the email button reads "download your
  license" and opens the page, which shows that beat's license and its .txt / .pdf downloads, with no empty file list.
- **Get paid**
  - Manual / free: "mark paid · send files" (optional payment reference, e.g. the Zelle confirmation). Releases at once.
  - Stripe: "create stripe payment link" makes a one-use Stripe Payment Link (limit 1 completed payment). Copy, share sheet,
    or "text it (imessage)" (prefilled `sms:` message). Files unlock only when Stripe's signed webhook says the checkout is paid
    and the amount + currency match the sale. Visiting the success page unlocks nothing.
  - The Stripe product the customer sees is named for the beat(s) and license(s) only ("Gold Coast · Exclusive license"),
    **no order number**. The order stays linked internally: `metadata[sale_id]` and `metadata[order]` on the product, price,
    payment link and payment intent (the webhook reads `sale_id`). Product image: the beat's cover **only if it is already
    public** on the site (the beat catalog's BeatStars artwork, matched by BeatStars id, else by a title only one catalog beat
    has). Uploaded artwork is private (its `/cover/...` address works only for a paid sale) and is never sent to Stripe; with no
    catalog match the product has no image.
- **Delivery**: one email per order (from `koast <deliveries@koast.studio>`, reply-to the contact-form address, i.e. management):
  subject `"BEAT" · your files are ready` (or `"BEAT" + 2 more · your files are ready`; the order number is in the body only),
  black, receipt-style (order, each beat + tier, amount + method, date), one button reading "download" (the site's white pill: same values as `.btn-solid`; the plain-text part keeps "download your files: <link>"), a one-line next step, then per beat
  a short block: cover, title + license, custom terms (word for word up to 600 characters; longer ones are cut and point to the
  full license) and a pointer to the **full license (.txt / .pdf)**. **The full license text is not in the email** and is not
  attached (attachments hurt deliverability and a copy in the inbox can't be corrected); it lives on the download page and in
  the .txt / .pdf. License-only sends say "your license is ready" / "download your license". The button opens `/d/<token>`: files grouped by beat, then each beat's
  license **collapsed**: a one-line summary (name, its qualifier, "includes custom terms"), the details stacked one per row,
  the .pdf / .txt download buttons, and "read the full license" (a `<details>`, closed by default) for the full text and custom
  terms. Files download from `/d/<token>/<fileId>` (attachments, resumable, never cached, not
  indexed). Licenses download from `/d/<token>/license.txt|pdf` (beat 1) and `/d/<token>/license-<n>.txt|pdf` (beat n): built on
  request from the stored copy, behind the same token checks. The PDF is a small built-in writer (`functions/_lib/pdf.ts`, no
  dependency).
- **License documents.** One page per license (every default type, single and multi-beat, with custom terms: checked by tests).
  The heading is the license's own title line ("UNLIMITED LICENSE (NON-EXCLUSIVE, WITH STEMS)"), then the beat, then the
  details, **one field per row, stacked** (label above value, no side-by-side columns), in this order: Order, Date, Licensor
  (always exactly "Koast"), Licensee (name and email), Beat (multi-beat: one "Beat i of N" row per beat, "(this license)" on the
  current one), Fee, then License (name; its template version is stored but never shown). The copy's own "Order … / Licensor …
  / Beat …" opening is not printed twice: it is dropped only when every fact in it matches the details exactly (otherwise kept);
  every other word of the license is printed as stored.
  Fee follows the amount rules: a positive amount as currency, an Other label (e.g. "Forearm Tattoo") as the fee, Free for free
  sales; a blank amount with no label has no Fee row (never an invented "$0" or "free"). Then the license copy, then custom terms
  in their own headed section. The PDF draws the real koast logo on page 1 (black on white, generated into
  `functions/_lib/license-logo.ts` by `scripts/make-license-logo.py`; rerun it if the logo changes), keeps text selectable, wraps
  long values and never splits a table row or orphans a heading across pages. The .txt starts with a "koast" wordmark line, gives
  the same details one per line ("Order: KST-480"), wraps at 72 columns and has no HTML entities.
- **License buttons.** On the download page each beat's license has two real pill buttons, "download license (.pdf)" and
  "download license (.txt)" (44px tall, visible focus ring); in license-only sends they are the page's main actions. The email
  shows the same two links as small pills under "full license (also on your download page)".
- **Licensor wording.** The default templates now say "Licensor: Koast." (was "Licensor: Koast (koast.studio)."). Templates
  already saved in the database are not changed; edit them in the admin if they still carry the old line.
- **Email dark mode**: built to stay black even in Gmail iOS, which inverts colors. Layers (see the comment in
  `deliveryEmail`): `dark only` color-scheme metas, bgcolor everywhere, inline `!important` colors, a black gradient behind
  every black ground (inverters leave background images alone), Gmail-only blend layers that undo text inversion, and a logo
  with its black background baked in (`public/assets/email-logo.png`, opaque). If a client inverts anyway, it still reads.
  The buttons stay a white pill with dark text there too: the white fill is also a `linear-gradient` image (Gmail rewrites
  colours, not images), and the label is wrapped in `.bm > .bdf > .bt` spans that only Gmail styles (`u + .body`): light text,
  blended dark by a black `difference` layer, laid on the white by a white `multiply` layer. Checked by a test that renders the
  email under a simulated Gmail inversion (inline colours and bgcolor inverted, images and the style block left alone) and reads
  the pixels; it is a simulation, not Gmail itself.
- **Older sales** (made before `0005`) have no beat rows: they show as one beat, read from the sale itself, and work as before.
  Access, revoke, refund and cancel always apply to the whole order.
- **After the sale**: resend email (same link), new link (old one dies at once), revoke access, cancel (switches the Stripe link
  off first; on a paid sale it stops downloads but moves no money), fix the customer email, notes, timeline of everything.
- **History**: search by customer name, email, any beat title on the order, or order number (KST-, K-, KS- or the bare code).
- **Exclusive**: a second live exclusive of the same beat (same BeatStars id, or same title) is flagged on creation and on the sale.
  After an exclusive is paid, the sale reminds you to take the beat down from BeatStars (not automatic).
- **Stripe after the fact**: full refund -> `refunded`, chargeback opened -> `disputed` (downloads stop either way); chargeback won
  -> `paid` again. Partial refunds are logged and keep access.
- **Admin login** is now rate limited: 5 wrong passwords per IP per 15 minutes (table `admin_login_failures`).
- **Amount and label** (migration `0007_optional_amount.sql`, additive: one column `amount_omitted` default 0). The amount is
  optional. Blank = no amount stated; "0" = an explicit $0. Neither one turns into "free": only the free method says free.
  Negative or non-numeric amounts are refused. An Other label (e.g. "Forearm Tattoo", trimmed, max 40, required with Other,
  escaped) stands in for the amount. One rule everywhere (admin, email, download page, license .txt / .pdf; `paidText` /
  `feeText` in `functions/_lib/sales.ts`):
  | method / amount | shown | license "Fee:" |
  |---|---|---|
  | free | Free | free |
  | Other label, amount > 0 | $75.00 · Forearm Tattoo | $75.00 (Forearm Tattoo) |
  | Other label, $0 or blank | Forearm Tattoo | Forearm Tattoo |
  | other method, amount > 0 | $50.00 · Zelle | $50.00 |
  | other method, explicit $0 | $0.00 · Zelle | $0.00 |
  | other method, blank | (no amount line) | (the Fee sentence is left out) |
  Stripe needs at least $0.50: a blank or $0 Stripe sale is refused when made, and a stripe-link request for one is refused
  (409 `code: no_amount`) without calling Stripe. If a sale is recorded with a different method / label than it was made
  with, the "Fee: ..." sentence in its license copy is restated to match (only where the copy has that exact sentence).
- **Custom terms per beat** can be added, edited or cleared on an open sale (draft / awaiting payment) from the beat card
  ("add/edit custom terms"). Empty means the standard license, with no custom section anywhere. Saved text is trimmed, control
  characters stripped, capped at 20,000 characters and escaped everywhere it shows. They appear in the license .txt / .pdf
  (a CUSTOM TERMS section), on the download page and in the email, always with the note that they add to the license and
  win where they differ. Locked once the license is delivered. A sync / custom license can't have its terms emptied.
  Each change is logged in the sale timeline.
- **Minimize / expand**: each beat card (new-sale form and sale view) has a minimize button (aria-expanded / aria-controls,
  keyboard reachable). Minimized shows a one-line summary (title · license · files · custom terms). The content stays mounted,
  so typed input is kept. In the sale view the state is remembered for the browser session (sessionStorage).

## how links stay safe

- Token = HMAC-SHA256(`DELIVERY_LINK_SECRET`, sale id + link version): 32 bytes, base64url. Only its SHA-256 is stored.
  Because it's derived, "resend" can rebuild the same link; "new link" bumps the version, which overwrites the stored hash.
- Every page and file request re-checks: sale is `paid`, access not revoked, token hash matches, file belongs to the sale.
  Anything else is the same 404 "link isn't active" page (an unpaid link reveals nothing).
- Paid files live only in `DELIVERIES_BUCKET` under `sales/<saleId>/...`. The public `/media/*` route serves only `MEDIA_BUCKET`
  keys under `video/`, `image/`, `favicon/`, so there's no path from `/media/*` to a sale file.
- Links don't expire. 1-year retention is what the customer is told; nothing is deleted automatically (see "risks").

## files

| file | what |
| --- | --- |
| `migrations/0004_direct_sales.sql` | `sales`, `sale_files`, `sale_events`, `stripe_events`, `license_templates`, `admin_login_failures` (new tables only) |
| `migrations/0006_order_numbers.sql` | `sales.order_no` (KST-###) + a unique index (new column only; old rows stay NULL) |
| `migrations/0005_sale_items.sql` | `sale_items` (one row per beat), `sale_files.item_id` + `slot`, `sales.payment_label` (new table + new columns only) |
| `functions/_lib/pdf.ts` | dependency-free PDF writer for the license download |
| `functions/api/admin/sales/[[path]].ts` | admin API (behind the existing admin login: `functions/api/admin/_middleware.ts`) |
| `functions/api/stripe/webhook.ts` | Stripe webhook (signature check, idempotency, conditional status changes) |
| `functions/d/[token].ts`, `functions/d/[token]/[file].ts` | customer download page + file downloads |
| `functions/_lib/sales.ts`, `sales-render.ts`, `licenses.ts`, `email.ts` | shared logic, email + page HTML, license templates, Resend sender |
| `src/admin/Sales.tsx` | the sales tab |
| `tests/sales.e2e.test.mjs` | end-to-end tests (local runtime, mocked Stripe / Resend) |

## tests

```bash
npm run test:sales
```

Builds, then runs the Functions in the local Cloudflare runtime (`wrangler pages dev`, local D1 + R2 in a temp folder). Stripe and
Resend are mocked: `STRIPE_API_BASE` / `RESEND_API_BASE` point at a local server (the code ignores these unless they're a localhost
URL, so they can't redirect production traffic). Webhooks are signed in the test exactly as Stripe signs them.

## go-live checklist (in this order)

Nothing below has been done. All of it is Cloudflare / Stripe / Resend dashboard or CLI work, from the repo root, logged in as
the account that owns the `koast-studio` Pages project.

1. **Ship the redesign first.** This feature is built on the `redesign` branch (the current admin). Production (`main`) doesn't have it.

2. **Create the private bucket** (before deploying, or the deploy can fail on the missing binding):

   ```bash
   npx wrangler r2 bucket create koast-studio-deliveries
   ```

   Leave public access **off** (no r2.dev URL, no custom domain). The binding is already in `wrangler.toml`:
   `DELIVERIES_BUCKET` -> `koast-studio-deliveries`.

3. **Back up, then apply the migration to production D1** (additive: creates new tables only):

   ```bash
   npx wrangler d1 export koast-studio-content --remote --output koast-studio-content-backup.sql
   ```

   ```bash
   npx wrangler d1 migrations apply koast-studio-content --remote
   ```

   It should list `0004_direct_sales.sql`, `0005_sale_items.sql` and `0006_order_numbers.sql` as new. If it also lists 0001-0003 (they were applied by hand
   before), that's safe: every statement there is `CREATE ... IF NOT EXISTS`. `0005` adds columns (`ALTER TABLE ... ADD COLUMN`),
   which wrangler runs once and records; don't run its SQL by hand on top. Keep the backup file out of git. Until `0005` is
   applied, the sales tab says so instead of creating sales. Same for `0006` (`sales.order_no` + its unique index): until it is
   applied, creating a sale answers "apply migrations/0006_order_numbers.sql"; existing sales still list and deliver.

4. **Secrets** (Pages project `koast-studio`, Production). Each one:

   ```bash
   npx wrangler pages secret put DELIVERY_LINK_SECRET --project-name koast-studio
   ```

   or dashboard: Workers & Pages > koast-studio > Settings > Variables and Secrets > Production > add (type: Secret).

   | name | value | needed for |
   | --- | --- | --- |
   | `DELIVERY_LINK_SECRET` | random, 32+ chars, e.g. `openssl rand -base64 48`. Store it in a password manager. Changing it later replaces every link on the next resend (old links still work until then). | any sale |
   | `RESEND_API_KEY` | Resend API key with sending access (already exists if the contact form emails today: check admin > messages for "email delivery is off") | delivery email |
   | `STRIPE_SECRET_KEY` | Stripe **restricted** key (step 6) | Stripe links |
   | `STRIPE_WEBHOOK_SECRET` | the endpoint's signing secret, `whsec_...` (step 6) | confirming Stripe payments |

   Don't set `STRIPE_API_BASE` / `RESEND_API_BASE` anywhere (tests only). Without a secret, the sales tab says what's missing
   and that part is switched off; the rest of the site is unaffected.

5. **Resend sending domain**: resend.com > Domains: `koast.studio` must show **Verified** (it is if contact@ emails arrive today).
   Any address on a verified domain can send, so `deliveries@koast.studio` needs nothing new. If it is **not** verified, Resend's
   DNS records must be added to koast.studio first: that's a DNS change and needs Cory's OK.

6. **Stripe** (a Koast-only account, separate from MAKE WAVS):
   - Settings > Business: public business name "Koast", statement descriptor (e.g. `KOAST`), support email.
   - Settings > Branding: black / cream, Koast logo (shows on the payment page).
   - Settings > Payment methods: cards on; Apple Pay / Google Pay on (Payment Links show Apple Pay on Apple devices
     with no domain setup). Delayed methods (bank debits) are fine: files unlock when they clear.
   - Developers > API keys > **Create restricted key**, name `koast-studio sales`, permissions:
     **Products: Write**, **Prices: Write**, **Payment Links: Write**. Everything else: None. -> `STRIPE_SECRET_KEY`.
   - Developers > Webhooks > **Add endpoint**: URL `https://koast.studio/api/stripe/webhook`, events:
     `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
     `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`. Its signing secret -> `STRIPE_WEBHOOK_SECRET`.
   - Do steps 4 + 6 in **test mode** first (test keys, test endpoint), run the smoke test, then repeat with live keys.

7. **Deploy** (production branch, per `docs/admin-setup.md`), then smoke test:
   - admin > sales shows no "not set up yet" box.
   - A $0 free sale to your own email with a small mp3: email arrives, link opens, file downloads.
   - In Stripe test mode: a $1 sale, pay with `4242 4242 4242 4242`, email arrives once; refund it in Stripe, the link dies.
   - Open `/media/sales/...` for a file: 404.

## risks / decisions left

- **License text is Koast's own draft** written from the site's tier facts, not lawyer-reviewed. Have a music lawyer read the five
  templates (admin > sales > licenses) before relying on them. The sync and custom templates rely on the custom terms you write.
- **1-year retention isn't enforced.** Nothing deletes files. If you want it automatic, add an R2 lifecycle rule on
  `koast-studio-deliveries` (prefix `sales/`, delete after 365 days), knowing old links then show files as missing.
- **Preview deployments share the production D1 and buckets** (same `wrangler.toml` bindings). Don't test sales on a preview URL
  with real customers' emails; a preview's links would point at the preview domain.
- **Exclusive takedown on BeatStars is manual.** The site's beat list comes from BeatStars.
- **Cancelling a paid sale moves no money.** Refund Stripe payments in Stripe (the webhook then marks it refunded) and manual ones yourself.
- **One admin password** still guards everything (now rate limited). Use a long one.

## admin: filters, draft edits, autosave (round F)

- **Filters.** `GET /api/admin/sales?status=all|draft|awaiting|paid|revoked|closed` (with or without `q`). "paid" is a
  paid sale whose downloads are on, "revoked" a paid one switched off, "closed" cancelled / refunded / disputed. The
  response carries `counts` per filter (within the search) and each row's `filter` and `cover_url` (the first beat's
  cover art through the admin-only preview route, or null). The admin shows them as a row of pills, kept for the session.
- **Editing a draft's amount / method.** `PATCH /api/admin/sales/<id>` with `amount`, `payment_method`,
  `payment_label` (any of them; the rest keep the sale's own). Validation is the new-sale rule (`readMoney`): blank =
  no amount, "0" = $0, Stripe at least $0.50, free is 0, Other needs a label. Each beat's license copy gets its
  `Fee: X.` sentence restated (`restateFee`: swapped, put back after the `Beat: "..."` line when an amount appears,
  dropped when it goes). Draft only: 409 once a Stripe link exists or the payment is recorded.
- **Autosave.** The new-sale form is kept in `localStorage` under `koast-sales-new:v1` (debounced, and flushed when
  the form closes or the page is hidden). Restored with a notice; files are never stored (only their names, to say what
  to add again). Removed on create, on discard, when blank, when older than 7 days or in an unknown shape. It holds a
  customer's name and email on the admin's own device until then.
- **Default method.** A new sale starts on "stripe link".
- **License-only wording.** A beat with no files (cover art doesn't count) is marked "license only" on the download
  page heading and in the email (summary row and license block); a sale with no files at all says "your license(s) stay
  available" instead of "your files". Mixed sales mark only the beats without files.
