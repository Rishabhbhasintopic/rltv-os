from pathlib import Path
import sys

from PIL import Image, ImageChops
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from cursor_art import pointer, SIZES, STEPS


@pytest.mark.parametrize("size", SIZES)
def test_cursor_hotspot_contrast_and_pulse(size):
    normal = pointer(size)
    tip = (size//4, size//4)
    assert normal.getpixel(tip)[3] > 245
    assert normal.getpixel((0, 0))[3] == 0
    # White rim on dark scenes, navy keyline on bright scenes.
    for value in (0, 255):
        bg = Image.new("RGB", normal.size, (value,)*3)
        combined = bg.copy()
        combined.paste(normal, mask=normal.getchannel("A"))
        delta = ImageChops.difference(bg, combined).convert("L")
        assert sum(delta.histogram()[155:]) >= size**2 * .025
    for phase in range(1, STEPS+1):
        press = pointer(size, phase)
        assert press.size == normal.size and press.getpixel(tip) == normal.getpixel(tip)
        assert press.tobytes() != normal.tobytes()
        assert len(press.convert("RGBa").tobytes("raw", "BGRa")) == size*size*4
