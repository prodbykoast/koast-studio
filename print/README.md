# print: flyers + business cards (drafts)

Drafts for posting up and handing out. Nothing has been printed or ordered.

| file | size | what |
|---|---|---|
| `out/flyer-a-letter.pdf` | 8.75 x 11.25 in (8.5 x 11 + 0.125 bleed) | black, halftone studio photo, big BEATS, QR |
| `out/flyer-b-letter.pdf` | 8.75 x 11.25 in (8.5 x 11 + 0.125 bleed) | paper zine: KOAST, xerox portrait, red QR block |
| `out/business-card.pdf` | 3.75 x 2.25 in (3.5 x 2 + 0.125 bleed), 2 pages | page 1 front, page 2 back (QR) |
| `out/*-300dpi.png` | same, 300 dpi | for printers that want images |
| `out/preview/*.png` | cut at the trim line | how it looks after trimming |
| `out/qc-report.txt` | | QR scan check results |

**QR targets** (UTM tags show up in GA4 under traffic source, so flyers vs cards are counted apart):
- flyers: `https://koast.studio/beats?utm_source=flyer&utm_medium=print`
- cards: `https://koast.studio/beats?utm_source=card&utm_medium=print`

**For the printer**
- Upload the PDFs. Trim is 0.125 in in from every edge; keep "full bleed" on.
- PDFs are RGB (the red is `#e3120b`). Ask for a CMYK proof if the red has to match; it prints a bit duller in CMYK.
- Fonts (Inter Tight, SIL OFL) are embedded. QR codes and type are vector; photos are 600 dpi 1-bit textures.
- Cards: 14-16 pt stock, matte. Flyers: 100 lb gloss text or 80 lb cover; plain 24 lb copy paper works for the zine one.

**Rebuild**

```bash
cd print && npm i && pip install opencv-python-headless pymupdf zxing-cpp numpy pillow
python3 src/prep.py   # photo textures from public/assets
node build.cjs        # PDFs, PNGs, previews
python3 qc.py         # QR decode check (ZXing + jsQR, PDF + phone-style shots)
```

Photo on flyer A / card front: @jxgior (credited on flyer A). Flyer B portrait: frame from the site's background video.

## v2 (bolder, black / white / cream only)

v1 files above are unchanged. v2 has no red or other accent; the only colors are black `#000000`, cream `#efe7d6` and white.

| file | what |
|---|---|
| `out/flyer-a-letter-v2.pdf` | black. Big halftone face, warped bubble "koast", tiny editorial column, 4.3 in QR panel |
| `out/flyer-b-letter-v2.pdf` | cream. Photo band splits "koast / beats", portrait strip down the left, ~4.3 in QR panel |
| `out/business-card-v2.pdf` | 2 pages. Front: portrait strip + oversized name. Back: torn cream scrap with contact, 1.92 in flat QR |
| `out/*-v2-300dpi.png`, `out/preview/*-v2*.png` | same as v1 |

Same sizes, bleed and QR targets as v1. QR codes sit on flat panels with no grain or tears.

```bash
python3 src/prep-v2.py   # v2 halftone textures (src/img/v2-*.png)
node build-v2.cjs        # v2 PDFs, PNGs, previews
python3 qc.py            # checks v1 and v2
```

Display font: Bagel Fat One (SIL OFL), embedded. Flyer A face and strip frames a/c come from the site's background video; band and frames b/d/e use the @jxgior studio photo (credited on flyer B).

## v3 (real logo, Inter Tight lowercase)

v1 and v2 are unchanged. v3 drops the bubble display font. Every wordmark is the site's own logo file (`public/assets/koast.studio-logo-hero.png`), upscaled 4x with a tightened edge so it prints crisp, recolored cream or black. All other text is Inter Tight, lowercase. Image labels (`WAV 01.` ...) and the card tagline (`KOAST MADE THE WAVE`) are uppercase on purpose.

| file | what |
|---|---|
| `out/flyer-a-letter-v3.pdf` | black. Cream logo across the top, halftone @jxgior portrait, tiny editorial column, 4.3 in QR |
| `out/flyer-b-letter-v3.pdf` | cream. Black logo, photo band, "beats" in Inter Tight, portrait strip, ~4.3 in QR |
| `out/business-card-v3.pdf` | front: v2 front with the cream logo. Back: cream, QR + logo + contact, nothing else |
| `out/*-v3-300dpi.png`, `out/preview/*-v3*.png` | same as v1 |

```bash
python3 src/prep-v3.py   # logo (cream/black) + flyer A portrait (src/img/v3-*.png); also needs prep-v2.py's images
node build-v3.cjs
python3 qc.py            # v1 + v2 + v3; each phone profile is 3 shots: ZXing 3/3, jsQR >= 2/3
```

For a vector logo, swap `src/img/v3-logo-*.png` for an SVG/PDF of the logo if one exists; the layout doesn't change.
