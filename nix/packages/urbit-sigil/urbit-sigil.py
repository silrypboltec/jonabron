#!/usr/bin/env python3
"""
urbit-sigil: render Urbit sigils (galaxies, stars, planets) to PNG, fully offline.

    urbit-sigil.py ~nolrus-binzod ~rus ~zod
    urbit-sigil.py ~nolrus-binzod -s 1024 --fg '#ffffff' --bg '#000000' -o my-sigil.png
    urbit-sigil.py ~sampel-palnet --space large --detail none --svg

The glyph geometry is taken from the MIT-licensed @urbit/sigil-js package
(https://github.com/urbit/sigil-js), v2.2.0, and the layout logic mirrors it,
so the output matches the official sigils.

PNG rasterisation uses the first available backend of:
  cairosvg (pip install cairosvg), rsvg-convert, inkscape, ImageMagick (convert).
"""
import argparse, base64, json, re, shutil, subprocess, sys, tempfile, zlib
from pathlib import Path

_BLOB = """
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
vWIh
"""

_SYMBOLS = None


def symbols():
    global _SYMBOLS
    if _SYMBOLS is None:
        _SYMBOLS = json.loads(zlib.decompress(base64.b64decode("".join(_BLOB.split()))))
    return _SYMBOLS


def parse_patp(name):
    """'~nolrus-binzod' -> ['nol', 'rus', 'bin', 'zod']; supports galaxies, stars, planets."""
    s = re.sub(r"[~^\-\s]", "", name.strip().lower())
    if not s or not s.isalpha() or len(s) % 3:
        raise ValueError(f"{name!r} is not a valid @p name")
    syl = [s[i:i + 3] for i in range(0, len(s), 3)]
    if len(syl) not in (1, 2, 4):
        kind = {8: "a comet", 3: "an invalid name"}.get(len(syl), "a moon/comet")
        raise ValueError(
            f"{name!r} looks like {kind} ({len(syl)} syllables); sigils exist only for "
            "galaxies (1 syllable), stars (2) and planets (4)")
    unknown = [x for x in syl if x not in symbols()["default"]]
    if unknown:
        raise ValueError(f"{name!r}: unknown syllable(s) {', '.join(unknown)}")
    return syl


def make_svg(name, size=512, fg="#FFFFFF", bg="#000000", space="default", detail="default"):
    """Port of sigil() from @urbit/sigil-js 2.2.0."""
    ph = parse_patp(name)
    index = symbols()["none" if detail == "none" else "default"]
    n = len(ph)
    scale = size / 256
    stroke = str(256 / size) if size < 64 else "4"
    offsets = ["translate(0,0)", "translate(128,0)", "translate(0,128)", "translate(128,128)"]
    inner = ""
    for i, p in enumerate(ph):
        tr = f"scale({scale}) {offsets[i]}"
        inner += (index[p].replace("@FG", fg).replace("@BG", bg)
                  .replace("@TR", tr).replace("@SW", stroke))
    width = size
    height = size / 2 if (space == "none" and n == 2) else size
    if space == "none":
        g = "scale(2)" if n == 1 else ""
    elif space == "large":
        if n == 1:
            g = f"translate({size*0.5-size*0.125},{size*0.5-size*0.125}) scale(0.50)"
        elif n == 2:
            g = f"translate({size*0.5-size*0.25},{size*0.5-size*0.125}) scale(0.50)"
        else:
            g = f"translate({size*0.5-size*0.25},{size*0.5-size*0.25}) scale(0.50)"
    else:
        if n == 1:
            g = f"translate({size*0.5-size*0.1875},{size*0.5-size*0.1875}) scale(0.75)"
        elif n == 2:
            g = f"translate({size*0.5-size*0.375},{size*0.5-size*0.1875}) scale(0.75)"
        else:
            g = f"translate({size*0.5-size*0.375},{size*0.5-size*0.375}) scale(0.75)"
    return (f'<svg width="{width:g}" height="{height:g}" viewBox="0 0 {width:g} {height:g}" '
            f'version="1.1" xmlns="http://www.w3.org/2000/svg">'
            f'<rect fill="{bg}" width="{width:g}" height="{height:g}" x="0" y="0"/>'
            f'<g transform="{g}">{inner}</g></svg>')


def svg_to_png(svg, out_png, size):
    try:
        import cairosvg
        cairosvg.svg2png(bytestring=svg.encode(), write_to=str(out_png))
        return
    except ImportError:
        pass
    with tempfile.TemporaryDirectory() as td:
        src = Path(td) / "s.svg"
        src.write_text(svg)
        if shutil.which("rsvg-convert"):
            cmd = ["rsvg-convert", str(src), "-o", str(out_png)]
        elif shutil.which("inkscape"):
            cmd = ["inkscape", str(src), "--export-type=png", f"--export-filename={out_png}"]
        elif shutil.which("magick") or shutil.which("convert"):
            cmd = [shutil.which("magick") or "convert", "-background", "none", str(src), str(out_png)]
        else:
            raise RuntimeError(
                "no SVG rasteriser found. Install one of: `pip install cairosvg`, "
                "librsvg (rsvg-convert), inkscape, or ImageMagick. "
                "(Use --svg to just write the SVG.)")
        subprocess.run(cmd, check=True)


def main():
    ap = argparse.ArgumentParser(description="Generate Urbit sigil PNGs locally.")
    ap.add_argument("names", nargs="+", help="@p names, e.g. ~nolrus-binzod ~rus ~zod")
    ap.add_argument("-o", "--output", help="output file (single name only); default ./<name>.png")
    ap.add_argument("-d", "--outdir", default=".", help="output directory (default: .)")
    ap.add_argument("-s", "--size", type=int, default=512, help="size in px (default 512)")
    ap.add_argument("--fg", default="#FFFFFF", help="foreground colour (default #FFFFFF)")
    ap.add_argument("--bg", default="#000000", help="background colour (default #000000)")
    ap.add_argument("--space", choices=["default", "large", "none"], default="default",
                    help="padding around the sigil (default: default)")
    ap.add_argument("--detail", choices=["default", "none"], default="default",
                    help="'none' removes the line detail on top of the shapes")
    ap.add_argument("--svg", action="store_true", help="also write the .svg next to the PNG")
    a = ap.parse_args()
    if a.output and len(a.names) > 1:
        ap.error("--output only works with a single name; use --outdir instead")
    rc = 0
    for name in a.names:
        try:
            svg = make_svg(name, a.size, a.fg, a.bg, a.space, a.detail)
            out = Path(a.output) if a.output else Path(a.outdir) / (
                "~" + re.sub(r"[~^\s]", "", name.lower()).lstrip("~") + ".png")
            out.parent.mkdir(parents=True, exist_ok=True)
            svg_to_png(svg, out, a.size)
            if a.svg:
                out.with_suffix(".svg").write_text(svg)
            print(out)
        except (ValueError, RuntimeError, subprocess.CalledProcessError) as e:
            print(f"error: {e}", file=sys.stderr)
            rc = 1
    sys.exit(rc)


if __name__ == "__main__":
    main()
