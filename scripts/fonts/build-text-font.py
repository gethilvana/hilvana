#!/usr/bin/env python3
"""Builds packages/office/fonts/hilvana-text-400-normal.woff from @fontsource/noto-sans.

Fontsource splits each font by script: Latin letters in one file, Latin Extended (Ž ř ł ő…) in another,
Greek and Cyrillic in others. A form field is drawn with a single font (its /DA names one), so a name
like "Žofie Dvořáková" had no font with all its letters (QA, 7 December 2026). This merges the Latin,
Latin Extended, Vietnamese, Greek and Cyrillic subsets of Noto Sans into one font, and replaces every
composite glyph with a simple one: pdf-lib's font subsetting writes broken data for composite glyphs,
and accented letters are composites.

Noto Sans is under the SIL Open Font License 1.1 with no Reserved Font Name, so a modified copy may keep
its name; the license travels with it (packages/office/fonts/OFL.txt).
Run from the repository root: python3 scripts/fonts/build-text-font.py
"""
from pathlib import Path
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable

SRC = Path('node_modules/@fontsource/noto-sans/files')
SUBSETS = ['latin', 'latin-ext', 'vietnamese', 'greek', 'greek-ext', 'cyrillic', 'cyrillic-ext']
OUT = Path('packages/office/fonts/hilvana-text-400-normal.woff')

# The first subset is the base; glyphs of the others are added under new names, flattened.
base = TTFont(SRC / f'noto-sans-{SUBSETS[0]}-400-normal.woff')
for table in ['GSUB', 'GPOS', 'GDEF', 'kern']:
    if table in base:
        del base[table]  # no shaping: the engine draws one glyph per character

def flat(font, name):
    rec = DecomposingRecordingPen(font.getGlyphSet())
    font.getGlyphSet()[name].draw(rec)
    pen = TTGlyphPen(None)
    rec.replay(pen)
    return pen.glyph()

order = list(base.getGlyphOrder())
glyf, hmtx = base['glyf'], base['hmtx']
cmap = dict(base.getBestCmap())
for name in order:
    if glyf[name].isComposite():
        glyf[name] = flat(base, name)
for sub in SUBSETS[1:]:
    font = TTFont(SRC / f'noto-sans-{sub}-400-normal.woff')
    for cp, name in font.getBestCmap().items():
        if cp in cmap:
            continue
        new = f'{sub}.{name}'
        if new not in glyf.glyphs:
            order.append(new)
            glyf.glyphs[new] = flat(font, name)
            hmtx.metrics[new] = font['hmtx'].metrics[name]
        cmap[cp] = new
base.setGlyphOrder(order)
glyf.glyphOrder = order
table = CmapSubtable.newSubtable(12)
table.platformID, table.platEncID, table.language, table.cmap = 3, 10, 0, cmap
bmp = CmapSubtable.newSubtable(4)
bmp.platformID, bmp.platEncID, bmp.language, bmp.cmap = 3, 1, 0, {c: n for c, n in cmap.items() if c <= 0xFFFF}
base['cmap'].tables = [bmp, table]
base['maxp'].numGlyphs = len(order)
base['hhea'].numberOfHMetrics = len(order)
if 'post' in base:
    base['post'].formatType = 3.0  # no glyph names
# Glyph data padded to 4 bytes: pdf-lib's subsetter writes a short 'loca' table, whose offsets must be even.
glyf.padding = 4
base.flavor = 'woff'
base.save(OUT)
print(f'{OUT}: {len(cmap)} characters, {len(order)} glyphs, {OUT.stat().st_size // 1024} KB')
