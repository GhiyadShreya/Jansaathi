#!/usr/bin/env python3
"""Repaint the avatar's outfit textures for a saree, keeping the fabric shading.

Crimson blouse with a gold neckline trim; from the waist down the top is printed with the
saree's fabric, so the drape appears to wrap the hips over the (hip-length) blouse. Dark shoes.
The saree's skirt and pallu are added in code (addUniform in AvatarCanvas.tsx) with the same
print and colours (SAREE there).

    python uniform.py tex tex/new      (tex/ holds the original top/bottom/footwear textures)
"""
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

CRIMSON, DEEP, GOLD, SHOES = (150, 24, 46), (104, 14, 32), (214, 168, 72), (46, 34, 34)
SAREE, MOTIF, MOTIF_LIGHT = (163, 18, 42), (217, 164, 65), (242, 210, 126)
WAIST = 0.72  # UV row of the natural waist on the top's front and back panels


def paisley(d, x, y, s, turn):
    """Teardrop motif, the same shape as paisley() in AvatarCanvas.tsx."""
    def bez(p0, p1, p2, p3, n=12):
        return [tuple(((1 - t) ** 3) * np.array(p0) + 3 * ((1 - t) ** 2) * t * np.array(p1)
                      + 3 * (1 - t) * t * t * np.array(p2) + t ** 3 * np.array(p3)) for t in np.linspace(0, 1, n)]
    pts = bez((0, -1.5 * s), (0.95 * s, -0.7 * s), (0.85 * s, 0.9 * s), (0, 0.9 * s)) + \
        bez((0, 0.9 * s), (-0.85 * s, 0.9 * s), (-0.75 * s, -0.2 * s), (0, -1.5 * s))
    c, sn = np.cos(turn), np.sin(turn)
    d.polygon([(x + px * c - py * sn, y + px * sn + py * c) for px, py in pts], fill=MOTIF)
    cy = y + 0.15 * s * c
    cx = x - 0.15 * s * sn
    d.ellipse([cx - 0.42 * s, cy - 0.42 * s, cx + 0.42 * s, cy + 0.42 * s], fill=SAREE)
    d.ellipse([cx - 0.2 * s, cy - 0.2 * s, cx + 0.2 * s, cy + 0.2 * s], fill=MOTIF_LIGHT)


def saree_print(w, h, cell=60):
    """Staggered paisleys with three-dot florets, as paintPrint() draws for the skirt and pallu."""
    img = Image.new('RGB', (w, h), SAREE)
    d = ImageDraw.Draw(img)
    for row, y in enumerate(range(0, h + cell, cell)):
        for x in range(cell // 2 if row % 2 else 0, w + cell, cell):
            paisley(d, x, y, 10, 0.7 if row % 2 else -0.7)
            for dx, dy in ((0, -3), (-3, 2), (3, 2)):
                cx, cy = x + cell // 2 + dx, y + cell // 2 + dy
                d.ellipse([cx - 1.7, cy - 1.7, cx + 1.7, cy + 1.7], fill=MOTIF_LIGHT)
    return np.asarray(img, dtype=np.float32)


def shading(img, blur, lo, hi):
    """Fabric folds only: the original print is blurred away and the range kept narrow."""
    g = np.asarray(img.convert('L').filter(ImageFilter.GaussianBlur(blur)), dtype=np.float32) / 255
    m = np.median(g[g > 0.05]) if (g > 0.05).any() else 0.5
    return np.clip(g / max(m, 1e-3), lo, hi)[..., None]


def main(src, out):
    top = Image.open(f'{src}/top.webp').convert('RGB')
    w, h = top.size
    shade = shading(top, 24, 0.9, 1.08)
    shirt = np.clip(shade * np.array(CRIMSON, dtype=np.float32), 0, 255)
    # From the waist down the saree's drape covers the blouse.
    waist = int(h * WAIST)
    shirt[waist:] = np.clip(saree_print(w, h - waist) * shade[waist:], 0, 255)
    shirt[waist:waist + 3] = DEEP  # the tuck line
    # Neckline trim on the front panel: the neck opening is at (0.235, 0.272) in this UV layout
    # (checked on the model; 0.372 lands on the left shoulder).
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.hypot(xx - 0.235 * w, (yy - 0.272 * h) / 1.05)
    shirt[(r > 0.075 * w) & (r < 0.093 * w)] = GOLD
    shirt[(r > 0.093 * w) & (r < 0.099 * w)] = DEEP
    Image.fromarray(shirt.astype(np.uint8)).save(f'{out}/top.webp', quality=92, method=6)

    bottom = Image.open(f'{src}/bottom.webp').convert('RGB')
    legs = np.clip(shading(bottom, 12, 0.85, 1.1) * np.array(CRIMSON, dtype=np.float32) * 0.92, 0, 255)
    Image.fromarray(legs.astype(np.uint8)).save(f'{out}/bottom.webp', quality=90)

    shoes = Image.open(f'{src}/footwear.webp').convert('RGB')
    feet = np.clip(shading(shoes, 4, 0.6, 1.3) * np.array(SHOES, dtype=np.float32), 0, 255)
    Image.fromarray(feet.astype(np.uint8)).save(f'{out}/footwear.webp', quality=88)
    print('done')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
