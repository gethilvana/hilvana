"""Draws Hilvana's HEIC test picture and encodes it as 2x2 HEVC tiles (one HEIC per tile).

Development only: needs pillow-heif (`pip install pillow-heif`). The output feeds
make-heic-fixture.mts, which puts the tiles in one HEIF grid. Run from packages/web:
  python scripts/heic-tiles.py /tmp/heic-tiles && node --experimental-strip-types scripts/make-heic-fixture.mts /tmp/heic-tiles
"""
import sys, os
from PIL import Image, ImageDraw
import pillow_heif

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
TW, TH = 128, 96
img = Image.new('RGB', (2 * TW, 2 * TH), 'white')
d = ImageDraw.Draw(img)
for (x, y), color in zip([(0, 0), (1, 0), (0, 1), (1, 1)], ['#d62828', '#2a9d3f', '#1d4ed8', '#f5c518']):
    d.rectangle([x * TW, y * TH, x * TW + TW - 1, y * TH + TH - 1], fill=color)
# An asymmetric mark (a flag pointing right, near the top-left) shows rotation and mirroring at a glance.
d.rectangle([30, 30, 40, 150], fill='white')
d.polygon([(40, 30), (110, 55), (40, 80)], fill='white')
img.save(os.path.join(out, 'picture.png'))
for i in range(4):
    r, c = divmod(i, 2)
    tile = img.crop((c * TW, r * TH, c * TW + TW, r * TH + TH))
    pillow_heif.from_pillow(tile).save(os.path.join(out, f'tile{i}.heic'), quality=85, chroma=420)
