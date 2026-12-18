"""The waiting screen is local to the Wayland session, including the pairing code."""
from functools import lru_cache
from math import exp
from PIL import Image, ImageDraw, ImageFont

INK = "#f5f8ff"
MUTED = "#a9bdd3"
GOLD = "#ffbc82"


@lru_cache(maxsize=18)
def font(size, bold=False):
    return ImageFont.truetype("DejaVuSans" + ("-Bold" if bold else "") + ".ttf", size)


@lru_cache(maxsize=1)
def backdrop():
    im = Image.new("RGB", (240, 135))
    for y in range(135):
        for x in range(240):
            light = exp(-((x - 189) / 69) ** 2 - ((y - 50) / 69) ** 2)
            cyan = exp(-((x - 135) / 56) ** 2 - ((y - 100) / 56) ** 2)
            im.putpixel((x, y), (int(7 + 23*light), int(14 + 42*light + 26*cyan), int(27 + 91*light + 22*cyan)))
    return im.resize((1920, 1080), Image.Resampling.BICUBIC)


def frame(name, state, pin="", mobile=False, mode="fill", selection=None):
    im = backdrop().copy()
    draw = ImageDraw.Draw(im, "RGBA")
    def label(x, y, text, size, color=INK, bold=False, anchor="lm"):
        draw.text((x, y), text, fill=color, font=font(size, bold), anchor=anchor)
    draw.polygon([(121, 90), (121, 137), (163, 113)], GOLD)
    label(181, 113, "RLTV", 36, bold=True)
    label(326, 113, " /   Screen Mirroring", 31, MUTED)
    statuses = {"starting": "Starting receiver", "ready": "Ready to connect",
                "offline": "No network", "code": "Ready to connect",
                "error": "Receiver unavailable", "locked": "New code required",
                "connecting": "Starting video", "playing": "Connected", "retry": "Pair again",
                "no_video": "Waiting for video", "audio": "Receiving audio"}
    status = statuses[state]
    dot = "#73f2c5" if state in ("ready", "code", "playing") else GOLD
    x = 1770 - int(font(28).getlength(status))
    draw.ellipse((x-36, 104, x-18, 122), dot)
    label(x, 113, status, 28)
    for is_phone, title, left, right in [(False, "Mac", 120, 362), (True, "iPhone  /  iPad", 386, 795)]:
        active = is_phone == mobile
        draw.rounded_rectangle((left,194,right,288),47,INK if active else (88,144,200,44),
                               INK if active else (167,212,255,92),width=2)
        label((left+right)//2,240,title,34,"#0c192f" if active else MUTED,True,"mm")
    label(123, 382, "Share your screen", 75, bold=True)
    label(125, 467, "Connect both devices to the same network.", 32, MUTED)
    steps = [("Open Control Center", "Swipe down from the top right." if mobile else "Click the switches in your Mac’s menu bar."),
             ("Choose Screen Mirroring", "Look for two overlapping rectangles."),
             ("Select " + name, "Enter the code if asked.")]
    problems = {
        "offline": ("Check your connection", "Connect the TV to Wi-Fi or Ethernet.", "The receiver will start automatically."),
        "error": ("Receiver unavailable", "Check the TV’s network connection.", "Press OK to restart the receiver."),
        "audio": ("Audio is connected", "No screen video has arrived yet.", "Stop sharing, then press OK to reconnect."),
        "no_video": ("Video hasn’t started", "Stop mirroring on your device.", "Press OK and try sharing the Home Screen."),
        "retry": ("Pair again", "Cancel the prompt on your device.", "Press OK to request a new connection."),
        "locked": ("Too many attempts", "Cancel the prompt on your device.", "Press OK for a new code, then reconnect."),
        "connecting": ("Pairing complete", "Waiting for the first video frame…", ""),
        "playing": ("Connected", "Your device is sharing its screen.", ""),
    }
    if state in problems:
        title, line1, line2 = problems[state]
        label(122, 607, title, 48, bold=True)
        label(125, 700, line1, 33, MUTED)
        label(125, 761, line2, 33, MUTED)
        if state in ("error", "retry", "audio", "no_video", "locked"):
            draw.rounded_rectangle((122,817,515,899),41,GOLD)
            label(317,856,"OK    Try again",32,"#101c33",True,"mm")
    else:
        for i, (title, sub) in enumerate(steps):
            y = 575 + 125*i
            draw.ellipse((125, y-27, 186, y+34), fill=(255,255,255,22), outline=(255,255,255,64), width=2)
            label(156, y+3, str(i+1), 28, GOLD, True, "mm")
            label(218, y, title, 37, bold=True)
            label(220, y+55, sub, 29, MUTED)
    if state == "code":
        label(1420, 368, "FIRST CONNECTION  ·  AIRPLAY CODE", 29, GOLD, True, "mm")
        for i, digit in enumerate(pin):
            x = 1150 + i*180
            draw.rounded_rectangle((x-79, 441, x+79, 658), 32, (255,255,255,26), (255,255,255,80), width=2)
            label(x, 544, digit, 129, INK, True, "mm")
        label(1420, 735, name, 43, bold=True, anchor="mm")
        if selection:
            for i, (key, text) in enumerate((("cancel", "Cancel"), ("refresh", "New code"), ("forget", "Forget all"))):
                x = 1133 + i*288
                active = selection == key
                draw.rounded_rectangle((x-135,795,x+135,871),38,GOLD if active else (255,255,255,24))
                label(x,832,text,28,"#101c33" if active else INK,True,"mm")
            if selection == "forget":
                group = "iPhones and iPads" if mobile else "Macs"
                label(1420,904,"OK to forget all " + group + " and change the TV name",24,GOLD,anchor="mm")
        else:
            draw.rounded_rectangle((1160,795,1680,871),38,(255,255,255,24),(255,255,255,80),width=2)
            label(1420,832,"OK    Pairing options",28,GOLD,True,"mm")
            label(1420,904,"Remembers up to 8 devices in this mode",25,MUTED,anchor="mm")
    else:
        for r in (265, 333, 395):
            draw.ellipse((1420-r, 535-r, 1420+r, 535+r), outline=(125,206,255,25), width=2)
        draw.rounded_rectangle((1200, 315, 1710, 627), 26, "#0c182e", "#b0d8ff", 7)
        draw.line((1455,628,1455,659), fill="#b0d8ff", width=8)
        draw.rounded_rectangle((1378,655,1532,664), 4, "#b0d8ff")
        if mobile:
            draw.rounded_rectangle((1090, 423, 1267, 721), 31, "#101e37", INK, 7)
            draw.rounded_rectangle((1149,441,1208,453), 6, INK)
            draw.rounded_rectangle((1123,546,1195,595), 8, "#101e37", GOLD, 5)
            draw.rounded_rectangle((1157,569,1229,618), 8, "#101e37", GOLD, 5)
            draw.rounded_rectangle((1412,429,1503,492), 11, "#0c182e", GOLD, 6)
            draw.rounded_rectangle((1452,461,1543,524), 11, "#0c182e", GOLD, 6)
        else:
            draw.rounded_rectangle((1085, 494, 1364, 681), 17, "#101e37", INK, 6)
            draw.rounded_rectangle((1053, 675, 1396, 691), 7, INK)
            for r in (38, 67, 96):
                draw.arc((1290-r, 561-r, 1290+r, 561+r), 270, 360, GOLD, 8)
            draw.ellipse((1277,548,1303,574), GOLD)
        label(1420, 793, name, 59, bold=True, anchor="mm")
    draw.line((122,938,1798,938), fill=(255,255,255,42), width=2)
    label(124, 993, "←   →", 30, GOLD, True)
    label(247, 993, "Choose device", 27, MUTED)
    if mobile:
        label(501, 993, "iPad size", 27, MUTED)
        for x, value, title in ((664, "fill", "↑   Stretch"), (944, "fit", "↓   Fit screen")):
            selected = mode == value
            draw.rounded_rectangle((x,955,x+270,1031),38,GOLD if selected else (255,255,255,24))
            label(x+135,992,title,27,"#101c33" if selected else INK,True,"mm")
        label(1797,993,"Menu to resize while sharing",27,MUTED,anchor="rm")
    else:
        label(538, 993, "Home", 27, GOLD, True)
        label(646, 993, "Exit", 27, MUTED)
        label(1797, 993, "Visible only while Screen Mirroring is open", 27, MUTED, anchor="rm")
    return im


def layout(Gtk, Gdk):
    from gi.repository import GdkPixbuf, GLib
    picture = Gtk.Image()
    gscreen = Gdk.Screen.get_default()
    width, height = gscreen.get_width(), gscreen.get_height()
    scale = min(width/1920, height/1080)
    def render(name, state, pin, mobile, mode="fill", selection=None):
        im = frame(name, state, pin, mobile, mode, selection)
        if scale != 1:
            im = im.resize((round(scale*1920), round(scale*1080)), Image.Resampling.LANCZOS)
        data = GLib.Bytes.new(im.tobytes())
        pixels = GdkPixbuf.Pixbuf.new_from_bytes(data, GdkPixbuf.Colorspace.RGB, False,
                                                8, im.width, im.height, im.width*3)
        picture.set_from_pixbuf(pixels)
        return False
    return picture, render
