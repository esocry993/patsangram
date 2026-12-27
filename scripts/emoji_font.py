"""Builds src/assets/emoji.ttf, a colour font (CBDT) from the pictures of Noto Emoji.

Needed only to update the emoji. In an empty folder:
  npm pack emoji-datasource-google, unpack img/google/64 into the folder q (pngquant is optional),
  pip install fonttools, python emoji_font.py emoji.ttf
Another set of pictures of the same size works too. For a build of your own put the font
into local/emoji.ttf, that folder never gets into Git.
"""
import glob, os, struct, sys
from fontTools.fontBuilder import FontBuilder
from fontTools.ttLib import newTable
from fontTools.ttLib.tables import E_B_L_C_, C_B_D_T_
from fontTools.ttLib.tables.BitmapGlyphMetrics import SmallGlyphMetrics
from fontTools.ttLib.tables.C_B_D_T_ import cbdt_bitmap_format_17
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.pens.ttGlyphPen import TTGlyphPen
UPEM, PPEM, SIZE = 1024, 51, 64
ADV = round(UPEM * SIZE / PPEM)
images = {}
for p in glob.glob("q/*.png"):
    cps = tuple(int(x, 16) for x in os.path.basename(p)[:-4].split("-"))
    key = tuple(c for c in cps if c != 0xFE0F)
    images[key] = open(p, "rb").read()
name = lambda k: "e" + "_".join("%x" % c for c in k)
single = {k[0]: name(k) for k in images if len(k) == 1}
parts = sorted({c for k in images if len(k) > 1 for c in k if c not in single})
order = [".notdef", "vs16"] + ["c%x" % c for c in parts] + sorted((name(k) for k in images))
cmap = {**single, **{c: "c%x" % c for c in parts}, 0xFE0F: "vs16"}
fb = FontBuilder(UPEM, isTTF=True)
fb.setupGlyphOrder(order)
fb.setupCharacterMap(cmap, uvs=[(c, 0xFE0F, None) for c in sorted(single)] + [(c, 0xFE0F, None) for c in parts if c < 0x100])
empty = TTGlyphPen(None).glyph()
# Parts of sequences that have no picture of their own (♀, ♂, flag letters) get plain outlines.
from fontTools.ttLib import TTFont
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
src = TTFont("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"); gs = src.getGlyphSet(); best = src.getBestCmap(); k = UPEM / src["head"].unitsPerEm
glyphs, widths = {g: empty for g in order}, {g: (ADV if g[0] == "e" else 0) for g in order}
for c in parts:
    look = c - 0x1F1E6 + 65 if 0x1F1E6 <= c <= 0x1F1FF else c
    if c < 0x80 or c in (0x200D, 0x20E3) or c >= 0xE0000 or look not in best: print("blank %x" % c, end=" "); continue
    rec = DecomposingRecordingPen(gs); gs[best[look]].draw(rec)
    pen = TTGlyphPen(None); rec.replay(TransformPen(pen, (k, 0, 0, k, 0, 0)))
    glyphs["c%x" % c] = pen.glyph(); widths["c%x" % c] = round(gs[best[look]].width * k)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics({g: (widths[g], getattr(glyphs[g], "xMin", 0) or 0) for g in order})
fb.setupHorizontalHeader(ascent=950, descent=-250)
fb.setupNameTable({"familyName": "Patsangram Emoji", "styleName": "Regular"})
fb.setupOS2(sTypoAscender=950, sTypoDescender=-250, usWinAscent=950, usWinDescent=250)
fb.setupPost()
font = fb.font
glyph = lambda c: single.get(c) or "c%x" % c
rules = [f"  sub {' '.join(glyph(c) for c in k)} by {name(k)};" for k in sorted((k for k in images if len(k) > 1), key=lambda k: (-len(k), k))]
# Untouched text keeps VS16 between the parts, so drop it before joining.
addOpenTypeFeaturesFromString(font, "languagesystem DFLT dflt;\nlookup join {\n" + "\n".join(rules) + "\n} join;\nfeature ccmp { lookup join; } ccmp;\n")
# bitmaps
ids = [g for g in order if g[0] == "e"]
data = {name(k): v for k, v in images.items()}
cbdt = newTable("CBDT"); cbdt.version = 3.0
strike = {}
for g in ids:
    b = cbdt_bitmap_format_17(b"", font); b.metrics = SmallGlyphMetrics()
    m = b.metrics; m.height = m.width = SIZE; m.BearingX = 0; m.BearingY = 48; m.Advance = SIZE
    b.imageData = data[g]; strike[g] = b
cbdt.strikeData = [strike]
cblc = newTable("CBLC"); cblc.version = 3.0
st = E_B_L_C_.Strike(); t = st.bitmapSizeTable
t.colorRef = 0; t.ppemX = t.ppemY = PPEM; t.bitDepth = 32; t.flags = 1
for d in ("hori", "vert"):
    l = E_B_L_C_.SbitLineMetrics()
    l.ascender, l.descender, l.widthMax = 48, -16, SIZE
    l.caretSlopeNumerator = l.caretSlopeDenominator = l.caretOffset = 0
    l.minOriginSB = l.minAdvanceSB = l.maxBeforeBL = l.minAfterBL = l.pad1 = l.pad2 = 0
    setattr(t, d, l)
gid = {g: i for i, g in enumerate(order)}
t.startGlyphIndex, t.endGlyphIndex = gid[ids[0]], gid[ids[-1]]
s = E_B_L_C_.eblc_index_sub_table_1(b"", font); s.indexFormat, s.imageFormat = 1, 17
s.names = ids; s.firstGlyphIndex, s.lastGlyphIndex = gid[ids[0]], gid[ids[-1]]
st.indexSubTables = [s]; cblc.strikes = [st]
font["CBLC"], font["CBDT"] = cblc, cbdt
font.save(sys.argv[1]); print(len(images), "emoji", os.path.getsize(sys.argv[1]) // 1024, "KB")
