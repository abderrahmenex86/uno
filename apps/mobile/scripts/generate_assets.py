#!/usr/bin/env python3
"""Generate the Paper & Ink app icon, adaptive icon, and splash artwork.

Deterministic and re-runnable: draws everything from tokens + the bundled
Archivo Black TTF with Pillow (dev-time only; not a runtime dependency).
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

MOBILE_ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = MOBILE_ROOT / "assets"
FONT_PATH = (
    MOBILE_ROOT
    / "node_modules"
    / "@expo-google-fonts"
    / "archivo-black"
    / "400Regular"
    / "ArchivoBlack_400Regular.ttf"
)

SIZE = 1024
PAPER = (245, 239, 226)
INK = (23, 23, 23)
CREAM = (242, 235, 221)
YELLOW = (255, 199, 31)
DOT_ALPHA = 20  # ~8% ink
GRID = 9


def load_font(size: int) -> ImageFont.FreeTypeFont:
    if not FONT_PATH.exists():
        raise FileNotFoundError(
            f"Missing Archivo Black font at {FONT_PATH}; run pnpm install first."
        )
    return ImageFont.truetype(str(FONT_PATH), size)


def make_wordmark(
    target_width: int, color: tuple[int, int, int] = INK
) -> Image.Image:
    """Render 'UNO' in Archivo Black, cropped to ink and scaled to target width."""
    font = load_font(420)
    scratch = Image.new("RGBA", (2600, 1400), (0, 0, 0, 0))
    draw = ImageDraw.Draw(scratch)
    draw.text((80, 80), "UNO", font=font, fill=(*color, 255))
    bbox = scratch.getbbox()
    if bbox is None:
        raise RuntimeError("Failed to render UNO wordmark")
    cropped = scratch.crop(bbox)
    ratio = target_width / cropped.width
    height = max(1, round(cropped.height * ratio))
    return cropped.resize((target_width, height), Image.Resampling.LANCZOS)


def make_swipe(width: int, height: int, angle: float = -4.0) -> Image.Image:
    """Yellow highlighter swipe with a slight tilt, cropped to its pixels."""
    pad = 64
    layer = Image.new("RGBA", (width + pad * 2, height + pad * 2), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    draw.rounded_rectangle(
        (pad, pad, pad + width, pad + height),
        radius=max(1, height // 2),
        fill=(*YELLOW, 255),
    )
    rotated = layer.rotate(
        angle,
        resample=Image.Resampling.BICUBIC,
        expand=True,
    )
    bbox = rotated.getbbox()
    if bbox is None:
        raise RuntimeError("Failed to render yellow swipe")
    return rotated.crop(bbox)


def make_dot_grid() -> Image.Image:
    layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    ink_dot = (*INK, DOT_ALPHA)
    for y in range(0, SIZE + GRID, GRID):
        for x in range(0, SIZE + GRID, GRID):
            draw.ellipse((x - 1, y - 1, x + 1, y + 1), fill=ink_dot)
    return layer


def compose(
    *,
    wordmark_width: int,
    with_paper: bool,
    rgb: bool,
    wordmark_color: tuple[int, int, int] = INK,
) -> Image.Image:
    base = Image.new(
        "RGBA",
        (SIZE, SIZE),
        (*PAPER, 255) if with_paper else (0, 0, 0, 0),
    )
    if with_paper:
        base = Image.alpha_composite(base, make_dot_grid())

    wordmark = make_wordmark(wordmark_width, wordmark_color)
    wx = (SIZE - wordmark.width) // 2
    wy = (SIZE - wordmark.height) // 2

    swipe_width = int(wordmark.width * 1.05)
    swipe_height = max(48, int(wordmark.height * 0.5))
    swipe = make_swipe(swipe_width, swipe_height, angle=-4.0)
    sx = (SIZE - swipe.width) // 2
    sy = wy + int(wordmark.height * 0.7) - swipe.height // 2

    art = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    art.alpha_composite(swipe, (max(0, sx), max(0, sy)))
    art.alpha_composite(wordmark, (wx, wy))
    composed = Image.alpha_composite(base, art)
    return composed.convert("RGB") if rgb else composed


def verify(path: Path, mode: str) -> None:
    with Image.open(path) as image:
        if image.size != (SIZE, SIZE):
            raise AssertionError(f"{path.name}: expected {SIZE}x{SIZE}, got {image.size}")
        if image.mode != mode:
            raise AssertionError(f"{path.name}: expected {mode}, got {image.mode}")
        print(f"{path.name}: {image.size[0]}x{image.size[1]} {image.mode}")


def main() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)

    outputs: list[tuple[str, Image.Image, str]] = [
        (
            "icon.png",
            compose(wordmark_width=666, with_paper=True, rgb=True),
            "RGB",
        ),
        (
            "adaptive-icon.png",
            compose(wordmark_width=540, with_paper=False, rgb=False),
            "RGBA",
        ),
        (
            "splash-icon.png",
            compose(wordmark_width=680, with_paper=False, rgb=False),
            "RGBA",
        ),
        (
            "splash-icon-dark.png",
            compose(
                wordmark_width=680,
                with_paper=False,
                rgb=False,
                wordmark_color=CREAM,
            ),
            "RGBA",
        ),
    ]

    for name, image, mode in outputs:
        path = ASSETS_DIR / name
        image.save(path, format="PNG", optimize=True)
        verify(path, mode)


if __name__ == "__main__":
    main()
