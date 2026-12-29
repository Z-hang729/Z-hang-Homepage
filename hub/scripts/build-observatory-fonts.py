"""Generate or verify the four web subsets. See public/fonts/NOTICE.txt for pinned inputs."""
import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path

from fontTools import subset
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1] / "src"
# Original filename stem, web filename stem, CSS weight, SHA-256 of the Adobe release.
FACES = (
    ("SourceSans3VF-Upright", "ZHangObservatorySans", "200 900",
     "5f16566f7a40d39b339ad26be151fa5a1ab1f0c2574c7a2e619765584a1acbd8"),
    ("SourceSerif4-Regular", "ZHangObservatorySerif-Regular", "400",
     "6b053e98f0838afe81f3e784727be4583a7c13bb42f198dc5202ecffee0aaee0"),
    ("SourceSerif4-Semibold", "ZHangObservatorySerif-Semibold", "600",
     "457a13ac92e977d82e376038a2daac7fdb5433610910bf5787bdf6c1c3781865"),
    ("SourceSerif4-It", "ZHangObservatorySerif-Italic", "400",
     "ca3b17ed1e3e668ffd9e03385cfd46e1b095df783de53710d25d41241496026b"),
)
RANGES = (
    (0x0020, 0x024F), (0x0300, 0x036F), (0x0370, 0x03FF), (0x2000, 0x206F),
    (0x2070, 0x209F), (0x20A0, 0x20CF), (0x2100, 0x214F), (0x2190, 0x21FF),
    (0x2200, 0x22FF),
)
# The site's shortcut uses the Command symbol. Never harvest private documents.
COMMON = {cp for lo, hi in RANGES for cp in range(lo, hi + 1)} | {0x2318}


def rename(font, family, stem):
    names = font["name"]
    variable = "fvar" in font
    ps = stem + "-ExtraLight" if variable else stem
    version = "3.052" if variable else "4.005"
    values = {
        1: family + (" Semibold" if stem.endswith("-Semibold") else ""),
        3: f"{version};{ps};Web1",
        4: family + ("" if variable or stem.endswith("-Regular") else " " + stem.split("-")[-1]),
        5: f"Version {version}; Z-hang Observatory web subset 1",
        6: ps, 16: family, 21: family,
    }
    if variable:
        values[25] = stem
        for instance in font["fvar"].instances:
            style = names.getDebugName(instance.subfamilyNameID)
            values[instance.postscriptNameID] = f"{stem}-{style}"
    # Keep all platforms' notices, manufacturer, designer, license and trademark.
    for record in names.names:
        if record.nameID in values:
            record.string = values[record.nameID].encode(record.getEncoding())


def unicode_ranges(points):
    runs = []
    for cp in sorted(points):
        if runs and cp == runs[-1][1] + 1:
            runs[-1][1] = cp
        else:
            runs.append([cp, cp])
    return ", ".join(f"U+{a:04X}" if a == b else f"U+{a:04X}-{b:04X}" for a, b in runs)


def css(family, path, weight, style, points):
    src = path.relative_to(ROOT).as_posix()
    return f'''@font-face {{
  font-family: "{family}";
  src: url("../{src}") format("woff2");
  font-weight: {weight};
  font-style: {style};
  font-display: swap;
  unicode-range: {unicode_ranges(points)};
}}'''


def validate(original, web, codes, retained):
    names = web["name"]
    for record in names.names:
        if record.nameID not in (0, 7, 13, 14) and "source" in record.toUnicode().lower():
            raise ValueError(f"Reserved name in name ID {record.nameID}")
    for key in (0, 7, 8, 9, 11, 13, 14):
        if original["name"].getDebugName(key) != names.getDebugName(key):
            raise ValueError(f"Attribution changed in name ID {key}")
    if set(web.getBestCmap()) != codes:
        raise ValueError("Unexpected cmap coverage")
    for cp, glyph in web.getBestCmap().items():
        if retained[web.getGlyphID(glyph)] != original.getBestCmap()[cp]:
            raise ValueError(f"Changed glyph mapping for U+{cp:04X}")
    for table, fields in {
        "head": ("unitsPerEm", "macStyle"),
        "hhea": ("ascent", "descent", "lineGap"),
        "OS/2": ("usWeightClass", "fsSelection", "sTypoAscender", "sTypoDescender",
                 "sTypoLineGap", "usWinAscent", "usWinDescent", "achVendID"),
    }.items():
        for field in fields:
            if getattr(original[table], field) != getattr(web[table], field):
                raise ValueError(f"Metric changed: {table}.{field}")
    weights = [None]
    if "fvar" in original:
        for tag in ("gvar", "avar", "HVAR", "MVAR", "STAT", "fvar"):
            if tag not in web:
                raise ValueError(f"Lost variation table {tag}")
        for tag in ("fvar", "avar", "MVAR", "STAT"):
            if web.getTableData(tag) != original.getTableData(tag):
                raise ValueError(f"Variation metadata changed: {tag}")
        weights = [200, 300, 400, 435, 500, 600, 700, 800, 900]
    # The pre-save order maps new IDs to original names. Include unmapped
    # ligatures and alternate numerals, not just directly encoded characters.
    for weight in weights:
        def shapes(font, order):
            glyphs = font.getGlyphSet(location={"wght": weight} if weight else None)
            for name in order:
                pen = DecomposingRecordingPen(glyphs)
                glyph = glyphs[name]
                glyph.draw(pen)
                yield pen.value, glyph.width, glyph.lsb, font["hmtx"][name]
        pairs = zip(shapes(original, retained), shapes(web, web.getGlyphOrder()), strict=True)
        for index, (old, new) in enumerate(pairs):
            if old != new:
                raise ValueError(f"Outline or advance changed: {retained[index]}, wght {weight}")


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--check", action="store_true", help="Verify generated files without writing")
    check = args.parse_args().check
    output = {}
    rules = ["/* Generated by scripts/build-observatory-fonts.py. See public/fonts/NOTICE.txt. */"]
    for source, stem, weight, digest in FACES:
        path = ROOT / "assets/adobe" / (source + ".ttf.woff2")
        target = ROOT / "assets/observatory" / (stem + ".woff2")
        data = path.read_bytes()
        if sha256(data).hexdigest() != digest:
            raise ValueError(f"Unexpected original {source}")
        original = TTFont(BytesIO(data), recalcTimestamp=False)
        font = TTFont(BytesIO(data), recalcTimestamp=False)
        full = set(original.getBestCmap())
        common = full & COMMON
        family = "Z-hang Observatory " + ("Sans" if "fvar" in font else "Serif")
        style = "italic" if source.endswith("-It") else "normal"
        options = subset.Options()
        options.name_IDs = options.name_languages = ["*"]
        options.name_legacy = options.notdef_outline = True
        options.layout_features = [*options.layout_features, "tnum"]
        selection = subset.Subsetter(options=options)
        selection.populate(unicodes=common)
        selection.subset(font)
        rename(font, family, stem)
        retained = list(font.getGlyphOrder())
        buffer = BytesIO()
        font.save(buffer)
        web = TTFont(BytesIO(buffer.getvalue()))
        validate(original, web, common, retained)
        output[target] = buffer.getvalue()
        rules.append(css(family, target, weight, style, common))
        # The full face is the second family in the CSS stack. It must cover
        # whole clusters (e.g. U+0259 + U+0301), including common combining
        # marks. Subtracting the subset here forces a system-font substitution.
        rules.append(css("Source Sans 3" if "fvar" in font else "Source Serif 4",
                         path, weight, style, full))
        print(f"{stem}: {len(common)} common, {len(full - common)} fallback, {len(output[target])} bytes", flush=True)
    output[ROOT / "styles/source-fonts.css"] = ("\n\n".join(rules) + "\n").encode()
    for path, data in output.items():
        if check:
            actual = path.read_bytes() if path.suffix == ".woff2" else path.read_text(encoding="utf-8").encode()
            if actual != data:
                raise ValueError(f"Not reproducible: {path.name}")
        else:
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(data)


if __name__ == "__main__":
    main()
