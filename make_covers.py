#!/usr/bin/env python3
"""Generate small square cover images for each song (gradient + initials)."""
import os
from PIL import Image, ImageDraw, ImageFont

SONGS = [
    ("after-hours", "AH", (88, 28, 135), (17, 24, 39)),
    ("wake-me-up-weeknd", "WM", (190, 24, 93), (24, 17, 39)),
    ("wake-me-up-avicii", "WM", (6, 95, 70), (10, 26, 30)),
    ("fake-love", "FL", (30, 64, 175), (12, 18, 36)),
    ("fake-love-orchestral", "FL", (120, 53, 15), (26, 18, 12)),
]

SIZE = 400
FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
]

def font(size):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()

def make(name, initials, c1, c2):
    img = Image.new("RGB", (SIZE, SIZE), c2)
    d = ImageDraw.Draw(img)
    # diagonal gradient
    for i in range(SIZE * 2):
        t = i / (SIZE * 2 - 1)
        r = int(c1[0] + (c2[0] - c1[0]) * t)
        g = int(c1[1] + (c2[1] - c1[1]) * t)
        b = int(c1[2] + (c2[2] - c1[2]) * t)
        d.line([(i, 0), (0, i)], fill=(r, g, b))
    # soft circle
    d.ellipse([SIZE * 0.62, SIZE * 0.55, SIZE * 1.15, SIZE * 1.1], fill=(255, 255, 255, 18))
    # initials
    f = font(170)
    text = initials
    bbox = d.textbbox((0, 0), text, font=f)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text(((SIZE - tw) / 2 - bbox[0], (SIZE - th) / 2 - bbox[1] - 12), text, font=f, fill=(255, 255, 255))
    # small bars at bottom (equalizer motif)
    bars = [28, 48, 20, 60, 36]
    x = 150
    for h in bars:
        d.rounded_rectangle([x, SIZE - 60 - h, x + 14, SIZE - 60], radius=7, fill=(255, 255, 255))
        x += 22
    img.save(f"covers/{name}.jpg", "JPEG", quality=74, optimize=True)

os.makedirs("covers", exist_ok=True)
for name, ini, c1, c2 in SONGS:
    make(name, ini, c1, c2)
print("\n".join(sorted(os.listdir("covers"))))
for f in sorted(os.listdir("covers")):
    print(f, os.path.getsize(os.path.join("covers", f)))
