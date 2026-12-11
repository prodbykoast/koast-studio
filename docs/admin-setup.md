# admin setup (/admin)

Hidden admin page at `https://koast.studio/admin`. Not linked anywhere on the site. One password, no accounts.

What it edits:

| section | what |
| --- | --- |
| home | background video (mp4 upload), enter button label + target (`/beats`, any path, or a full `https://` url) |
| beats | BeatStars store id, the 4 license tiers (name, optional price, description, features) |
| music | featured releases: add / remove / reorder, title, artist, youtube url, cover upload |
| about | bio paragraphs, hero photo (upload, alt text, caption), credential tiles (image, text, wide/square, add / remove / reorder) |
| contact | form destination email, instagram / tiktok / youtube links |
| settings | favicon (upload), which socials show in the footer + their urls |

Every section has **save** and **reset to defaults**. Anything never saved uses the built-in defaults in `src/content/defaults.ts`.
If Functions / D1 aren't there (e.g. `npm run dev`), the public site just runs on those defaults.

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
- Contact form: there's still no mail server. With a contact email set, hitting send opens the visitor's mail app with the message addressed to it.
  With no email set it behaves exactly like before (thank-you message only).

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

5. Bindings come from `wrangler.toml` (`DB` -> `koast-studio-content`, `MEDIA_BUCKET` -> `koast-studio-media`). Once `wrangler.toml`
   is in the repo, Pages uses it as the source of truth for bindings, so don't add them in the dashboard too.

6. Deploy as usual (build `npm run build`, output `dist`). The `functions/` folder deploys with it automatically.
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
