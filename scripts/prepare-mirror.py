#!/usr/bin/env python3
"""Build an application-private UxPlay and GStreamer runtime on Debian 13 amd64."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
VERSION = "1.73.7"
SOURCE = "65feb8732de666a7161a9e562aa603a7f5fe0ebb890c2a30c5e1a9c85c76309f"
CACHE = DIST / "mirror-downloads"
LOCK = ROOT / "scripts/mirror.lock"
SCALE = ROOT / "scripts/mirror-scale.h"
PAIRING = ROOT / "scripts/mirror-pairing.h"
CLOCK = ROOT / "scripts/mirror-clock.h"
PLUGINS = """coreelements app libav playback autodetect videoparsersbad
    audioconvert audioresample audioparsers volume level pulseaudio
    videoconvertscale videofilter videocrop typefindfunctions waylandsink va""".split()


def get(filename, url, digest):
    path = CACHE / filename
    if not path.exists():
        with urlopen(url, timeout=90) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(filename)
        path.write_bytes(data)
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Bad checksum for {path}")
    return path


def replace(path, old, new):
    s = path.read_text()
    if s.count(old) != 1:
        raise ValueError(f"Unexpected UxPlay source in {path}")
    path.write_text(s.replace(old, new))


def compile_receiver(tmp, dest):
    source = get(f"UxPlay-v{VERSION}.tar.gz",
                 f"https://codeload.github.com/FDH2/UxPlay/tar.gz/refs/tags/v{VERSION}", SOURCE)
    with tarfile.open(source) as archive:
        archive.extractall(tmp, filter="data")
    root = tmp / f"UxPlay-{VERSION}"
    # Forward the original DNS-SD TXT bytes and PIN over a private socket.
    # A stock RLTV image has no system Avahi daemon. Never print or persist PINs.
    dns = root / "lib/dnssd.c"
    replace(dns, '#include "dnssdint.h"', '''#include "dnssdint.h"
#include <sys/socket.h>
#include <stdlib.h>
static DNSServiceErrorType tv_register(DNSServiceRef *ref, DNSServiceFlags flags,
        uint32_t index, const char *name, const char *type, const char *domain,
        const char *host, uint16_t port, uint16_t size, const void *txt,
        DNSServiceRegisterReply cb, void *context) {
    const char *fd = getenv("RLTV_UI_FD");
    if (!fd) return -1;
    struct iovec parts[] = {
        {(void*)type, strlen(type)+1}, {(void*)name, strlen(name)+1},
        {&port, sizeof(port)}, {(void*)txt, size}
    };
    struct msghdr msg = {.msg_iov = parts, .msg_iovlen = 4};
    *ref = NULL;
    return sendmsg(atoi(fd), &msg, MSG_NOSIGNAL) < 0 ? -1 : 0;
}''')
    replace(dns, 'dnssd->DNSServiceRegister = &DNSServiceRegister;',
            'dnssd->DNSServiceRegister = &tv_register;')
    cpp = root / "uxplay.cpp"
    # Replace UxPlay's fixed offset and retry loop together. Sender timing
    # resets and both media callbacks must use the same synchronized state.
    shutil.copy2(CLOCK, root / CLOCK.name)
    source_text = cpp.read_text()
    audio = source_text.index("        if (!remote_clock_offset)")
    audio_end = source_text.index("        switch (data->ct)", audio)
    video = source_text.index("        if (!remote_clock_offset)", audio_end)
    video_end = source_text.index("    }\n}", video)
    replace(cpp, source_text[audio:audio_end], '''        if (data->ct == 8 || data->ct == 4)
            data->ntp_time_remote = tv_clock.audio(data->rtp_time, data->ntp_time_remote, get_local_time());
''')
    replace(cpp, source_text[video:video_end], '''        uint64_t pts = tv_clock.video(data->ntp_time_remote, get_local_time());
        video_renderer_render_buffer(data->data, &data->data_len, &data->nal_count, &pts);
''')
    replace(cpp, 'static uint64_t remote_clock_offset = 0;',
            '#include "mirror-clock.h"\nstatic MirrorClock tv_clock;')
    if cpp.read_text().count("remote_clock_offset") != 4:
        raise ValueError("Unexpected UxPlay clock resets")
    cpp.write_text(cpp.read_text().replace("remote_clock_offset = 0;", "tv_clock.reset();"))
    replace(cpp, '#include "lib/dnssd.h"', '''#include "lib/dnssd.h"
#include <sys/prctl.h>
#include <stdlib.h>
// Never leave the receiver running if the TV closes or kills the UI.
__attribute__((constructor)) static void tv_parent_guard() {
    if (prctl(PR_SET_PDEATHSIG, SIGKILL) != 0 || getppid() == 1) _exit(1);
}''')
    # Use Apple's first-use pairing flow on both profiles. UxPlay treats
    # 10000+n as fixed, so retries use the same secret for this process only.
    replace(dns, '"sf", 3, "0x8c"', '"sf", 4, "0x8c"')
    # A second, unconditional write would replace the selected flags with 0x4.
    replace(dns, '\n    dnssd->TXTRecordSetValue(&dnssd->raop_record, "sf", strlen(RAOP_SF), RAOP_SF);', '')
    replace(cpp, '        } else if (arg == "-pw") {', '''        } else if (arg == "-tv-code") {
            setup_legacy_pairing = true;
            pin_pw = 1;
            pin = 11000 + arc4random_uniform(9000);
        } else if (arg == "-pw") {''')
    replace(cpp, '    if (start_dnssd(server_hw_addr, server_name)) {',
            '''    if (pin_pw == 1 && pin > 9999) {
        char digits[5];
        snprintf(digits, sizeof(digits), "%04u", (unsigned)(pin % 10000));
        tv_event(digits, 4);
    }
    if (start_dnssd(server_hw_addr, server_name)) {''')

    shutil.copy2(PAIRING, root / PAIRING.name)
    def section(path, start, end, content):
        source = path.read_text()
        first = source.index(start)
        replace(path, source[first:source.index(end, first)], content)

    section(cpp, 'extern "C" void register_client(', '/* control  callbacks',
            '#include "mirror-pairing.h"\n')
    section(cpp, '                /*32 bytes pk', '                clients ++;',
            '''                if (line.size() != 44 || line.back() != '=' ||
                    line.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=")
                    != std::string::npos || clients >= 8) continue;
                registered_keys.push_back(line);
''')
    raop = root / "lib/raop.c"
    replace(raop, '    bool authenticated;', '''    bool authenticated;
    bool pin_challenge, pin_proven;
    char verifying_key[45];''')
    replace(raop, '    unsigned char auth_fail_count;', '''    unsigned char auth_fail_count;
    bool pin_used;''')
    handlers = root / "lib/raop_handlers.h"
    replace(handlers, '#include <ctype.h>', '#include <ctype.h>\n#include <sys/socket.h>')
    replace(handlers, '    /* process the pair-setup-pin request */', '''    if (!raop->use_pin || raop->pin_used || raop->auth_fail_count >= MAX_PW_ATTEMPTS)
        goto authentication_failed;
    /* process the pair-setup-pin request */''')
    pairing = root / "lib/pairing.c"
    replace(pairing, '    srp_verifier_verify_session(verifier, proof, &M2);',
            '    if (!verifier) return -1;\n    srp_verifier_verify_session(verifier, proof, &M2);')
    # Upstream rejects a randomly generated salt/verifier with a leading
    # zero byte. Retry that local setup error before asking the client again.
    replace(pairing, '        return -3;\n    }\n\n    memcpy(session->srp->salt',
            '        free(srp_s); free(srp_v);\n        return -3;\n    }\n\n    memcpy(session->srp->salt')
    section(handlers, '        int ret = srp_new_user(', '        plist_mem_free(user);',
            '''        conn->pin_proven = conn->pin_challenge = false;
        int ret = -3;
        for (int i = 0; i < 4 && ret == -3; i++)
            ret = srp_new_user(conn->session, raop->pairing, user, pin, &salt, &len_salt, &pk, &len_pk);
''')
    replace(handlers, '        plist_t res_salt_node =', '''        conn->pin_challenge = true;
        plist_t res_salt_node =''')
    replace(handlers, '        if (client_proof_len != sizeof(proof)) {',
            '''        if (!conn->pin_challenge || !client_pk_len || client_pk_len > SRP_PK_SIZE ||
                (client_proof_len != 20 && client_proof_len != sizeof(proof))) {
            free(client_pk);
            free(client_proof);
            plist_free(req_root_node);''')
    replace(handlers, '        memcpy(proof, client_proof, sizeof(proof));',
            '        memcpy(proof, client_proof, client_proof_len);')
    replace(handlers, '        int ret = srp_validate_proof(', '''        conn->pin_challenge = false;
        int ret = srp_validate_proof(''')
    replace(handlers, '            logger_log(raop->logger, LOGGER_ERR, "Client Authentication Failure (client proof not validated)");',
            '''            if (++raop->auth_fail_count >= MAX_PW_ATTEMPTS) {
                const char *fd = getenv("RLTV_UI_FD");
                if (fd) send(atoi(fd), "locked", 6, MSG_NOSIGNAL | MSG_DONTWAIT);
            }''')
    replace(handlers, '        plist_t res_proof_node =', '''        conn->pin_proven = true;
        plist_t res_proof_node =''')
    replace(handlers, '        memcpy(epk, client_epk, ED25519_KEY_SIZE);',
            '''        if (!conn->pin_proven || client_epk_len != sizeof(epk) || client_authtag_len != sizeof(authtag)) {
            free(client_epk);
            free(client_authtag);
            plist_free(req_root_node);
            goto authentication_failed;
        }
        conn->pin_proven = false;
        memcpy(epk, client_epk, ED25519_KEY_SIZE);''')
    replace(handlers, '        if (ret < 0) {\n            logger_log(raop->logger, LOGGER_ERR, "pair-pin-setup (step 3)',
            '        if (ret != ED25519_KEY_SIZE) {\n            logger_log(raop->logger, LOGGER_ERR, "pair-pin-setup (step 3)')
    replace(handlers, '        plist_t res_epk_node =', '''        char *user = NULL, *pk = NULL;
        get_pairing_session_client_data(conn->session, &user, &pk);
        raop->callbacks.register_client(raop->callbacks.cls, NULL, pk, NULL);
        free(pk);
        raop->pin_used = true;
        plist_t res_epk_node =''')
    # Check the exact key on every handshake, including after plain pair-setup.
    # A key lookup alone cannot authorize SETUP. Wait for signature verification.
    section(handlers, '    bool register_check =', '    unsigned char public_key[X25519_KEY_SIZE];',
            '''    if (pairing_session_check_handshake_status(conn->session))
        pairing_session_set_setup_status(conn->session);
''')
    section(handlers, '        /* We can fall through these errors', '        if (pairing_session_handshake(',
            '''        conn->authenticated = false;
        conn->verifying_key[0] = 0;
        char *pk64 = NULL;
        ed25519_pk_to_base64(data + 4 + X25519_KEY_SIZE, &pk64);
        if (!raop->callbacks.check_register(raop->callbacks.cls, pk64)) {
            free(pk64);
            http_response_init(response, "RTSP/1.0", 470, "Pairing Required");
            return;
        }
        memcpy(conn->verifying_key, pk64, sizeof(conn->verifying_key));
        free(pk64);
''')
    section(handlers, '        if (register_check) {', '        *response_data = calloc', '')
    replace(handlers, '        if (pairing_session_finish(conn->session, data + 4)) {',
            '''        if (!conn->verifying_key[0] || pairing_session_finish(conn->session, data + 4)) {''')
    replace(handlers, '        logger_log(raop->logger, LOGGER_DEBUG, "pair-verify: signature is verified");',
            '''        conn->authenticated = true;
        raop->pin_used = true;
        raop->callbacks.register_client(raop->callbacks.cls, NULL, conn->verifying_key, "verified");
        conn->verifying_key[0] = 0;''')
    replace(handlers, '    const char *dacp_id = NULL;', '''    if (!conn->authenticated) {
        http_response_init(response, "RTSP/1.0", 470, "Pairing Required");
        return;
    }
    const char *dacp_id = NULL;''')
    section(handlers, '        if (admit_client && deviceID && name && raop->callbacks.register_client)',
            '        plist_mem_free(deviceID);', '')
    replace(cpp, 'extern "C" void display_pin(void *cls, char *pin) {', '''#include <sys/socket.h>
static void tv_event(const char *data, size_t length) {
    const char *fd = getenv("RLTV_UI_FD");
    if (fd) send(atoi(fd), data, length, MSG_NOSIGNAL | MSG_DONTWAIT);
}
extern "C" void display_pin(void *cls, char *pin) {
    tv_event(pin, 4);
    return;''')
    replace(cpp, 'extern "C" int video_set_codec(void *cls, video_codec_t codec) {',
            'static void tv_event(const char *, size_t);\n'
            'extern "C" int video_set_codec(void *cls, video_codec_t codec) {\n    tv_event("stream", 6);')
    # A negotiated audio track does not imply a video stream. Only pass
    # state transitions to the UI, never client identifiers or media.
    replace(cpp, '    if (open_connections == 0) {',
            '    if (open_connections == 0) {\n        tv_event("idle", 4);')
    replace(cpp, '    LOGI("ct=%d spf=%d usingScreen=',
            '    tv_event(*usingScreen ? "screen" : "audio", *usingScreen ? 6 : 5);\n'
            '    LOGI("ct=%d spf=%d usingScreen=')
    request = 'extern "C" void report_client_request(void *cls, char *deviceid, char * model, char *name, bool * admit) {'
    replace(cpp, request, request + '''
    if (model && (!strncmp(model, "iPhone", 6) || !strncmp(model, "iPod", 4)))
        tv_event("phone", 5);
    tv_event("paired", 6);''')
    # The audio-only ALAC pipeline keeps its original output settings.
    audio_renderer = root / "renderers/audio_renderer.c"
    # Apple AudioToolbox also emits these AAC-ELD headers for 480-sample
    # stereo packets. The original allowlist silently loses those pictures'
    # audio. Keep the original checks for other formats.
    replace(audio_renderer, "        case 0x8c:", """        case 0x84:
        case 0x85:
        case 0x86:
        case 0x8c:""")
    replace(audio_renderer, '        logger_log(logger, LOGGER_ERR, "*** ERROR invalid  audio',
            '        gst_buffer_unref(buffer);\n        logger_log(logger, LOGGER_ERR, "*** ERROR invalid  audio')
    sink = "            g_string_append (launch, audiosink);"
    replace(audio_renderer, sink, """            if ((i == 1 || i == 3) && !strncmp(audiosink, "pulsesink ", 10))
                g_string_append(launch, "pulsesink buffer-time=30000 latency-time=5000 processing-deadline=10000000");
            else
                g_string_append(launch, audiosink);""")
    renderer = root / "renderers/video_renderer.c"
    shutil.copy2(SCALE, renderer.parent / SCALE.name)
    replace(renderer, '#include "video_renderer.h"', '''#include "video_renderer.h"
#include "mirror-scale.h"
#include <sys/socket.h>
#include <stdlib.h>
static GstPadProbeReturn tv_frame(GstPad *pad, GstPadProbeInfo *info, gpointer user) {
    const char *fd = getenv("RLTV_UI_FD");
    if (fd) send(atoi(fd), "frame", 5, MSG_NOSIGNAL | MSG_DONTWAIT);
    return GST_PAD_PROBE_REMOVE;
}''')
    # One-shot notification when the first decoded frame reaches Wayland.
    replace(renderer, '            g_assert(renderer_type[i]->appsrc);', '''            g_assert(renderer_type[i]->appsrc);
            tv_install_scaling(renderer_type[i]->pipeline);
            gchar *sink_name = g_strdup_printf("%s_%s", videosink, renderer_type[i]->codec);
            GstElement *sink = gst_bin_get_by_name(GST_BIN(renderer_type[i]->pipeline), sink_name);
            g_free(sink_name);
            if (sink) {
                GstPad *pad = gst_element_get_static_pad(sink, "sink");
                if (pad) {
                    gst_pad_add_probe(pad, GST_PAD_PROBE_TYPE_BUFFER, tv_frame, NULL, NULL);
                    gst_object_unref(pad);
                }
                gst_object_unref(sink);
            }''')
    subprocess.run(["cmake", "-S", ".", "-B", "build", "-DCMAKE_BUILD_TYPE=Release",
                    "-DNO_X11_DEPS=ON", "-DNO_MARCH_NATIVE=ON"], cwd=root, check=True)
    subprocess.run(["cmake", "--build", "build", "-j", "4"], cwd=root, check=True)
    shutil.copy2(root / "build/uxplay", dest / "uxplay")
    # Include upstream sources, licenses and the exact integration/build recipe.
    for file in (source, root / "LICENSE", LOCK, SCALE, CLOCK, PAIRING, Path(__file__)):
        shutil.copy2(file, dest / "source" / file.name)


def assemble(tmp, dest):
    usr = tmp / "runtime/usr"
    for line in LOCK.read_text().splitlines():
        digest, rel = line.split()
        pkg = get(Path(rel).name, "https://deb.debian.org/" + rel, digest)
        subprocess.run(["dpkg-deb", "-x", pkg, usr.parent], check=True)
    libs = usr / "lib/x86_64-linux-gnu"
    for item in libs.glob("*.so.*"):
        if item.is_symlink() and item.name.split(".")[-1].isdigit():
            shutil.copyfile(item, dest / "lib" / item.name)
    for plugin in PLUGINS:
        name = f"libgst{plugin}.so"
        shutil.copyfile(libs / "gstreamer-1.0" / name, dest / "plugins" / name)
    for item in (usr / "lib/python3/dist-packages").iterdir():
        if item.name in ("zeroconf", "ifaddr", "gi"):
            shutil.copytree(item, dest / "python" / item.name)
    shutil.copytree(libs / "girepository-1.0", dest / "types")
    for item in (usr / "share/doc").glob("*/copyright"):
        shutil.copyfile(item, dest / "licenses" / item.parent.name)
    # Some packages ship the SONAME file directly without a symlink.
    for item in libs.glob("*.so.*"):
        if not item.is_symlink() and item.name.count(".") == 2:
            shutil.copyfile(item, dest / "lib" / item.name)


def main():
    if os.uname().machine != "x86_64":
        raise SystemExit("Build on Debian 13 amd64")
    CACHE.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=DIST) as work:
        tmp = Path(work)
        dest = tmp / "receiver"
        for name in ("source", "lib", "plugins", "licenses"):
            (dest / name).mkdir(parents=True)
        assemble(tmp, dest)
        compile_receiver(tmp, dest)
        final = DIST / "mirror-runtime"
        if final.exists():
            shutil.rmtree(final)
        dest.rename(final)


if __name__ == "__main__":
    main()
