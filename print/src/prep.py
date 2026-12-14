# Turns the site photos into print textures: coarse halftone (studio) and photocopy threshold (hoodie).
import sys, math
from PIL import Image, ImageOps, ImageFilter, ImageDraw, ImageEnhance
A = '../public/assets/'
OUT = 'src/img/'

def halftone(src, out, w_in, h_in, dpi=600, lpi=28, angle=45, gamma=1.0, focus=(0.5, 0.5)):
    im = ImageOps.grayscale(Image.open(src).convert('RGB'))
    im = ImageOps.autocontrast(im, cutoff=1)
    W, H = int(w_in * dpi), int(h_in * dpi)
    im = ImageOps.fit(im, (W // 8, H // 8), Image.LANCZOS, centering=focus)  # work grid
    cell = dpi / lpi
    big = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(big)
    a = math.radians(angle)
    ca, sa = math.cos(a), math.sin(a)
    diag = int(math.hypot(W, H) / cell) + 2
    sw, sh = im.size
    px = im.load()
    for i in range(-diag, diag):
        for j in range(-diag, diag):
            x = (i * ca - j * sa) * cell + W / 2
            y = (i * sa + j * ca) * cell + H / 2
            if x < -cell or y < -cell or x > W + cell or y > H + cell: continue
            v = px[min(sw - 1, max(0, int(x / 8))), min(sh - 1, max(0, int(y / 8)))] / 255
            v = v ** gamma
            r = cell * 0.72 * math.sqrt(v)
            if r > 0.6: d.ellipse([x - r, y - r, x + r, y + r], fill=255)
    big.convert('1').save(out, dpi=(dpi, dpi))

def xerox(src, out, w_in, h_in, dpi=600, thresh=118, focus=(0.5, 0.5)):
    im = ImageOps.grayscale(Image.open(src).convert('RGB'))
    im = ImageOps.autocontrast(im, cutoff=2)
    W, H = int(w_in * dpi), int(h_in * dpi)
    im = ImageOps.fit(im, (W, H), Image.LANCZOS, centering=focus)
    im = im.filter(ImageFilter.UnsharpMask(radius=6, percent=180, threshold=2))
    im = ImageEnhance.Contrast(im).enhance(1.6)
    im = im.point(lambda v: 255 if v > thresh else 0).convert('1')
    im.save(out, dpi=(dpi, dpi))

halftone(A + 'koast-photo-jxgior.jpg', OUT + 'studio-halftone.png', 8.75, 7.0, lpi=30, gamma=0.85, focus=(0.45, 0.42))
xerox(A + 'koast-poster.jpg', OUT + 'hoodie-xerox.png', 6.0, 4.2, thresh=112, focus=(0.5, 0.45))
xerox(A + 'koast-photo-jxgior.jpg', OUT + 'studio-xerox.png', 4.6, 5.8, thresh=70, focus=(0.4, 0.4))
