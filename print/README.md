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
