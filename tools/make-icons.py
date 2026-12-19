#!/usr/bin/env python3
"""Draws Nightglade's placeholder icons into src/icons/ (needs Pillow).

icon-*.png     app and extension icon: a crescent on a night-blue tile
toolbar-*.png  Safari toolbar icon: the crescent alone, black on transparent,
               which Safari tints to match the toolbar
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "src" / "icons"
S = 1024  # everything is drawn at this size, then scaled down


def crescent(size, colour, scale=1.0):
    """A crescent centred in a size×size transparent image."""
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    r = size * 0.30 * scale
    cx, cy = size * 0.50, size * 0.50
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    # Bite: a second disc up and to the right.
    br = r * 0.86
    bx, by = cx + r * 0.42, cy - r * 0.30
    d.ellipse((bx - br, by - br, bx + br, by + br), fill=0)
    img = Image.new("RGBA", (size, size), colour + (0,))
    img.putalpha(mask)
    return img


def tile():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    # Vertical gradient, night blue to deep green-blue.
    top, bottom = (22, 30, 66), (16, 58, 70)
    grad = Image.new("RGBA", (S, S))
    gd = ImageDraw.Draw(grad)
    for y in range(S):
        t = y / (S - 1)
        gd.line([(0, y), (S, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)) + (255,))
    # macOS icon grid: 824 px tile with 100 px margin, corner radius ~185.
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((100, 100, 924, 924), radius=185, fill=255)
    img.paste(grad, (0, 0), mask)
    glow = crescent(S, (255, 236, 179), 1.0).filter(ImageFilter.GaussianBlur(28))
    glow.putalpha(glow.getchannel("A").point(lambda a: a * 0.45))
    glow.putalpha(Image.composite(glow.getchannel("A"), Image.new("L", (S, S), 0), mask))
    img.alpha_composite(glow)
    img.alpha_composite(crescent(S, (255, 240, 200), 1.0))
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    app = tile()
    for size in (48, 96, 128, 256, 512, 1024):
        app.resize((size, size), Image.LANCZOS).save(OUT / f"icon-{size}.png")
    bar = crescent(S, (0, 0, 0), 1.45)
    for size in (16, 19, 32, 38, 48, 72):
        bar.resize((size, size), Image.LANCZOS).save(OUT / f"toolbar-{size}.png")
    print(f"Wrote icons to {OUT}")


if __name__ == "__main__":
    main()
