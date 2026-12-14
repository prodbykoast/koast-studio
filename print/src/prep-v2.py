# v2 textures: ink-on-transparent versions so photos can be layered in black or cream on any ground.
# Reads the same site photos as prep.py. Output: src/img/v2-*.png (RGBA, 600 dpi).
import math
from PIL import Image, ImageOps, ImageDraw, ImageFilter, ImageEnhance
A = '../public/assets/'
OUT = 'src/img/'
CREAM = (239, 231, 214)
BLACK = (0, 0, 0)

def ink(mask, color, out, dpi=600):
    # mask: L image, 255 = ink. Writes color ink on transparent.
    rgba = Image.new('RGBA', mask.size, color + (0,))
    rgba.putalpha(mask)
    rgba.save(out, dpi=(dpi, dpi), optimize=True)

def halftone_mask(src, w_in, h_in, dpi=600, lpi=24, angle=45, invert=False, gamma=1.0, focus=(0.5, 0.5), lift=0.0):
    im = ImageOps.grayscale(Image.open(src).convert('RGB'))
    im = ImageOps.autocontrast(im, cutoff=1)
    W, H = int(w_in * dpi), int(h_in * dpi)
    im = ImageOps.fit(im, (W // 8, H // 8), Image.LANCZOS, centering=focus)
    cell = dpi / lpi
    big = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(big)
    a = math.radians(angle); ca, sa = math.cos(a), math.sin(a)
    diag = int(math.hypot(W, H) / cell) + 2
    sw, sh = im.size; px = im.load()
    for i in range(-diag, diag):
        for j in range(-diag, diag):
            x = (i * ca - j * sa) * cell + W / 2
            y = (i * sa + j * ca) * cell + H / 2
            if x < -cell or y < -cell or x > W + cell or y > H + cell: continue
            v = px[min(sw - 1, max(0, int(x / 8))), min(sh - 1, max(0, int(y / 8)))] / 255
            v = min(1, v + lift)
            if invert: v = 1 - v
            v = v ** gamma
            r = cell * 0.74 * math.sqrt(v)
            if r > 0.7: d.ellipse([x - r, y - r, x + r, y + r], fill=255)
    return big

def xerox_mask(src, w_in, h_in, dpi=600, thresh=112, focus=(0.5, 0.5), dark_is_ink=True):
    im = ImageOps.grayscale(Image.open(src).convert('RGB'))
    im = ImageOps.autocontrast(im, cutoff=2)
    W, H = int(w_in * dpi), int(h_in * dpi)
    im = ImageOps.fit(im, (W, H), Image.LANCZOS, centering=focus)
    im = im.filter(ImageFilter.UnsharpMask(radius=6, percent=180, threshold=2))
    im = ImageEnhance.Contrast(im).enhance(1.6)
    return im.point(lambda v: (255 if v <= thresh else 0) if dark_is_ink else (255 if v > thresh else 0))

S = A + 'koast-photo-jxgior.jpg'

def crop(src, box, out):
    im = Image.open(src).convert('RGB'); w, h = im.size
    im.crop((int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h))).save(out)
    return out

# gear close-up (hands, keys, laptop), used by strip frame d
G = crop(S, (0, 0.55, 1, 1), '/tmp/koast-gear.png')

# ---- deep-pass devices ----
P = A + 'koast-poster.jpg'  # hoodie frame from the site video: frontal face
# flyer A: oversized face, coarse screen so it reads as texture, cream dots on black
F = crop(P, (0.2, 0.0, 0.92, 1.0), '/tmp/koast-face.png')
ink(halftone_mask(F, 7.4, 7.6, lpi=17, gamma=0.95, focus=(0.5, 0.55)), CREAM, OUT + 'v2-face-cream.png')

# portrait strip frames: same face/gear, different crops and treatments (photo-booth strip)
def xerox_ink(src, w, h, focus, thresh, color, out, dark_is_ink=True):
    ink(xerox_mask(src, w, h, thresh=thresh, focus=focus, dark_is_ink=dark_is_ink), color, out)
STUDIO_FACE = crop(S, (0.2, 0.1, 0.75, 0.5), '/tmp/koast-studio-face.png')
frames = [
    ('a', lambda o, w, h: ink(halftone_mask(F, w, h, lpi=40, focus=(0.5, 0.5)), CREAM, o)),                      # face, cream dots
    ('b', lambda o, w, h: ink(halftone_mask(STUDIO_FACE, w, h, lpi=40, invert=True, focus=(0.65, 0.55)), BLACK, o)),  # profile, black dots (on cream)
    ('c', lambda o, w, h: xerox_ink(F, w, h, (0.5, 0.62), 105, CREAM, o, dark_is_ink=False)),                    # face, xerox cream on black
    ('d', lambda o, w, h: ink(halftone_mask(G, w, h, lpi=40, invert=True, focus=(0.62, 0.45)), BLACK, o)),        # hands on keys, black dots
    ('e', lambda o, w, h: ink(halftone_mask(STUDIO_FACE, w, h, lpi=40, focus=(0.6, 0.45)), CREAM, o)),           # profile, cream dots
]
for size, (w, h) in {'flyer': (1.3, 1.62), 'card': (0.86, 0.62)}.items():
    for k, f in frames:
        f(OUT + f'v2-strip-{size}-{k}.png', w, h)

# flyer B photo band: studio wide (gear + subject), full width, cream dots on black
ink(halftone_mask(S, 8.75, 3.1, lpi=34, gamma=0.9, focus=(0.4, 0.3)), CREAM, OUT + 'v2-band-cream.png')
