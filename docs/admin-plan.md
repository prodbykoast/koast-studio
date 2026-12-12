# koast.studio admin: assessment, setup, runbook

Goal: Cory runs the whole site himself from `koast.studio/admin`, no developer and no Claude needed.

## 1. Where it stands today

Provisioning in progress: D1 `koast-studio-content` is created, its id is in `wrangler.toml`, and the migration has run.
Still to do: R2 bucket `koast-studio-media`, the `ADMIN_PASSWORD` secret, then a Wrangler deploy (step 6).
Until all of that is live, `/admin` can't log in and the public site runs on the built-in defaults (that is safe: nothing breaks).

### What the admin controls (built: items 1-5 below are done)

| area | in admin |
| --- | --- |
| home | background video (upload), poster still (upload; covers the hero until the video plays and stays in Low Power Mode), enter button label |
| beats | store link id, bulk deals line, the 4 license names / descriptions / terms (the dead price field is gone) |
| beats list | nothing needed: it's live from BeatStars |
| music | subtitle, releases (title, artist, YouTube link, cover upload, add/remove/reorder), Apple Music playlist name + link |
| sounds | kits (name, type, price, cover upload, BeatStars link, description, contents, total; add/remove/reorder) and "sounds heard on" songs (song, artist, kit, YouTube link, cover upload) |
| about | bio, photo (upload, alt, credit), stats (number + label), sync logo toggles, "worked with" names (add/remove/reorder), Genius link (the dead tiles editor is gone) |
| contact | contact form destination (server-only), instagram / tiktok / youtube links; messages inbox |
| footer | which socials show + their links, favicon |

Still hardcoded (copy, not content Cory changes): page headings, the contact page intro, the /about "let's work" line.

## 2. What was added

1. **Sounds**: kits editor + "sounds heard on" editor. Song cover upload covers the missing artwork case.
2. **Music**: subtitle, Apple Music playlist name + link (a non-music.apple.com link is flagged and falls back to a plain link).
3. **About**: stats, "worked with" names (add / remove / reorder), Genius link, sync logo toggles. Tiles editor removed.
4. **Beats**: bulk deals line. License price field removed.
5. **Home**: poster image for an uploaded video.

Same pattern throughout: save / undo / reset to defaults per section, uploads to R2, defaults in code as the fallback,
so a bad save can never blank the site. Tested end to end with `wrangler pages dev` + local D1 + local R2.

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
5. **Wire it up.** Put the ID from step 1 in `wrangler.toml` `database_id` (done: `0e45c2c5-e812-4016-ad80-97b9547f668b`). Bindings come
   from `wrangler.toml` (`DB`, `MEDIA_BUCKET`); don't also add them in the dashboard.
6. **Deploy with Wrangler** (not dashboard drag-and-drop, which skips the `functions/` folder). From the repo root:
   `npm run build`, then `npx wrangler pages deploy dist --project-name koast-studio --branch main`
   (`--branch` = the project's production branch; without it Wrangler makes a preview deploy named after the git branch).
   Auth: `npx wrangler login`, or `CLOUDFLARE_API_TOKEN` (Pages Edit) + `CLOUDFLARE_ACCOUNT_ID` of the account that owns the project.
   Details: `docs/admin-setup.md` step 6.
7. **Check.** Open `https://koast.studio/api/content`: it should return `{}`. Open `/admin`, log in, change the enter button
   label, save, reload the home page: it should show the new label. Reset it.

Cost: D1 and R2 free tiers cover this site many times over.

## 4. Runbook (plain language, for Cory)

- **Log in:** go to `koast.studio/admin`, type the password. You stay logged in for 7 days. **log out** is top right.
- **Change something:** edit the section, hit **save <section>**. It's live on the next page load. Nothing to deploy.
- **Undo:** **reset to defaults** on a section puts it back to how it shipped.
- **New beat:** upload it on BeatStars as normal. It shows on /beats by itself, usually within a few minutes. Nothing to do here.
- **Video size:** mp4, under ~10 MB is best (max 95 MB).
- **New release on /music:** music > add release, paste the YouTube link, upload the cover (square jpg/png/webp), save.
- **New kit:** sounds > add kit, fill it in, upload the cover, paste the BeatStars link, save. It gets its own page at /sounds/<name>.
- **New "sounds heard on" song:** sounds > add song, pick the kit, paste the YouTube link if there is one, upload the cover, save.
- **New home video:** upload it under home, then upload a still from it as the poster, save.
- **Images:** jpg / png / webp, square for covers, under 10 MB.
- **Forgot the password / want to log everyone out:** change `ADMIN_PASSWORD` in Cloudflare (setup step 4). Old logins stop working.
- **Something looks wrong after a save:** reset that section to defaults; the rest of the site is untouched.
- **Never needed for day-to-day:** code, GitHub, terminal, or Claude.
