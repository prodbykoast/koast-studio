# koast.studio admin: assessment, setup, runbook

Goal: Cory runs the whole site himself from `koast.studio/admin`, no developer and no Claude needed.

## 1. Where it stands today

The admin page and its backend code exist in this repo (`src/admin/`, `functions/`), but nothing on Cloudflare is set up yet:
no D1 database, no R2 bucket, no `ADMIN_PASSWORD`, and `wrangler.toml` still has `database_id = "REPLACE_WITH_D1_DATABASE_ID"`.
Until those exist, `/admin` can't log in and the public site runs on the built-in defaults (that is safe: nothing breaks).

### What the admin can control once it's live

| area | in admin today | not in admin (hardcoded) |
| --- | --- | --- |
| home | background video (upload), enter button label | poster still for an uploaded video (uploaded videos show no still while loading) |
| beats | store link id, the 4 license names / descriptions / terms | bulk deals line; the license "price" field is editable but no longer shown anywhere |
| beats list | nothing needed: it's live from BeatStars | |
| music | releases (title, artist, YouTube link, cover upload, add/remove/reorder) | subtitle "koast's selected", Apple Music playlist link + name |
| about | bio, photo (upload, alt, caption) | stats (120M+, Gold), sync logos, extra credits, Genius link. The "tiles" editor still exists but the page no longer shows tiles |
| contact | form destination email, instagram / tiktok / youtube links | page intro copy |
| sounds | nothing | everything: kits, covers, prices, descriptions, contents, BeatStars links, heard-on songs, song covers, videos |
| footer | which socials show + their links, favicon | |

So today's admin covers roughly half of what Cory would change. The biggest gap is /sounds.

## 2. What to add (recommended, in this order)

1. **Sounds**: a kits editor (add / remove / reorder; name, type, price, cover upload, description paragraphs, contents lines,
   BeatStars link) and a "sounds heard on" editor (song, artist, which kit, YouTube link, cover upload).
   The song cover upload also solves the missing song artwork: Cory uploads the real cover himself.
2. **Music**: subtitle and the Apple Music playlist link (paste a music.apple.com URL).
3. **About**: stats (number + label), extra credit names, Genius link, which sync logos show. Remove the dead tiles editor.
4. **Beats**: the bulk deals line. Remove the dead license price field.
5. **Home**: optional poster image for an uploaded video (so Low Power Mode shows a still of the new video).

Each new section uses the same pattern the admin already has (save / reset to defaults per section, uploads to R2, defaults
in code as the fallback), so a bad save can never blank the site.

## 3. One-time Cloudflare setup (exact steps)

**Permissions.** The current API token (Pages Edit, DNS Edit, Zone Read) can't create D1 or R2. Either do steps 1-3 in the
Cloudflare dashboard (easiest), or make a token that also has **Account > D1 > Edit** and **Account > Workers R2 Storage > Edit**.
Step 4 works with Pages Edit. Do not touch DNS for any of this.

1. **D1 database.** Dashboard: Storage & Databases > D1 > Create > name `koast-studio-content`. Copy its Database ID.
   CLI equivalent: `npx wrangler d1 create koast-studio-content`
2. **Table.** Dashboard: open the database > Console, paste and run the contents of `migrations/0001_site_content.sql`.
   CLI equivalent: `npx wrangler d1 migrations apply koast-studio-content --remote`
3. **R2 bucket.** Dashboard: R2 Object Storage > Create bucket > name `koast-studio-media` (R2 may ask to be enabled once; the free tier is enough).
   CLI equivalent: `npx wrangler r2 bucket create koast-studio-media`
4. **Password.** Dashboard: Workers & Pages > koast-studio > Settings > Variables and Secrets > Add > type **Secret**,
   name `ADMIN_PASSWORD`, value = a long password Cory keeps in his password manager. Production environment.
   CLI equivalent: `npx wrangler pages secret put ADMIN_PASSWORD --project-name koast-studio`
5. **Wire it up.** In `wrangler.toml`, replace `REPLACE_WITH_D1_DATABASE_ID` with the ID from step 1, commit. Bindings come
   from `wrangler.toml` (`DB`, `MEDIA_BUCKET`); don't also add them in the dashboard.
6. **Deploy** as usual (push to the production branch). The `functions/` folder deploys with the site.
7. **Check.** Open `https://koast.studio/api/content`: it should return `{}`. Open `/admin`, log in, change the enter button
   label, save, reload the home page: it should show the new label. Reset it.

Cost: D1 and R2 free tiers cover this site many times over.

## 4. Runbook (plain language, for Cory)

- **Log in:** go to `koast.studio/admin`, type the password. You stay logged in for 7 days. **log out** is top right.
- **Change something:** edit the section, hit **save <section>**. It's live on the next page load. Nothing to deploy.
- **Undo:** **reset to defaults** on a section puts it back to how it shipped.
- **New beat:** upload it on BeatStars as normal. It shows on /beats by itself, usually within a few minutes. Nothing to do here.
- **New home video:** mp4, under ~10 MB is best (max 95 MB). Upload under home, save.
- **New release on /music:** music > add, paste the YouTube link, upload the cover (square jpg/png/webp), save.
- **Images:** jpg / png / webp, square for covers, under 10 MB.
- **Forgot the password / want to log everyone out:** change `ADMIN_PASSWORD` in Cloudflare (setup step 4). Old logins stop working.
- **Something looks wrong after a save:** reset that section to defaults; the rest of the site is untouched.
- **Never needed for day-to-day:** code, GitHub, terminal, or Claude.
