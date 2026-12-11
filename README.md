# koast.studio

Official site for Koast (producer, songwriter, engineer). Separate from MAKE WAVS.

**Stack:** Vite 6, React 19, TypeScript, Tailwind CSS 4, GSAP (+ @gsap/react, ScrollTrigger, CustomEase), react-router-dom. Static build for Cloudflare Pages.

**Design system:** ink / bone tokens, brand easings and type scale live in `src/index.css` (`@theme`). Motion helpers in `src/motion/`.

## Develop

```bash
npm install
npm run dev      # local dev server
npm run build    # type-check + production build to dist/
npm run preview  # serve the production build
```

## Pages

| route | page |
| --- | --- |
| `/` | hero video (poster frame `/assets/koast-poster.jpg`), logo, `enter` opens a destination choice (beats / music / about / contact) |
| `/beats` | live beat grid from the BeatStars Algolia index (`src/beats/`): cover, title, BPM, key if present, from-price, waveform preview, per-beat buy link; falls back to "view full store" if the query fails. Plus the 4 license explainer cards (no prices) |
| `/music` | release grid (click-to-load YouTube facades) + Apple Music band + listen more |
| `/about` | bio + photo grid |
| `/contact` | contact form (front-end only, no backend yet) + socials |
| `/sounds` | SHIPWRECK + WAVEWORLD kits, verbatim copy, covers in `public/assets/kits/` (data in `src/content/sounds.ts`) |
| `/admin` | hidden admin (not linked). See [docs/admin-setup.md](docs/admin-setup.md) |

Apple Music embed: set `APPLE_MUSIC_PLAYLIST_URL` in `src/content/defaults.ts`.

## Hero video slot

The home page `<video>` (in `src/pages/Home.tsx`) points at:

```
public/assets/koast-background.mp4
```

It plays automatically (autoplay, muted, loop, playsInline, black background behind it while it loads, dark overlay on top). Easiest way to swap it: upload a new mp4 in `/admin`. To change the built-in default, replace the file at that path. Keep it compressed (H.264 MP4, yuv420p, faststart, ~1080p, under ~10 MB) so it loads fast on mobile. `public/assets/koast-background.webm` is a VP9 copy of the default video, used only by browsers that can't play H.264; regenerate it if you replace the default mp4:

```bash
ffmpeg -i public/assets/koast-background.mp4 -c:v libvpx-vp9 -b:v 0 -crf 40 -row-mt 1 -an public/assets/koast-background.webm
```

## Assets

All in `public/assets/`:

- `/assets/koast-background.mp4` (home hero video), `/assets/koast-background.webm` (VP9 fallback)
- `/assets/koast.studio-logo.png` (white header wordmark)

- `/assets/koast-photo-jxgior.jpg` (about hero, photo by @jxgior)
- `/assets/about-photo-2.png`, `/assets/about-photo-3.png`, `/assets/about-photo-4.png`
- `/assets/music-kcamp-pnb.webp`, `/assets/music-shordie.jpg`, `/assets/music-yhung.webp`
- `/favicon.ico`, `/favicon-32.png`, `/favicon-256.png`, `/apple-touch-icon.png` (the K cut from the logo, white on ink), `/og-image.png` (share image)

## Deploy (Cloudflare Pages)

- Build command: `npm run build`
- Output directory: `dist`
- `public/_redirects` = SPA fallback (`/* /index.html 200`, which also serves `/admin` on a fresh load).
- `functions/` = Pages Functions (admin API, `/media/*`). `wrangler.toml` = D1 + R2 bindings. See [docs/admin-setup.md](docs/admin-setup.md).

## Admin + content

Editable content (tiers, releases, bio, socials, etc.) has its defaults in `src/content/defaults.ts`. The hidden `/admin` page saves
overrides to Cloudflare D1, uploads go to R2. Setup, bindings, migration and the `ADMIN_PASSWORD` secret: [docs/admin-setup.md](docs/admin-setup.md).

## Contact form

No mail backend. On submit it validates, opens the visitor's mail app addressed to management (`CONTACT_EMAIL` in `src/content/defaults.ts`, or the contact email set in `/admin`), shows "message sent." and resets.
