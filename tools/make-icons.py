#!/usr/bin/env python3
"""Draws the icons (needs Pillow): a sun setting on a dark horizon.

src/icons/icon-*.png     extension icon: the sun on a dusk-blue tile
src/icons/toolbar-*.png  Safari toolbar icon: half sun over a horizon line,
                         black on transparent, which Safari tints itself
xcode/…/AppIcon.appiconset and Resources/Icon.png  the containing app's icon
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "icons"
APP = ROOT / "xcode" / "Nightglade" / "Nightglade"
S = 1024   # design units
K = 2      # everything is drawn K times larger, then scaled down

# macOS icon grid: 824 px tile with a 100 px margin, corner radius ~185.
TILE = (100, 100, 924, 924)
HORIZON = 612
SUN_R = 212

SKY_TOP, SKY_LOW = (24, 30, 72), (86, 52, 98)
SUN_TOP, SUN_LOW = (255, 204, 104), (242, 128, 62)
GROUND = (13, 16, 34)
GLINT = (245, 150, 72)


def px(v):
    return round(v * K)


def box(x0, y0, x1, y1):
    return (px(x0), px(y0), px(x1), px(y1))


def gradient(top, low, y0, y1):
    """Full-size image shaded from top (at y0) to low (at y1)."""
    img = Image.new("RGBA", (S * K, S * K))
    d = ImageDraw.Draw(img)
    for y in range(S * K):
        t = min(1, max(0, (y / K - y0) / (y1 - y0)))
        d.line([(0, y), (S * K, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(top, low)) + (255,))
    return img


def mask(draw):
    m = Image.new("L", (S * K, S * K), 0)
    draw(ImageDraw.Draw(m))
    return m


def tile():
    size = (S * K, S * K)
    tile_mask = mask(lambda d: d.rounded_rectangle(box(*TILE), radius=px(185), fill=255))
    art = gradient(SKY_TOP, SKY_LOW, TILE[1], HORIZON)

    # Soft glow in the sky around the sun.
    glow = mask(lambda d: d.ellipse(box(512 - 330, HORIZON - 330, 512 + 330, HORIZON + 330), fill=110))
    glow = glow.filter(ImageFilter.GaussianBlur(px(70)))
    art.paste(Image.new("RGBA", size, SUN_LOW + (255,)), (0, 0), glow)

    sun = mask(lambda d: d.ellipse(box(512 - SUN_R, HORIZON - SUN_R, 512 + SUN_R, HORIZON + SUN_R), fill=255))
    art.paste(gradient(SUN_TOP, SUN_LOW, HORIZON - SUN_R, HORIZON), (0, 0), sun)

    d = ImageDraw.Draw(art)
    d.rectangle(box(0, HORIZON, S, S), fill=GROUND + (255,))
    # The sun's reflection: three bars, shorter and dimmer going down.
    for y, half, alpha in ((676, 150, 255), (748, 96, 190), (820, 48, 120)):
        bar = mask(lambda dd: dd.rounded_rectangle(box(512 - half, y - 14, 512 + half, y + 14), radius=px(14), fill=alpha))
        art.paste(Image.new("RGBA", size, GLINT + (255,)), (0, 0), bar)

    img = Image.new("RGBA", size, (0, 0, 0, 0))
    img.paste(art, (0, 0), tile_mask)
    return img


def toolbar():
    """Half sun over a horizon line, drawn to fill the frame."""
    def draw(d):
        d.pieslice(box(512 - 290, 562 - 290, 512 + 290, 562 + 290), 180, 360, fill=255)
        d.rounded_rectangle(box(70, 668, 954, 752), radius=px(42), fill=255)
        d.rounded_rectangle(box(300, 830, 724, 914), radius=px(42), fill=255)
    img = Image.new("RGBA", (S * K, S * K), (0, 0, 0, 0))
    img.putalpha(mask(draw))
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    app = tile()
    for size in (48, 96, 128, 256, 512, 1024):
        app.resize((size, size), Image.LANCZOS).save(OUT / f"icon-{size}.png")
    bar = toolbar()
    for size in (16, 19, 32, 38, 48, 72):
        bar.resize((size, size), Image.LANCZOS).save(OUT / f"toolbar-{size}.png")

    iconset = APP / "Assets.xcassets" / "AppIcon.appiconset"
    for points in (16, 32, 128, 256, 512):
        for scale in (1, 2):
            side = points * scale
            app.resize((side, side), Image.LANCZOS).save(iconset / f"mac-icon-{points}@{scale}x.png")
    app.resize((512, 512), Image.LANCZOS).save(APP / "Resources" / "Icon.png")
    print(f"Wrote icons to {OUT} and {APP}")


if __name__ == "__main__":
    main()
