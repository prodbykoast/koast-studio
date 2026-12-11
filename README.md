# koast.studio

Official site for Koast (producer, songwriter, engineer). Separate from MAKE WAVS.

**Stack:** Vite 6, React 19, TypeScript, Tailwind CSS 4, react-router-dom. Static build for Cloudflare Pages.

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
| `/` | full-screen hero video, wordmark, `enter` button to `/beats` |
| `/beats` | BeatStars player + license tiers |
| `/music` | featured releases (cover + YouTube embed) |
| `/about` | bio + photo grid |
| `/contact` | contact form (front-end only, no backend yet) + socials |
| `/sounds` | not a page: redirects to https://makewavs.studio |

Nav "sounds" links straight to https://makewavs.studio. `/sounds` is also redirected in `public/_redirects` and in the router.

## Hero video slot

The home page `<video>` (in `src/pages/Home.tsx`) points at:

```
public/assets/koast-background.mp4
```

It plays automatically (autoplay, muted, loop, playsInline, black background behind it while it loads, dark overlay on top). To swap the video, replace the file at that path. Keep it compressed (H.264 MP4, ~1080p, under ~10 MB) so it loads fast on mobile.

## Assets

All in `public/assets/`:

- `/assets/koast-background.mp4` (home hero video)
- `/assets/koast.studio-logo.png` (white header wordmark)

- `/assets/koast-photo-jxgior.jpg` (about hero, photo by @jxgior)
- `/assets/about-photo-2.png`, `/assets/about-photo-3.png`, `/assets/about-photo-4.png`
- `/assets/music-kcamp-pnb.webp`, `/assets/music-shordie.jpg`, `/assets/music-yhung.webp`
- `/favicon.ico` (in `public/`)

## Deploy (Cloudflare Pages)

- Build command: `npm run build`
- Output directory: `dist`
- `public/_redirects` handles the `/sounds` redirect and SPA fallback (`/* /index.html 200`).

## Contact form

No backend yet. On submit it validates, shows a success message and resets. To make it real, post the fields to a form service or a Cloudflare Pages Function in `onSubmit` in `src/pages/Contact.tsx`.
