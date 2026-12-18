"""On-demand mirroring. Discovery and PINs live only in this TV session."""
import ipaddress
import json
import os
from pathlib import Path
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / "runtime"
TYPES = {b"_airplay._tcp", b"_raop._tcp"}


def profile_dir(mobile):
    return Path.home() / ".local/share/rltv/mirror" / ("mobile" if mobile else "mac")


def prepare_profile(mobile, forget=False):
    """Only run after the previous worker has stopped writing this profile."""
    folder = profile_dir(mobile)
    folder.mkdir(parents=True, mode=0o700, exist_ok=True)
    folder.chmod(0o700)
    if forget:
        for item in ("devices", "devices.tmp", "receiver.pem", "address"):
            (folder / item).unlink(missing_ok=True)
    if not (folder / "address").exists():
        (folder / "address").write_bytes(os.urandom(5))


def identity(mobile=False):
    # Changing both the receiver key and ID prevents use of stale Apple
    # credentials after forgetting devices or upgrading from password mode.
    suffix = (profile_dir(mobile) / "address").read_bytes()
    if len(suffix) != 5:
        raise ValueError("Invalid receiver address")
    addr = b"\x02" + suffix
    return "RLTV " + addr[-2:].hex().upper(), addr.hex(":")


def lan_addresses():
    import ifaddr
    addresses = []
    for adapter in ifaddr.get_adapters():
        if adapter.name.startswith(("docker", "br-", "lxcbr", "veth", "tun", "tap", "wg", "tailscale")):
            continue
        for item in adapter.ips:
            if item.is_IPv4:
                ip = ipaddress.ip_address(item.ip)
                if not (ip.is_loopback or ip.is_link_local or ip.is_unspecified):
                    addresses.append(str(ip))
    return sorted(set(addresses))


def service(packet, name, mac):
    kind, instance, rest = packet.split(b"\0", 2)
    if kind not in TYPES or len(rest) < 3:
        raise ValueError("Missing discovery record")
    expected = name if kind == b"_airplay._tcp" else mac.replace(":", "").upper() + "@" + name
    if instance.decode().lower() != expected.lower():
        raise ValueError("Unexpected receiver name")
    port, = struct.unpack("!H", rest[:2])
    if not port:
        raise ValueError("Missing port")
    return kind.decode() + ".local.", instance.decode(), port, rest[2:]


def advertise(records, addresses, mac):
    from zeroconf import Zeroconf, ServiceInfo, IPVersion
    zc = Zeroconf(interfaces=addresses, ip_version=IPVersion.V4Only)
    try:
        for kind, label, port, txt in records.values():
            info = ServiceInfo(kind, label + "." + kind, port=port, properties=txt,
                               parsed_addresses=addresses, server="rltv-" + mac.replace(":", "") + ".local.")
            zc.register_service(info)
        return zc
    except Exception:
        zc.close()
        raise


def command(name, mac, mobile=False):
    # Drop only decoded pictures under load. The H.264 / HEVC decoder
    # needs every reference frame, even when the display falls behind.
    convert = ("queue leaky=downstream max-size-buffers=10 max-size-bytes=0 max-size-time=0 ! "
               "videoconvert n-threads=2 ! video/x-raw,format=BGRx")
    if mobile:
        convert += " ! identity name=tv_scale"
    # Schedule against the shared clock, but don't let PulseAudio's default
    # skew correction insert or remove chunks of the continuous AAC stream.
    args = [str(RUNTIME / "uxplay"), "-n", name, "-nh", "-m", mac,
            "-s", "1920x1080@60", "-fps", "60", "-vsync", "0",
            "-vs", "waylandsink processing-deadline=60000000 max-lateness=-1 qos=false",
            "-as", "pulsesink slave-method=none buffer-time=80000 latency-time=10000 processing-deadline=10000000",
            "-nofreeze", "-reset", "5", "-srgb", "no",
            "-vd", "avdec_h264 thread-type=slice max-threads=4", "-vc", convert]
    folder = profile_dir(mobile)
    args.extend(["-tv-code", "-key", str(folder / "receiver.pem"), "-reg", str(folder / "devices")])
    return args + (["-h265"] if mobile else [])


class Picture:
    """Session preference shared by GTK and the receiver worker."""
    def __init__(self):
        self.output = (1920, 1080)
        self.choice = None
        self.phone = False

    @property
    def mode(self):
        return self.choice or ("fit" if self.phone else "fill")

    def message(self):
        width, height = self.output
        return f"size {width} {height} {int(self.mode == 'fill')}"


class Connection:
    """Audio may arrive either side of video setup. Never regress a playing session."""
    def __init__(self, update):
        self.update = update
        self.state = ""
        self.deadline = None
        self.video = False
        self.sound = False

    def event(self, packet, now):
        if packet == b"idle":
            # Apple devices may close the discovery/PIN socket while the
            # code dialog is open, then pair on a second connection.
            if self.state in ("code", "accepted"):
                return
            self.state, self.deadline = "ready", None
            self.video = self.sound = False
            self.update("ready", "")
        elif len(packet) == 4 and packet.isdigit():
            self.state, self.deadline = "code", now + 120
            self.video = self.sound = False
            self.update("code", packet.decode("ascii"))
        elif packet == b"accepted" and self.state == "code":
            # Pairing can finish on a different socket from video SETUP.
            # Hide the consumed code, keeping the pending key alive briefly.
            self.state, self.deadline = "accepted", now + 30
            self.update("connecting", "")
        elif packet == b"frame":
            self.state, self.deadline = "playing", None
            self.update("playing", "")
        elif packet in (b"paired", b"audio", b"screen", b"stream") and self.state != "playing":
            self.video |= packet in (b"screen", b"stream")
            self.sound |= packet in (b"audio", b"screen")
            if self.state != "connecting":
                if self.state != "accepted":
                    self.update("connecting", "")
                self.state, self.deadline = "connecting", now + 10

    def tick(self, now):
        if self.deadline is not None and now >= self.deadline:
            self.deadline = None
            if self.state == "code":
                self.state = "retry"
            else:
                self.state = "audio" if self.sound and not self.video else "no_video"
            self.update(self.state, "")


def run_receiver(stop, update, mobile=False, picture=None):
    """Run in a worker so startup, mDNS and network changes never block the D-pad."""
    while not stop.is_set():
        if not run_session(stop, update, mobile, picture):
            break
        # Terminate the old receiver before advertising a new code.
        update("starting", "")


def run_session(stop, update, mobile, picture=None):
    picture = picture or Picture()
    picture.phone = False
    name, mac = identity(mobile)
    connection = Connection(update)
    pin = None
    with tempfile.TemporaryDirectory(prefix="rltv-air-") as home:
        events, child = socket.socketpair(socket.AF_UNIX, socket.SOCK_SEQPACKET)
        with events, child:
            env = dict(os.environ, HOME=home, XDG_CONFIG_HOME=home, UXPLAYRC=os.devnull,
                       RLTV_UI_FD=str(child.fileno()), GST_PLUGIN_SYSTEM_PATH_1_0=str(RUNTIME / "plugins"),
                       GST_PLUGIN_PATH_1_0="", GST_REGISTRY_FORK="no", GST_REGISTRY_1_0=home + "/gst.bin")
            sent = picture.message()
            if mobile:
                env["RLTV_PICTURE"] = sent
            events.settimeout(.35)
            proc = None
            discovery = None
            records = {}
            addresses = []
            try:
                proc = subprocess.Popen(command(name, mac, mobile), env=env, pass_fds=[child.fileno()],
                                        umask=0o077, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                        stderr=subprocess.DEVNULL)
                child.close()
                ticks = 0
                while not stop.is_set():
                    if mobile and picture.message() != sent:
                        sent = picture.message()
                        events.send(sent.encode("ascii"))
                    try:
                        packet = events.recv(8192)
                    except socket.timeout:
                        if proc.poll() is not None:
                            raise RuntimeError("Receiver exited")
                        packet = None
                    if packet == b"":
                        raise RuntimeError("Receiver closed")
                    if packet and packet.startswith(b"_"):
                        info = service(packet, name, mac)
                        records[info[0]] = info
                        ticks = 0
                    elif mobile and packet == b"phone":
                        picture.phone = True
                    elif packet == b"unsaved":
                        print("Screen Mirroring could not save pairing", file=sys.stderr)
                    elif packet == b"locked":
                        update("locked", "")
                        return False
                    elif packet and len(packet) == 4 and packet.isdigit():
                        if pin is not None and pin != packet:
                            raise RuntimeError("Inconsistent pairing code")
                        pin = packet
                    elif packet == b"idle":
                        if connection.state not in ("", "code", "accepted"):
                            return True  # Paired device disconnected. Retire this code.
                    elif packet:
                        connection.event(packet, time.monotonic())
                    if (connection.state in ("code", "accepted") and
                            time.monotonic() >= connection.deadline):
                        return True
                    connection.tick(time.monotonic())
                    if len(records) == 2 and ticks % 9 == 0:
                        current = lan_addresses()
                        if current != addresses or ticks == 0:
                            if discovery:
                                return True  # Do not reuse a code across networks.
                            addresses = current
                            if current:
                                if pin is None:
                                    raise RuntimeError("Receiver did not supply a code")
                                discovery = advertise(records, current, mac)
                                connection.event(pin, time.monotonic())
                            else:
                                update("offline", "")
                    ticks += 1
                    if ticks > 45 and len(records) != 2:
                        raise RuntimeError("Receiver startup timed out")
            finally:
                if proc is not None and proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(timeout=2)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait()
                if discovery:
                    discovery.close()


class PairingMenu:
    choices = ("cancel", "refresh", "forget")

    def __init__(self):
        self.selected = None

    def press(self, key):
        if self.selected is None:
            if key == "OK":
                self.selected = "cancel"
        elif key in ("LEFT", "RIGHT"):
            i = self.choices.index(self.selected)
            self.selected = self.choices[max(0, min(i + (1 if key == "RIGHT" else -1), 2))]
        elif key == "OK":
            action, self.selected = self.selected, None
            return action


def main():
    # Keep bundled bindings and plugins out of the launcher and system Python.
    sys.path.insert(0, str(RUNTIME / "python"))
    sys.path.insert(0, str(ROOT))
    import gi
    gi.require_version("Gtk", "3.0")
    gi.require_version("Gdk", "3.0")
    from gi.repository import Gtk, GLib, Gdk
    from screen import layout

    window = Gtk.Window(title="RLTV Screen Mirroring")
    window.fullscreen()
    window.set_decorated(False)
    picture, render = layout(Gtk, Gdk)
    sizing = Picture()
    def allocated(widget, rect):
        if 160 <= rect.width <= 16384 and 90 <= rect.height <= 16384:
            sizing.output = (rect.width, rect.height)
    window.connect("size-allocate", allocated)
    view = Gtk.EventBox()
    view.add(picture)
    window.add(view)
    window.connect("delete-event", lambda *_: Gtk.main_quit())
    mobile, state, current_code = False, "starting", ""
    stop = threading.Event()
    worker = None
    menu = PairingMenu()

    def display_event(payload):
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as client:
                client.setblocking(False)
                client.sendto(json.dumps(payload).encode(),
                              "/run/rltv/display-events.sock")
        except OSError:
            pass  # Standalone Cage can still choose the size before pairing.

    def announce_size():
        display_event({"type": "MIRROR_SIZE", "mode": sizing.mode if mobile else "off"})

    def show(session, status, code=""):
        nonlocal state, current_code
        if session is stop and not session.is_set():
            if status != "code" or code != current_code:
                menu.selected = None
            state, current_code = status, code
            announce_size()
            name = "RLTV" if state in ("starting", "error") else identity(mobile)[0]
            render(name, status, code, mobile, sizing.mode, menu.selected)
        return False

    def work(session, profile, previous, forget):
        if previous:
            previous.join()  # Withdraw old records before publishing the new name.
        if session.is_set():
            return
        def update(status, pin):
            GLib.idle_add(show, session, status, pin)
        try:
            prepare_profile(profile, forget)
            run_receiver(session, update, profile, sizing)
        except Exception as error:
            print("Screen Mirroring unavailable:", type(error).__name__, file=sys.stderr)
            update("error", "")

    def start(profile, forget=False):
        nonlocal mobile, stop, worker
        stop.set()
        mobile, stop = profile, threading.Event()
        show(stop, "starting")
        worker = threading.Thread(target=work, args=(stop, mobile, worker, forget))
        worker.start()

    def select(key):
        if state not in ("starting", "playing") and key in ("LEFT", "RIGHT", "UP", "DOWN", "OK"):
            display_event({"type": "MENU_SOUND", "click": key == "OK"})
        if state == "code" and (menu.selected or key == "OK"):
            action = menu.press(key)
            if action in ("refresh", "forget"):
                start(mobile, forget=action == "forget")
            else:
                show(stop, state, current_code)
            return
        if mobile and key in ("FILL", "FIT", "UP", "DOWN"):
            sizing.choice = "fill" if key in ("FILL", "UP") else "fit"
            if state == "playing":
                announce_size()
            else:
                show(stop, state, current_code)
            return
        if state in ("starting", "playing"):
            return
        if key == "OK":
            if state in ("error", "retry", "no_video", "audio", "locked"):
                start(mobile)
            elif state in ("ready", "offline"):
                start(not mobile)
        elif key in ("LEFT", "RIGHT") and (key == "RIGHT") != mobile:
            start(key == "RIGHT")

    def pressed(_, event):
        if event.keyval in (Gdk.KEY_Escape, Gdk.KEY_BackSpace, Gdk.KEY_Back, Gdk.KEY_Home):
            Gtk.main_quit()
            return True
        key = {Gdk.KEY_Left: "LEFT", Gdk.KEY_Right: "RIGHT", Gdk.KEY_Return: "OK",
               Gdk.KEY_Up: "UP", Gdk.KEY_Down: "DOWN",
               Gdk.KEY_KP_Enter: "OK", Gdk.KEY_space: "OK"}.get(event.keyval)
        if key:
            select(key)
            return True
        return False

    def clicked(widget, event):
        if event.button != 1:
            return
        w, h = widget.get_allocated_width(), widget.get_allocated_height()
        scale = min(w/1920, h/1080)
        x, y = (event.x-w/2)/scale+960, (event.y-h/2)/scale+540
        if menu.selected:
            if 783 <= y <= 879 and 989 <= x < 1853:
                choice = menu.choices[int((x - 989) // 288)]
                # Require a separate confirmation click for destructive actions.
                if choice == "forget" and menu.selected != choice:
                    menu.selected = choice
                    show(stop, state, current_code)
                else:
                    menu.selected = choice
                    select("OK")
            else:
                menu.selected = None
                show(stop, state, current_code)
        elif 194 <= y <= 288 and 120 <= x <= 795:
            select("LEFT" if x < 374 else "RIGHT")
        elif mobile and 949 <= y <= 1040 and 664 <= x <= 1220:
            select("UP" if x < 936 else "DOWN")
        elif 120 <= x <= 900 and 785 <= y <= 915 and state in ("error", "retry", "no_video", "audio", "locked"):
            select("OK")
        elif state == "code" and 1120 <= x <= 1720 and 790 <= y <= 880:
            select("OK")

    view.connect("button-press-event", clicked)
    window.connect("key-press-event", pressed)
    for sig in (signal.SIGTERM, signal.SIGINT):
        GLib.unix_signal_add(GLib.PRIORITY_HIGH, sig, Gtk.main_quit)

    remote = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
    path = Path("/run/rltv/mirror.sock")
    def event_ready(*_):
        try:
            select(remote.recv(16).decode("ascii", errors="ignore"))
        except BlockingIOError:
            pass
        return True
    try:
        path.unlink(missing_ok=True)
        remote.bind(str(path))
        path.chmod(0o600)
        remote.setblocking(False)
        GLib.io_add_watch(remote.fileno(), GLib.PRIORITY_DEFAULT, GLib.IO_IN, event_ready)
    except OSError:
        remote.close()  # Local keyboard and pointer remain usable.
    window.show_all()
    start(False)
    try:
        Gtk.main()
    finally:
        if remote.fileno() >= 0:
            remote.close()
            path.unlink(missing_ok=True)
        stop.set()
        worker.join()
        window.destroy()


if __name__ == "__main__":
    main()
