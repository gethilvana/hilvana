#!/usr/bin/env python3
"""Builds packages/office/fonts/hilvana-math-400-normal.woff from @fontsource/noto-sans-math.

Keeps only the mathematical symbols @hilvana/office uses Noto Sans Math for (≥ ≤ ≠ ≈ ± × ÷, arrows,
operators), and replaces every composite glyph with a simple one: pdf-lib's font subsetting writes
broken data for composite glyphs, and Noto Sans Math builds ≥ ≤ ± ≈ from parts.

Noto Sans Math is under the SIL Open Font License 1.1 with no Reserved Font Name, so a modified copy
may keep its name; the license travels with it (packages/office/fonts/OFL.txt).
Run from the repository root: python3 scripts/fonts/build-math-font.py
"""
from pathlib import Path
from fontTools import subset
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

SRC = Path('node_modules/@fontsource/noto-sans-math/files/noto-sans-math-latin-400-normal.woff')
OUT = Path('packages/office/fonts/hilvana-math-400-normal.woff')
# Keep in step with MATH_ONLY in packages/office/src/fonts.ts.
RANGES = [(0x2190, 0x23FF), (0x27C0, 0x27FF), (0x2900, 0x2BFF), (0x1D400, 0x1D7FF)]
SINGLES = [0xB1, 0xD7, 0xF7]

font = TTFont(SRC)
cmap = font.getBestCmap()
unicodes = [c for c in cmap if c in SINGLES or any(a <= c <= b for a, b in RANGES)]
options = subset.Options()
options.layout_features = []  # no shaping tables: the engine draws one glyph per character
options.notdef_outline = True
options.name_IDs = ['*']
options.drop_tables += ['MATH', 'GSUB', 'GPOS', 'GDEF']
sub = subset.Subsetter(options)
sub.populate(unicodes=unicodes)
sub.subset(font)

glyf = font['glyf']
glyph_set = font.getGlyphSet()
flattened = 0
for name in font.getGlyphOrder():
    if glyf[name].isComposite():
        rec = DecomposingRecordingPen(glyph_set)
        glyph_set[name].draw(rec)
        pen = TTGlyphPen(None)
        rec.replay(pen)
        glyf[name] = pen.glyph()
        flattened += 1
# Glyph data padded to 4 bytes: pdf-lib's subsetter writes a short 'loca' table, whose offsets must be even.
glyf.padding = 4
font.flavor = 'woff'
OUT.parent.mkdir(parents=True, exist_ok=True)
font.save(OUT)
print(f'{OUT}: {len(unicodes)} characters, {flattened} composite glyphs flattened, {OUT.stat().st_size // 1024} KB')
