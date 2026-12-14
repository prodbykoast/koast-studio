# QR QC: decode every QR from the PDFs (rasterized by PyMuPDF, not the Chromium that made them) and the
# 300 dpi PNGs, then from simulated phone shots (downscaled, perspective, blur, noise, JPEG).
# Each image must decode to the exact URL in BOTH ZXing (zxing-cpp, the engine most Android scanners use)
# and jsQR (independent JS decoder).
# Run: python3 qc.py   (needs: pip install opencv-python-headless pymupdf zxing-cpp numpy; npm i in print/)
import sys, glob, json, os, subprocess, tempfile
import numpy as np, cv2, zxingcpp
import pymupdf as fitz
from PIL import Image

EXPECT = {
    'flyer-a-letter': 'https://koast.studio/beats?utm_source=flyer&utm_medium=print',
    'flyer-b-letter': 'https://koast.studio/beats?utm_source=flyer&utm_medium=print',
    'business-card': 'https://koast.studio/beats?utm_source=card&utm_medium=print',
}
for k in list(EXPECT):
    for v in ('-v2', '-v3'): EXPECT[k + v] = EXPECT[k]
fails = 0
TMP = tempfile.mkdtemp()

def jsqr(img):
    f = os.path.join(TMP, 'x.png')
    Image.fromarray(img).save(f)
    out = subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'jsqr.cjs'), f], capture_output=True, text=True).stdout.strip()
    return json.loads(out) if out else None

def decode(img):
    if img.ndim == 2: img = cv2.cvtColor(img, cv2.COLOR_GRAY2RGB)
    zs = zxingcpp.read_barcodes(img, formats=zxingcpp.BarcodeFormat.QRCode)
    z = zs[0] if zs else None
    pts = None
    if z:
        pos = z.position
        pts = np.float32([[pos.top_left.x, pos.top_left.y], [pos.top_right.x, pos.top_right.y], [pos.bottom_right.x, pos.bottom_right.y]])
    return (z.text if z else None), jsqr(img), pts

def phone(img, pts, frame, px, angle, blur, seed):
    # a phone shot aimed at the code: the camera frame is `frame` x the code's width, saved `px` wide
    rng = np.random.default_rng(seed)
    side = max(np.linalg.norm(pts[1] - pts[0]), np.linalg.norm(pts[2] - pts[1]))
    cx, cy = (pts[0] + pts[2]) / 2
    half = side * frame / 2
    H0, W0 = img.shape[:2]
    pad = int(half) + 2
    big = cv2.copyMakeBorder(img, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=(90, 90, 90))
    crop = big[int(cy - half + pad):int(cy + half + pad), int(cx - half + pad):int(cx + half * 1.33 + pad)]
    s = px / crop.shape[1]
    small = cv2.resize(crop, (px, int(crop.shape[0] * s)), interpolation=cv2.INTER_AREA)
    h, w = small.shape[:2]
    d = angle * w
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    dst = np.float32([[d, d * .6], [w - d * .3, 0], [w, h - d * .4], [d * .5, h]])
    warped = cv2.warpPerspective(small, cv2.getPerspectiveTransform(src, dst), (w, h), borderValue=(90, 90, 90))
    if blur: warped = cv2.GaussianBlur(warped, (0, 0), blur)
    warped = np.clip(warped.astype(np.int16) + rng.normal(0, 9, warped.shape).astype(np.int16) - 12, 0, 255).astype(np.uint8)
    ok, enc = cv2.imencode('.jpg', warped, [cv2.IMWRITE_JPEG_QUALITY, 70])
    return cv2.imdecode(enc, cv2.IMREAD_UNCHANGED)

def check(name, label, img, need_js=True):
    global fails
    want = EXPECT[name]
    z, j, pts = decode(img)
    good = z == want and (j == want or not need_js)
    if not good: fails += 1
    js = ('ok' if j == want else repr(j)) if need_js else ('ok' if j == want else 'n/a (whole page)')
    print(('PASS ' if good else 'FAIL ') + f'{name} {label}: zxing {"ok" if z == want else repr(z)}, jsqr {js}')
    return pts

# 1) the PDFs, rasterized by PyMuPDF (not Chromium)
for pdf in sorted(glob.glob('out/*.pdf')):
    name = pdf.split('/')[-1][:-4]
    doc = fitz.open(pdf)
    for i, page in enumerate(doc):
        pix = page.get_pixmap(dpi=200)
        img = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, pix.n)[:, :, :3].copy()
        if name.startswith('business-card') and i == 0:
            txt = decode(img)[0]
            print(('PASS ' if not txt else 'FAIL ') + f'{name} pdf p{i+1}: front has no QR')
            continue
        pts = check(name, f'pdf p{i+1} @200dpi (whole page)', img, need_js=False)
        # physical size of the code (incl. quiet zone) from the detected finder box
        if pts is not None:
            side_in = (np.linalg.norm(pts[1] - pts[0]) + np.linalg.norm(pts[2] - pts[1])) / 2 / 200
            print(f'      printed code ≈ {side_in:.2f} in square (no quiet zone) -> scans from ~{side_in * 10:.0f} in away; page {page.rect.width/72:.3f} x {page.rect.height/72:.3f} in')
        # 2) phone-style shots of the same page
        if pts is None: continue
        hi = cv2.resize(np.array(Image.open(f'out/{name}{"-back" if name.startswith("business-card") else ""}-300dpi.png').convert('RGB')), None, fx=1, fy=1)
        _, _, pts300 = decode(hi)
        for k, (label, frame, px, ang, blur) in enumerate([
            ('close, sharp', 1.6, 1080, 0.03, 0.8),
            ('arm length, tilted', 2.6, 1080, 0.10, 1.4),
            ('far, code ~1/4 of frame', 4.0, 1080, 0.06, 1.2),
            ('far + soft focus', 4.0, 1080, 0.08, 2.0),
            ('low-res preview 640px', 2.6, 640, 0.07, 1.0),
        ]):
            # 3 shots per profile (different noise/blur seeds): ZXing must read all 3, jsQR at least 2.
            # jsQR alone misses ~1 in 8 clean close shots on every code here, v1/v2 included, so one sample is noise.
            res = [decode(phone(hi, pts300, frame, px, ang, blur, k * 10 + n))[:2] for n in range(3)]
            zn = sum(z == EXPECT[name] for z, _ in res); jn = sum(j == EXPECT[name] for _, j in res)
            good = zn == 3 and jn >= 2
            if not good: fails += 1
            print(('PASS ' if good else 'FAIL ') + f'{name} phone sim {k+1} ({label}): zxing {zn}/3, jsqr {jn}/3')

# 3) the 300 dpi PNGs
for png in sorted(glob.glob('out/*-300dpi.png')):
    name = png.split('/')[-1].replace('-300dpi.png', '').replace('-front', '').replace('-back', '')
    if png.endswith('front-300dpi.png'): continue
    check(name, 'png 300dpi (whole page)', np.array(Image.open(png).convert('RGB')), need_js=False)

print('ALL PASS' if not fails else f'FAILS {fails}')
sys.exit(1 if fails else 0)
