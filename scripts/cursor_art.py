"""Rasterize the air remote pointer once, when building Cage."""
from PIL import Image, ImageDraw, ImageFilter

SIZES = (64, 80, 144)
STEPS = 6


def pointer(size, phase=0):
    # Tip at 1/4, 1/4. Every state uses the exact same hotspot.
    ss = 4
    scale = size * ss / 80
    art = Image.new("RGBA", (size * ss,) * 2)
    def point(x, y):
        return round(x * scale), round(y * scale)
    def polygon(points, fill, edge=0):
        path = [point(x, y) for x, y in points]
        brush = ImageDraw.Draw(art)
        brush.polygon(path, fill)
        if edge:
            brush.line(path + path[:1], fill, round(edge*scale), joint="curve")
            for x, y in points:
                brush.ellipse((*point(x-edge/2, y-edge/2), *point(x+edge/2, y+edge/2)), fill)
    wing = [(20,20), (62,40), (44,45), (36,64)]
    ink = "#0a1426"
    polygon([(x, y+3) for x, y in wing], (0, 4, 16, 162), 7)
    art = art.filter(ImageFilter.GaussianBlur(scale*2.4))
    if phase:
        ring = Image.new("RGBA", art.size)
        brush = ImageDraw.Draw(ring)
        r = (6, 10, 14, 16, 18, 19)[phase-1]
        a = (255, 255, 232, 183, 112, 52)[phase-1]
        for k, color, width in [(1, (7,14,34,a//2), 5), (0, (255,139,52,a), 3),
                                (-1, (255,250,216,a), 1)]:
            d = r+k
            brush.ellipse((*point(20-d,20-d), *point(20+d,20+d)), outline=color, width=round(width*scale))
        art.alpha_composite(ring)
    polygon(wing, "#ffffff", 8)
    polygon(wing, ink, 5)
    polygon(wing, "#fffdf6")
    polygon([(23,24), (44,45), (36,64)], "#ff722a")
    polygon([(23,24), (44,45), (36,54)], "#ffb14e")
    polygon([(23,24), (62,40), (44,45)], "#e0edff")
    polygon([(23,24), (44,45), (38,56), (40,44)], ink)
    return art.resize((size, size), Image.Resampling.LANCZOS)


def write_header(path):
    with path.open("w") as out:
        print(f"#define PULSE_STEPS {STEPS}", file=out)
        for size in SIZES:
            print(f"static const unsigned char art_{size}[] = {{", file=out)
            for phase in range(STEPS+1):
                data = pointer(size, phase).convert("RGBa").tobytes("raw", "BGRa")
                for i in range(0, len(data), 32):
                    print(",".join(map(str, data[i:i+32])) + ",", file=out)
            print("};", file=out)
