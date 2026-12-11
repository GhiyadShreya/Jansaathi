#!/usr/bin/env python3
"""Repaint the avatar's outfit textures as a kurti + churidar + juttis, keeping the fabric shading."""
import sys, numpy as np
from PIL import Image, ImageFilter, ImageDraw
src, out = sys.argv[1], sys.argv[2]

def shading(img, blur, lo=0.55, hi=1.3):
    g = np.asarray(img.convert('L').filter(ImageFilter.GaussianBlur(blur)), dtype=np.float32) / 255
    m = np.median(g[g > 0.05]) if (g > 0.05).any() else 0.5
    return np.clip(g / max(m, 1e-3), lo, hi)[..., None]

def tint(shade, rgb):
    return np.clip(shade * np.array(rgb, dtype=np.float32), 0, 255)

def booti(size, cell, fg, bg, accent):
    """Block-print style repeating motif: small flowers on a staggered grid."""
    tile = Image.new('RGB', (cell, cell), bg); d = ImageDraw.Draw(tile)
    for cx, cy in ((cell * .25, cell * .25), (cell * .75, cell * .75)):
        r = cell * .11
        for k in range(6):
            a = k * np.pi / 3
            x, y = cx + np.cos(a) * r, cy + np.sin(a) * r
            d.ellipse([x - r * .55, y - r * .55, x + r * .55, y + r * .55], fill=fg)
        d.ellipse([cx - r * .45, cy - r * .45, cx + r * .45, cy + r * .45], fill=accent)
    for cx, cy in ((cell * .75, cell * .25), (cell * .25, cell * .75)):
        d.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill=fg)
    big = Image.new('RGB', size)
    for x in range(0, size[0], cell):
        for y in range(0, size[1], cell):
            big.paste(tile, (x, y))
    return np.asarray(big, dtype=np.float32)

def border(arr, y0, y1, gold, dark):
    h = y1 - y0
    arr[y0:y1] = gold
    arr[y0 + h // 3: y1 - h // 3] = dark
    # little gold dots along the dark band
    for x in range(6, arr.shape[1], 18):
        cy = (y0 + y1) // 2
        arr[cy - 2:cy + 3, x - 2:x + 3] = gold

GOLD, MAROON, RANI, CREAM = (222, 170, 60), (110, 20, 40), (196, 30, 92), (240, 228, 205)
# --- top: rani-pink kurti with gold booti print and a hem border
top = Image.open(f'{src}/top.webp').convert('RGB'); W, H = top.size
sh = shading(top, 24, 0.94, 1.05)
# solid rani pink with a sparse, small gold buti
pat = booti((W, H), 96, (226, 150, 120), RANI, GOLD)
top_new = np.clip(pat * sh, 0, 255)
# gold embroidered yoke around the front neckline (front panel: neck hole near (0.37, 0.27))
yy, xx = np.mgrid[0:H, 0:W]
cx, cy = 0.372 * W, 0.272 * H
r = np.hypot((xx - cx) / 1.0, (yy - cy) / 1.05)
yoke = (r > 0.075 * W) & (r < 0.15 * W)
top_new[yoke] = top_new[yoke] * 0.25 + np.array(GOLD) * 0.75
edge = (r > 0.142 * W) & (r < 0.155 * W)
top_new[edge] = MAROON
dots = yoke & ((np.round(np.arctan2(yy - cy, xx - cx) * 14) % 2) == 0) & (np.abs(r - 0.112 * W) < 0.012 * W)
top_new[dots] = MAROON
border(top_new, int(H * .935), int(H * .985), GOLD, MAROON)   # hem (front + back panels end at the bottom)
Image.fromarray(top_new.astype(np.uint8)).save(f'{out}/top.webp', quality=92, method=6)
# --- bottom: cream churidar, plain
bot = Image.open(f'{src}/bottom.webp').convert('RGB')
Image.fromarray(tint(shading(bot, 10), CREAM).astype(np.uint8)).save(f'{out}/bottom.webp', quality=88)
# --- footwear: gold-brown juttis
foot = Image.open(f'{src}/footwear.webp').convert('RGB')
Image.fromarray(tint(shading(foot, 4), (176, 120, 50)).astype(np.uint8)).save(f'{out}/footwear.webp', quality=88)
print('done')
