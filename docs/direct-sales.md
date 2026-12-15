# direct sales / beat delivery (/admin > sales)

Sell a beat directly (outside BeatStars), get paid by Stripe link or record a manual / free payment, and deliver the files with a
receipt and the license by email. Separate from the rest of the site: its own admin tab, its own tables, its own private bucket.

## what it does

- **New sale**: customer name + email, then **one or more beats** (add / remove). Each beat has a title, optional BeatStars id,
  its own license (lease / unlimited / exclusive / sync / custom), optional custom terms (shown word for word), an optional
  **value price** (see below) and three drop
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
  beside each beat title (88px phone, 112px desktop). Email: a 104px cover beside the beat title, fixed size with alt text
  ("cover art: <beat>"), so it reads the same with images blocked. Both load it from a **scoped cover address**
  `/cover/<fid>/<sig>`, sig = HMAC(`DELIVERY_LINK_SECRET`, sale + file + link version): it serves that one image only, inline
  (CORP cross-origin so mail clients can show it), never counted as a download; it isn't a download token and can't name
  another file or sale; it dies on revoke, on a new link, or when the artwork is removed or replaced. **Not resized**: Pages
  Functions here have no image transform, so the stored file (max 20 MB) is served as is. Mail clients' image proxies
  (Gmail, Apple Mail privacy) may fetch and cache the cover when the email is opened, so a cached copy of the cover (only
  the cover) can outlive a revoke. A missing or broken image leaves an empty tile; no artwork means no cover.
  No file is required: a sale goes out with any mix (MP3 only, stems only...) and no confirm. A beat with **no
  files at all** (cover art alone counts as none) asks first ("no files uploaded: the customer gets the license only. send anyway?"; the API answers 409
  `code: no_files` until the request carries `no_files: true`). Confirmed, it sends: the email button reads "Download your files" and
  opens the page, which shows that beat's terms and its pdf / txt buttons, with no empty file list.
- **Confirms are in the page.** Every sales action that asks first (stripe link or send with no files, new link, revoke,
  cancel, clear custom terms) asks in an in-page dialog, never `window.confirm`. Browsers that don't show native dialogs
  (in-app browsers, "block dialogs from this site") make `confirm()` return false at once, so the button silently did
  nothing: that was the dead stripe button on KST-759 (a stripe sale with no files, the one case where the stripe button
  asks first). Covered by an e2e test that runs with native dialogs suppressed.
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
  subject always **"Your files are ready"** (no beat title, no order number). A black card (`max-width:600px`, no
  border, 16px radius) on the site's ink-3 page (`#0d0d0e`). **All text is white** (`#ffffff`, no cream, no grey): hierarchy
  comes from size and weight only. (The download page keeps the site cream.) The button keeps its dark label on white. Inter Tight.
  Top to bottom, same order in the HTML and the plain text:
  1. the Koast logo (opaque `email-logo.png`);
  2. **"ORDER CONFIRMED."** (headers are all caps), the date in lowercase ("december 6, 2026"), and one line ("thanks ann. your files are ready to download." / no files at all:
     "thanks ann. everything for your order is on your download page."). The buyer's first name is shown lowercase (display
     only; the stored name is unchanged). **No order number in the email** (not in the body, preheader or text version);
     it stays on the sale, the download page and the license files;
  3. "Your order": per beat a 104px cover (alt "cover art: <beat>", outside the Gmail blend wrappers), "Beat", the title, what it
     carries ("WAV + MP3 + Stems", from the delivered files; "no files" only on a bare beat in a mixed sale) and its price
     line: on a **$0 receipt** (free, an explicit $0, a $0 + Other label, or no amount) a beat with a **value price** shows
     it crossed out, then "$0 / trade" (~~$250.00~~ $0 / trade; plain text: `$250.00 value, $0 / trade`). On a paid
     receipt (total > $0) the value price is never shown (no crossed-out amount, no "$0 / trade"); otherwise, on a one-beat order, the order's price; on a multi-beat order nothing (the
     total is under Payment). No value price, no crossed-out amount or placeholder;
  4. one full-width primary button reading exactly **"Download your files"** (plain text: `Download your files: <link>`) to
     the same `/d/<token>` link as before, then the retention line. Bulletproof: the white fill (gradient-locked) and the
     999px radius are on the link itself; the cell and table around it are the card's black, so there is no white or grey
     cell behind the pill (the old 1px white "ring" cell showed as a grey box in Gmail). Outlook desktop gets a VML
     `v:roundrect` (`[if mso]`) to the same link; everything else gets the link (`[if !mso]`);
  5. "Payment": only the fields the sale has, labels lowercase. Priced: subtotal, paid with (method or Other label),
     **total paid** (one order amount, so subtotal = total; there is no discount or tax data). Free: "total: free". $0 +
     Other label or no amount: "paid with: <label / method>" alone (no $0). Method names and Other labels keep their own
     casing. An explicit $0 keeps "$0.00";
  6. "Need help?" "reply to this email and we'll sort it out." (the reply-to route; the address is never shown);
  7. footer: the Koast logo, the landing page's social icons, "koast · koast.studio".
  Mobile (<=480px): tighter page and card padding, heading 30px. Previews: `docs/previews/email/*-600.png` / `*-375.png` / `*.txt` (`trade-*` shows a value price).
  **The email never mentions the license**: no license / licence wording, no tier names (Lease, Unlimited, Exclusive), no
  terms or custom terms, no pdf / txt links, in the subject, the HTML (visible text and alt) or the plain text. Checked by the
  unit tests in every sale shape and by the e2e tests on every delivered email (`noLicenseMail`). The license (summary,
  custom terms, pdf / txt, full text) lives on the download page and in the pdf / txt only.
- **Value price** (per beat, optional; migration `0009_item_value_price.sql`, `sale_items.value_cents`, nullable): what a
  traded beat is worth, for the receipt only. Set on the new-sale form ("value price (optional)") or on the sale's beat
  ("add / edit value price", "clear") while the sale is a draft or awaiting payment (`PATCH {value_price: {<item id>:
  "250" | ""}}`); locked once the receipt is sent (409). Blank = none (null) and never blocks saving. Entered like the sale
  amount ("250", "249.99", "$1,250"), non-negative, max $100,000; anything else is refused on that beat's field (422).
  Display only: it never changes the amount charged, the payment rows, the order total, Stripe, downloads or the license
  copy, and it is not shown on the download page or in the license .txt / .pdf. The receipt shows it only when the sale's
  total is $0, always paired with "$0 / trade"; a paid sale can still store one (saving isn't blocked, the admin notes
  "kept, not shown: this receipt isn't $0"), and its receipt is exactly as without it. Older beats (no column, or the pre-0005 single-beat sales) simply have none.
  Each change is logged in the sale timeline.
- **Download page** (`/d/<token>`), same simplification: headline ("your files." / "your license." / "your licenses."), then
  the item(s) (cover, title · tier) with the order on the very next line, then amount + method and date, no header. Then per
  beat (a title only when the order has several): the file rows, then the terms **collapsed**: a one-line summary (name ·
  qualifier · "custom terms"), Licensor and Licensee (order, date, beat and fee are already above, not repeated), **pdf** and
  **txt** buttons, and "read the full terms" (a `<details>`, closed by default) for the full text and custom terms. Then the
  retention line and the footer (the landing socials, "koast · koast.studio"). Same "license" rule: at most twice (the license
  document inside "read the full terms" is the license itself, not page copy, so it is not counted).
- **Downloads.** Files: `/d/<token>/<fileId>` (attachments, resumable, never cached, not indexed). Licenses: `/d/<token>/pdf`
  and `/d/<token>/txt` (beat 1), `/d/<token>/pdf-<n>` / `txt-<n>` (beat n). These are short names for the existing
  `/d/<token>/license.pdf|txt` and `license-<n>.pdf|txt` (still served, so older emails keep working): same handler, same
  token checks, same file name, same bytes. The txt is generated from the same stored license copy as the pdf (one source, no
  second copy that could drift). The PDF is a small built-in writer (`functions/_lib/pdf.ts`, no dependency).
- **Footer socials.** Both footers copy the landing page exactly: `functions/_lib/socials.ts` reads `contact.socials` the way
  Home does (admin-saved content over the defaults, only entries with an address, in order), so an admin edit changes all three.
  The page draws the same SVG marks as the site (`src/components/social-marks.ts`, now the one source for
  `src/components/SocialIcons.tsx` too; Home's markup is byte-identical to before). The email uses hosted PNGs
  (`public/assets/email-{instagram,tiktok,youtube}.png`, white on opaque black so dark-mode inversion can't flip them, 48px
  drawn at 24px, alt text = the network name), generated from the same marks by `scripts/make-email-icons.mjs` (rerun if a
  mark changes); the plain text lists `instagram: <url>` etc.
- **Tap / selection highlight (fixed).** The download page is standalone HTML, not the React site, and never set
  `-webkit-tap-highlight-color`: on phones every button and "read the full terms" flashed the default blue rectangle
  (computed `rgba(51,181,229,0.4)`), and selecting text showed default blue, including across the white pills. Now: transparent
  tap highlight, `user-select:none` on the pills, bone `::selection`, a cream pressed state (`:active`, scale .97, off under
  reduced motion), and the focus ring unchanged (2px bone outline on `:focus-visible`).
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
- **License buttons.** pdf / txt pills on the download page (44px tall, visible focus ring, `aria-label` "pdf: <beat>"); never
  in the email. In license-only sends they are the page's main actions.
- **Licensor wording.** The default templates now say "Licensor: Koast." (was "Licensor: Koast (koast.studio)."). Templates
  already saved in the database are not changed; edit them in the admin if they still carry the old line.
- **Email dark mode**: built to stay black even in Gmail iOS, which inverts colors. Layers (see the comment in
  `deliveryEmail`): `dark only` color-scheme metas, bgcolor everywhere, inline `!important` colors, a black gradient behind
  every black ground (inverters leave background images alone), and a logo with its black background baked in
  (`public/assets/email-logo.png`, opaque).
- **White text in Gmail: dk / gs / gd blend wrappers** (`GMAIL_BLEND_CSS`). Every block of text is wrapped
  `<div class="dk"><div class="gs"><div class="gd">…</div></div></div>`. The surfaces are painted: `.dk` inline
  (`background-color:#000000` + a black `linear-gradient`, `color:#ffffff`, all `!important`); `.gs` and `.gd` in the
  stylesheet, Gmail only (`u + .body .gs{background:#000000;mix-blend-mode:screen}`,
  `u + .body .gd{background:#000000;mix-blend-mode:difference}`). With no recoloring both layers are black and change
  nothing. When Gmail's dark mode recolors the text and the layers' grounds, difference against the recolored ground
  undoes the text's flip and screen lays it back on the black: white on black. Other clients never match `u + .body` and
  show plain white on black. The earlier gradient-clip lock (`background-clip:text`, transparent fill) is gone entirely:
  it showed outline-only text in real Gmail. **Not verified in real Gmail**: this is the same blend structure the email
  had when cream text first showed blue in Gmail, so check it on a device. A Gmail client that strips the whole `<style>`
  block (Gmail app with a non-Google account) only has the inline white.
- **No frame**: the card has no border (`border:0`), outline or shadow in any client; the only lines left are the
  content dividers (total row, footer). The card is still black on the site's ink-3 page, so a faint tone step shows at
  its edge; that is the background, not a border.
- **Buttons** stay a white pill with dark text in Gmail: the white fill is also a `linear-gradient` image, and the
  **label is an image** (`public/assets/email-btn-download-your-files.png`, drawn by `scripts/make-email-button.mjs`
  from Inter Tight 600 15px `#060606` on opaque white, 2x file shown at 133x20). Gmail recolors live text, never an
  image, and nothing sits behind it to paint a box. Alt text is the label, set in the same type and dark ink for clients
  that block images; same link; padding 14px so the pill stays 48px. **No highlight**: no blend spans in the button, no
  hover/press styles in the email, `-webkit-tap-highlight-color:transparent` on the link. Outlook gets a VML `roundrect`
  (no stroke) with its live-text label, unchanged. Rerun the script if the label changes (`BUTTON_LABELS` holds the width).
- **Checks**: tests render the email under a simulated Gmail dark mode as the blend technique assumes it (flat colours
  recolored inline, in bgcolor and in the style block; background images and pictures left alone) and read the pixels:
  text white on black with no box, no line on the card edge, button white with a dark label and no box behind it. Previews of that
  simulation: `docs/previews/email/trade-gmail-sim-600.png` / `-375.png`. It is a simulation, not Gmail itself.
- **Older sales** (made before `0005`) have no beat rows: they show as one beat, read from the sale itself, and work as before.
  Access, revoke, refund and cancel always apply to the whole order.
- **After the sale**: resend email (same link), new link (old one dies at once), revoke access, cancel (switches the Stripe link
  off first; on a paid sale it stops downloads but moves no money), fix the customer email, notes, timeline of everything.
  Also: save draft, duplicate as a new draft for a repeat customer, and delete for good (see "admin: delete, duplicate,
  save draft" below).
- **History**: search by customer name, email, any beat title on the order, or order number (KST-, K-, KS- or the bare code).
- **Exclusive**: a second live exclusive of the same beat (same BeatStars id, or same title) is flagged on creation and on the sale.
  After an exclusive is paid, the sale reminds you to take the beat down from BeatStars (not automatic).
- **Shared Stripe account (Koast + MAKE WAVS)**: both sites use one Stripe account, so every account webhook event is
  delivered to **both** endpoints: a MAKE WAVS purchase reaches `koast.studio/api/stripe/webhook`, and a Koast purchase
  reaches the MAKE WAVS endpoint. Each side must ignore the other's events.
  - **What marks a Koast object.** Everything Koast creates carries this metadata (`functions/_lib/stripe-owner.ts`):
    - product, price, payment link: `app=koast`, `sale_id=s_<24 hex>`, `order=KST-###`
    - payment intent (via `payment_intent_data[metadata]`): `app=koast`, `sale_id`, `order`
    - checkout session: Stripe copies the payment link's metadata onto it, so `app=koast`, `sale_id`, `order`, and its
      `payment_link` is a Koast link (`plink_...` stored on the sale)
    - links made before the `app` tag carry `sale_id` + `order` only (no `app`); they are still Koast's.
    - charges, refunds and disputes carry no checkout metadata of their own; they are Koast's when their `payment_intent`
      is a Koast payment intent (it has `app=koast` / `sale_id` metadata, and Koast stores it on the sale when paid).
  - **Koast's rule** (`owner()` in `functions/api/stripe/webhook.ts`), always after the signature check, before anything else:
    - any event whose object's metadata names another app (`app` / `source` / `site` / `store` / `brand` / `platform` /
      `shop` set to anything but `koast`): ignored.
    - `checkout.session.completed` / `.async_payment_succeeded` / `.async_payment_failed`: Koast's only if its
      `payment_link` is a stored Koast link, or its `metadata.sale_id` is a Koast sale (and, when it has a payment link,
      that sale's link). Otherwise (no Koast identifiers): ignored.
    - `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`: Koast's only if `payment_intent` is the one
      stored on a Koast sale (or, for a refund, the charge's own `metadata.sale_id` is a Koast sale with no other payment
      intent). Otherwise: ignored.
    - any other event type: ignored.
    - **Ignored** = HTTP 200 `{"received":true,"ignored":true}` (Stripe stops retrying), the event id recorded in
      `stripe_events` with `outcome = "ignored: <why>"` (migration `0008_stripe_event_outcome.sql`, additive), one log
      line, and nothing else: no sale change, no email, no error, no retry.
  - **Required on the MAKE WAVS side (not done: this repo can't change it).** The MAKE WAVS webhook must, after its own
    signature check, acknowledge with **200 and do nothing** for any Koast event:
    - a checkout session or payment intent whose `metadata.app` is `koast`, or that has `metadata.sale_id` starting with
      `s_` with `metadata.order` starting with `KST-` / `K-` / `KS-` (Koast links made before the `app` tag);
    - a checkout session whose `payment_link` isn't one MAKE WAVS made;
    - a charge / refund / dispute whose `payment_intent` isn't a MAKE WAVS payment intent (or whose payment intent has
      `metadata.app = koast`).
    No order changes, no fulfilment, no emails, no 4xx/5xx (an error makes Stripe retry and eventually disable the
    endpoint). MAKE WAVS should also tag its own objects, e.g. `metadata.app = makewavs`, so Koast's foreign check
    catches them by tag, not just by "no Koast sale". Until that change ships in the MAKE WAVS codebase, MAKE WAVS may
    still act on Koast events.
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
  (a CUSTOM TERMS section) and on the download page (never in the email), always with the note that they add to the license and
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
| `functions/api/stripe/webhook.ts` | Stripe webhook (signature check, idempotency, ownership check for the shared account, conditional status changes) |
| `functions/_lib/stripe-owner.ts` | the Koast metadata tag (`app=koast`) and the foreign-app check |
| `migrations/0008_stripe_event_outcome.sql` | `stripe_events.outcome` (why an event was ignored; new nullable column only) |
| `migrations/0009_item_value_price.sql` | `sale_items.value_cents` (a beat's display-only value price; new nullable column only) |
| `functions/d/[token].ts`, `functions/d/[token]/[file].ts` | customer download page + file downloads |
| `functions/_lib/sales.ts`, `sales-render.ts`, `licenses.ts`, `email.ts` | shared logic, email + page HTML, license templates, Resend sender |
| `functions/_lib/socials.ts` | the landing page's socials for the email + download page footers |
| `src/components/social-marks.ts` | the social SVG marks, shared by `SocialIcons.tsx` and the download page |
| `scripts/make-email-icons.mjs`, `public/assets/email-*.png` | the email footer icons (opaque PNGs rendered from the marks) |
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
   `0007`, `0008` and `0009` are additive too (one new column each). Until `0009` is applied, a sale with a value price
   answers "apply migrations/0009_item_value_price.sql"; a blank value price saves as before.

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

6. **Stripe** (the account is shared with MAKE WAVS: see "Shared Stripe account" above; the MAKE WAVS webhook must ignore Koast events):
   - Settings > Business: public business name "Koast", statement descriptor (e.g. `KOAST`), support email.
   - Settings > Branding: black / cream, Koast logo (shows on the payment page).
   - Settings > Payment methods: cards on; Apple Pay / Google Pay on (Payment Links show Apple Pay on Apple devices
     with no domain setup). Delayed methods (bank debits) are fine: files unlock when they clear.
   - Developers > API keys > **Create restricted key**, name `koast-studio sales`, permissions:
     **Products: Write**, **Prices: Write**, **Payment Links: Write**. Everything else: None. -> `STRIPE_SECRET_KEY`.
   - Developers > Webhooks > **Add endpoint**: URL `https://koast.studio/api/stripe/webhook`, events:
     `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
     `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`. Its signing secret -> `STRIPE_WEBHOOK_SECRET`.
     MAKE WAVS events reach this endpoint too; Koast acks and ignores them (see "Shared Stripe account").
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
  page heading; the email marks it "no files" in its order row. A sale with no files at all keeps the same email subject
  and button, with "everything for your order is on your download page." Mixed sales mark only the beats without files.

## admin: delete, duplicate, save draft

- **Save draft.** The new-sale form's action is "save draft" (`POST /api/admin/sales`, unchanged): it creates a draft
  and nothing else. No email, no Stripe call, not paid, no link. While it runs the button says "saving draft…"; on
  success the draft opens with "draft saved as KST-x. nothing was sent and it isn't paid"; a refusal reads "draft not
  saved: …" and the form keeps everything. Before that first save the form only says "not saved yet · kept on this
  device" (the autosave is a local copy, never presented as saved). On an existing sale, editing the email or notes
  shows "unsaved changes" until "save draft" (or "save" once the sale isn't a draft) runs: then "saving…", "draft saved ·
  nothing was sent", or "not saved: … your edits are still here." The page warns before closing with unsaved edits.
  Saving is `PATCH /api/admin/sales/<id>` with only `customer_email` / `notes`: it never sends, pays or delivers.
- **Duplicate.** `POST /api/admin/sales/<id>/duplicate` `{include_files?: boolean}` ("repeat customer" on any sale).
  Makes a new, independent draft: new id, new KST number, its own timestamps. Copied: customer name and email, every
  beat (title, BeatStars id, license type, custom terms, value price), amount (or "no amount"), method and Other label.
  The license copy is filled again for the new order number and date. Not copied: status (always draft), payment
  reference, paid / closed dates, Stripe link and session, download token, email history, access revocation, private
  notes, timeline (it gets "created" plus "copied from KST-x"). The original isn't touched. Files are off by default;
  with `include_files: true` every ready file is added to the matching new beat (same slot, download count 0) pointing
  at the **same stored object** (no copy in storage). The admin then opens the new draft.
- **Delete.** `DELETE /api/admin/sales/<id>` `{confirm: "KST-x"}`, behind the admin login and its same-origin check
  like every admin write. The server refuses unless `confirm` is exactly the sale's order number (422); the admin asks
  for it in a dialog that names the sale, says it can't be undone and keeps the button disabled until it's typed.
  A pending Stripe link is switched off first (if Stripe refuses, nothing is deleted, 502). Then the files, beats,
  timeline and the sale row go.
- **Files on delete (shared-object safe).** Every path that removes a stored object (deleting a sale, removing one
  file, replacing a slot) first counts other `sale_files` rows with the same `r2_key`: if any exist the object stays and
  only this sale's row goes, so deleting the original never breaks a duplicate and vice versa; the last sale to let go
  removes it. Unfinished uploads are aborted. If an object can't be removed, the sale is **not** deleted: the rows of
  files already handled are gone, the failed ones stay, a "delete_failed" event is logged and the response (502,
  `code: "partial"`) lists them, so retrying finishes the job.
- **KST-403 is protected.** `PROTECTED_ORDERS` in `functions/_lib/sales.ts`. The server refuses to delete it (403,
  `code: "protected"`) before reading the request, whatever it says; the admin shows "KST-403 is protected: it can't be
  deleted." and no delete button. Each sale in the API carries `protected: true|false`. Duplicating KST-403 is allowed
  (it only reads it).
