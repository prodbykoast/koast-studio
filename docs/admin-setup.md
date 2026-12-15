# admin setup (/admin)

Hidden admin page at `https://koast.studio/admin`. Not linked anywhere on the site. One password, no accounts.

What it edits:

| section | what |
| --- | --- |
| home | background video (mp4 upload), poster still (image upload, covers the hero until the video plays), enter button label |
| beats | BeatStars store id, bulk deals line, the 4 license tiers (name, description, features) |
| music | subtitle, releases (add / remove / reorder, title, artist, youtube link, cover upload), Apple Music playlist name + link |
| sounds | kits (add / remove / reorder; name, type, price, cover upload, BeatStars link, description, contents, total line), "sounds heard on" songs (song, artist, kit, youtube link, cover upload) |
| about | bio paragraphs, photo (upload, alt text, footer credit), stats (number + label, up to 2), which sync logos show, "worked with" names (add / remove / reorder; empty = built-in list), Genius link |
| contact | where the contact form sends (never shown on the site or sent to the browser), instagram / tiktok / youtube links |
| messages | contact form submissions: reply (opens your email app), read / unread, delete (asks first; not a content section, no save/reset) |
| sales | direct sales / beat delivery: Stripe links or manual / free payments, private file delivery, receipts, licenses. Setup: `docs/direct-sales.md` |
| settings | favicon (upload), which socials show in the footer + their links |

## finding your way (layout)

- **Overview** (`/admin`, `#overview`) is where the admin opens: "needs you" (unread messages, sections with unsaved
  edits, draft sales not sent, sales waiting on payment, missing sales setup, media storage off), each line going straight
  there; the latest sales with their status and draft / awaiting / paid counts (each opens that filter); every site page
  with what it controls, its state (unsaved / customized / built-in defaults) and a link to the live page. It only reads.
- **Nav** in groups: overview · site pages (home, beats, sounds, music, about, contact) · business (messages, sales) ·
  setup (settings). Sidebar on desktop, one swipeable row on phones. The current section is marked; sections with unsaved
  edits get a dot; messages shows the unread count. Search (`/`) jumps to any field.
- **Breadcrumbs** on every screen (`overview / site pages / music`, `overview / business / sales / KST-123`), each step
  but the last a link back, plus a one-line description of the section and a link to the page it edits.
- **The url follows you**: `#music`, `#sales`, `#sales/new`, `#sales/licenses`, `#sales/<sale id>`. Back / forward and
  reload land where you were. Leaving an open sale with unsaved email / notes (nav, breadcrumbs, back, log out) asks first;
  logging out with unsaved section edits asks first.
- **One primary action per screen** (filled button): save on a section, new sale on the sales list and overview, the
  payment step on a sale. Destructive actions (reset to defaults, delete message, delete sale) sit apart and confirm.
- Admin styles are all `.admin-*` / `.sale-*` classes in `src/index.css`, and the admin's code is its own lazy chunk, so
  none of it reaches the public pages.

Every section has **save**, **undo changes** (unsaved edits) and **reset to defaults**. The section nav marks sections with unsaved
edits, and leaving the page with unsaved edits asks first. Anything never saved uses the built-in defaults in `src/content/defaults.ts`.
If Functions / D1 aren't there (e.g. `npm run dev`), the public site just runs on those defaults.

A bad save can't blank the site: every saved field is checked against the default's shape and falls back to the default when it
doesn't match; a sounds section with no named kits shows the built-in kits; a missing or broken image falls back (song cover ->
kit cover, kit cover -> plain tile). Renaming a kit moves its songs with it and changes its page link (`/sounds/<name>`).

## how it works

- `GET /api/content` (public): saved overrides from D1, `{}` if none or no DB.
- `/api/admin/*` (password only): `login`, `logout`, `session`, `content` (GET / PUT), `upload` (multipart).
- `/media/*`: streams uploads from R2 (with range support for video).
- D1 table `site_content(key, value, updated_at)`: one row per section, value is JSON.
- Login: password checked against `ADMIN_PASSWORD` (timing-safe). On success you get an HttpOnly, Secure, SameSite=Strict cookie
  holding a token signed with HMAC-SHA256 using `ADMIN_PASSWORD` as the key. Valid 7 days, checked on every admin call, nothing stored server-side.
  Changing `ADMIN_PASSWORD` logs everyone out.
- Uploads: video = mp4 only, max 95 MB (aim for under ~10 MB). Images = jpg / png / webp / avif / gif, max 10 MB. Favicon = ico / png, max 1 MB.
  File contents are checked, not just the extension.
- Contact form: sends from the site itself, `POST /api/contact` (Pages Function). Never opens the visitor's mail app; no `mailto` anywhere.
  - Validates name / email / message (also server-side), saves every message to D1 `contact_messages` (migration 0002), listed in /admin > messages.
  - Emails it through Resend when `RESEND_API_KEY` is set: from `contact@koast.studio`, to the admin "contact form sends to" address
    (empty = the built-in management address in `functions/_lib/contact.ts`), reply-to = the visitor. A failed send is shown per message in admin.
  - The destination address is server-only: `/api/content` strips it, and it is not in the JS bundle.
  - Spam: hidden honeypot field (`company`; filled = quiet 200, nothing kept) + rate limit (3 per 10 min per IP, 60 per hour site-wide; IPs stored hashed).

## one-time Cloudflare setup

Run from the repo root (`npx wrangler login` first).

1. Create the D1 database and put its id in `wrangler.toml` (`database_id`):

   ```bash
   npx wrangler d1 create koast-studio-content
   ```

2. Apply the migration to the remote database:

   ```bash
   npx wrangler d1 migrations apply koast-studio-content --remote
   ```

3. Create the R2 bucket:

   ```bash
   npx wrangler r2 bucket create koast-studio-media
   ```

4. Set the admin password as a secret (never commit it):

   ```bash
   npx wrangler pages secret put ADMIN_PASSWORD --project-name koast-studio
   ```

   Or in the dashboard: Workers & Pages > koast-studio > Settings > Variables and Secrets > add `ADMIN_PASSWORD` (type: secret) for Production.

5. Contact form:

   ```bash
   npx wrangler d1 migrations apply koast-studio-content --remote
   ```

   (applies `0002_contact_messages.sql`; safe to re-run). For email delivery, verify `koast.studio` as a sending domain in Resend
   (resend.com > Domains: it gives DNS records to add for koast.studio), create an API key with sending access, then:

   ```bash
   npx wrangler pages secret put RESEND_API_KEY --project-name koast-studio
   ```

   Without the key, messages are still saved and readable in /admin > messages; they just aren't emailed.

6. Bindings come from `wrangler.toml` (`DB` -> `koast-studio-content`, `MEDIA_BUCKET` -> `koast-studio-media`). Once `wrangler.toml`
   is in the repo, Pages uses it as the source of truth for bindings, so don't add them in the dashboard too.

7. Deploy **with Wrangler**, from the repo root, so the `functions/` folder is compiled and uploaded with the site.
   Dashboard drag-and-drop (direct upload in the browser) uploads static files only and skips `functions/`: the site works,
   but `/api/*` and `/media/*` don't exist, so the admin can't log in and uploads 404.

   ```bash
   npm run build
   ```

   ```bash
   npx wrangler pages deploy dist --project-name koast-studio --branch main
   ```

   `--branch` must be the project's **production branch** (check: Workers & Pages > koast-studio > Settings > Builds/Branches,
   or the Environment column of `npx wrangler pages deployment list --project-name koast-studio`). Leave it out and Wrangler
   uses the current git branch (e.g. `redesign`), which makes a **preview** deployment, not production.
   Auth: `npx wrangler login`, or set `CLOUDFLARE_API_TOKEN` (Account > Cloudflare Pages > Edit) and `CLOUDFLARE_ACCOUNT_ID`
   (the account that owns the koast-studio project). The build log should say `Compiled Worker successfully` / `Uploading Functions bundle`.
   Pre-check that the Functions compile without deploying: `npx wrangler pages functions build`.
   `public/_routes.json` limits Functions to `/api/*` and `/media/*`, everything else stays static.

## logging in

Go to `/admin`, type the password, hit enter. Edit, hit **save <section>**, it's live on the next page load. **log out** top right.

## local dev with Functions

```bash
echo 'ADMIN_PASSWORD=pick-something' > .dev.vars     # gitignored
npx wrangler d1 migrations apply koast-studio-content --local
npm run build
npx wrangler pages dev dist
```

Open `http://localhost:8788/admin`. Local D1 / R2 data lives in `.wrangler/` (gitignored).
Plain `npm run dev` still works, it just has no admin API, so the site shows the defaults.

Type-check the Functions: `npx tsc -p functions/tsconfig.json`.
