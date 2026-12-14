# v3 textures. Reuses v2's strip frames and band; adds the real site logo (cleanly upscaled, recolored)
# and a new flyer A photo from the @jxgior studio portrait. Run from print/: python3 src/prep-v3.py
import math
from PIL import Image, ImageOps, ImageDraw
A = '../public/assets/'
OUT = 'src/img/'
CREAM = (239, 231, 214)
BLACK = (0, 0, 0)

# ---- logo: the site's koast.studio logo file, not a redraw ----
# Its alpha is upscaled 4x and the edge ramp tightened so it prints crisp at flyer size.
src = Image.open(A + 'koast.studio-logo-hero.png').convert('RGBA')
a = src.getchannel('A')
a = a.crop(a.getbbox())
a = a.resize((a.width * 4, a.height * 4), Image.LANCZOS)
a = a.point(lambda v: max(0, min(255, int((v - 128) * 2.2 + 128))))
for name, color in (('cream', CREAM), ('black', BLACK)):
    im = Image.new('RGBA', a.size, color + (0,))
    im.putalpha(a)
    im.save(OUT + f'v3-logo-{name}.png', optimize=True)
print('logo', a.size)

# ---- flyer A: halftone of the @jxgior portrait (cap, face, chain, hands on keys) ----
def halftone_mask(src, w_in, h_in, dpi=600, lpi=24, angle=45, gamma=1.0, focus=(0.5, 0.5)):
    im = ImageOps.grayscale(Image.open(src).convert('RGB'))
    im = ImageOps.autocontrast(im, cutoff=1)
    W, H = int(w_in * dpi), int(h_in * dpi)
    im = ImageOps.fit(im, (W // 8, H // 8), Image.LANCZOS, centering=focus)
    cell = dpi / lpi
    big = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(big)
    t = math.radians(angle); ca, sa = math.cos(t), math.sin(t)
    diag = int(math.hypot(W, H) / cell) + 2
    sw, sh = im.size; px = im.load()
    for i in range(-diag, diag):
        for j in range(-diag, diag):
            x = (i * ca - j * sa) * cell + W / 2
            y = (i * sa + j * ca) * cell + H / 2
            if x < -cell or y < -cell or x > W + cell or y > H + cell: continue
            v = (px[min(sw - 1, max(0, int(x / 8))), min(sh - 1, max(0, int(y / 8)))] / 255) ** gamma
            r = cell * 0.74 * math.sqrt(v)
            if r > 0.7: d.ellipse([x - r, y - r, x + r, y + r], fill=255)
    return big

P = Image.open(A + 'koast-photo-jxgior.jpg').convert('RGB'); w, h = P.size
P.crop((int(0.04 * w), int(0.2 * h), w, int(0.8 * h))).save('/tmp/koast-portrait.png')
m = halftone_mask('/tmp/koast-portrait.png', 6.7, 6.6, lpi=30, gamma=1.45)
im = Image.new('RGBA', m.size, CREAM + (0,)); im.putalpha(m)
im.save(OUT + 'v3-portrait-cream.png', dpi=(600, 600), optimize=True)
