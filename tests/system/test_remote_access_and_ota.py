"""
RLTV OS — Comprehensive Automated Test Suite for:
  Part 1: Remote Terminal Access (OpenSSH hardening, boot/install enablement, Settings controls)
  Part 2-6: Enterprise OTA Update System (all 15 required scenarios against a LIVE FastAPI OTA server,
            real Ed25519 cryptographic signing, HTTP 206 Range resumption, atomic apply, user-data
            preservation, automatic rollback on failure, manual rollback, reboot recovery,
            channel isolation, anti-downgrade, and zero private-key / zero hardcoded-IP security gates).
"""

import json
import os
import re
import socket
import subprocess
import sys
import tarfile
import threading
import time
from pathlib import Path

import pytest
import uvicorn

REPO_ROOT = Path(__file__).resolve().parents[2]
CHROOT = REPO_ROOT / "dist" / "chroot-rltv"

sys.path.insert(0, str(REPO_ROOT / "ota-server"))
sys.path.insert(0, str(REPO_ROOT / "system" / "ota"))
sys.path.insert(0, str(REPO_ROOT / "system" / "app-adapter"))

from app.crypto import compute_file_sha256, sign_manifest  # noqa: E402
from app.main import create_app  # noqa: E402
from rltv_ota_engine import RLTVOTAEngine  # noqa: E402
from rltv_remote_access import RemoteAccessManager  # noqa: E402


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _make_update_tar(dest: Path, files: dict) -> Path:
    with tarfile.open(str(dest), "w:gz") as tf:
        for rel, content in files.items():
            tmp = dest.parent / ("_tmp_" + rel.replace("/", "_"))
            tmp.write_bytes(content if isinstance(content, bytes) else content.encode("utf-8"))
            tf.add(str(tmp), arcname=rel)
            tmp.unlink()
    return dest


def _gen_ed25519_pair(tmp_dir: Path):
    priv = tmp_dir / "test-ota.key"
    pub = tmp_dir / "test-ota.pub"
    subprocess.run(["openssl", "genpkey", "-algorithm", "ED25519", "-out", str(priv)], check=True, capture_output=True)
    subprocess.run(["openssl", "pkey", "-in", str(priv), "-pubout", "-out", str(pub)], check=True, capture_output=True)
    return priv, pub


@pytest.fixture()
def live_ota_env(tmp_path):
    """Spins up a real live FastAPI OTA server on a random localhost port with fresh Ed25519 keys."""
    priv, pub = _gen_ed25519_pair(tmp_path)
    data_dir = tmp_path / "server-data"
    port = _free_port()
    base_url = f"http://127.0.0.1:{port}"
    app = create_app(data_dir=data_dir, public_base_url=base_url)

    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error")
    server = uvicorn.Server(config)
    t = threading.Thread(target=server.run, daemon=True)
    t.start()
    for _ in range(50):
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                break
        except OSError:
            time.sleep(0.05)

    cli_py = REPO_ROOT / "ota-server" / "cli" / "rltv_ota_cli.py"

    def publish_cli(pkg: Path, version: str, channel: str = "stable", arch: str = "amd64", min_ver: str = "1.0.0", notes: str = "Test release", mandatory: bool = False):
        cmd = [
            sys.executable, str(cli_py),
            "--data-dir", str(data_dir),
            "--private-key", str(priv),
            "--public-key", str(pub),
            "--public-url", base_url,
            "publish", str(pkg),
            "--version", version,
            "--channel", channel,
            "--arch", arch,
            "--min-version", min_ver,
            "--notes", notes,
        ]
        if mandatory:
            cmd.append("--mandatory")
        res = subprocess.run(cmd, capture_output=True, text=True, check=False)
        assert res.returncode == 0, res.stderr
        return json.loads(res.stdout)

    def rollback_cli(version: str, channel: str = "stable"):
        cmd = [
            sys.executable, str(cli_py),
            "--data-dir", str(data_dir),
            "--private-key", str(priv),
            "--public-key", str(pub),
            "--public-url", base_url,
            "rollback", version,
            "--channel", channel,
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, check=False)
        assert res.returncode == 0, res.stderr
        return res.stdout

    def make_engine(current_ver: str = "1.0.0", channel: str = "stable", arch: str = "amd64", server_url: str = None, min_free_override=None):
        conf = tmp_path / f"ota-{channel}-{current_ver}.conf"
        ver_file = tmp_path / "tv-root" / "etc" / "rltv" / "version"
        ver_file.parent.mkdir(parents=True, exist_ok=True)
        ver_file.write_text(current_ver + "\n", encoding="utf-8")
        conf.write_text(
            f"OTA_BASE_URL={server_url or base_url}\n"
            f"OTA_CHANNEL={channel}\n"
            f"OTA_AUTO_CHECK=true\n"
            f"OTA_PUBLIC_KEY={pub}\n"
            f"OTA_PRODUCT=RLTV OS\n"
            f"OTA_ARCH={arch}\n"
            f"OTA_VERSION_FILE={ver_file}\n",
            encoding="utf-8",
        )
        work = tmp_path / "tv-ota-work"
        eng = RLTVOTAEngine(
            config_path=conf,
            work_dir=work,
            version_file=ver_file,
            public_key_path=pub,
            apply_helper=REPO_ROOT / "system" / "scripts" / "rltv-ota-apply",
            allow_insecure_http_for_tests=True,
            min_free_bytes_override=min_free_override,
        )
        return eng, ver_file, tmp_path / "tv-root"

    yield {
        "base_url": base_url,
        "data_dir": data_dir,
        "priv": priv,
        "pub": pub,
        "publish": publish_cli,
        "rollback": rollback_cli,
        "make_engine": make_engine,
        "tmp_path": tmp_path,
    }
    server.should_exit = True
    t.join(timeout=3)


# ==============================================================================
# PART 1: REMOTE TERMINAL ACCESS (SSH) TESTS
# ==============================================================================

def test_ssh_installed_hardened_and_enabled_in_chroot_and_installer():
    """Verify OpenSSH Server is installed, hardened (no root login, pubkey enabled, port 22, rltv admin),
    enabled at boot, and re-keyed uniquely during installation."""
    sshd_cfg = (CHROOT / "etc/ssh/sshd_config.d/99-rltv-hardening.conf").read_text(encoding="utf-8")
    assert "Port 22" in sshd_cfg
    assert "PermitRootLogin no" in sshd_cfg
    assert "PubkeyAuthentication yes" in sshd_cfg
    assert "AllowUsers rltv" in sshd_cfg
    assert (CHROOT / "usr/sbin/sshd").is_file()
    assert (CHROOT / "etc/systemd/system/multi-user.target.wants/ssh.service").is_symlink()

    inst_src = (REPO_ROOT / "system/scripts/rltv-debian-installer").read_text(encoding="utf-8")
    assert "ssh-keygen -A" in inst_src
    assert "ssh.service" in inst_src


def test_remote_access_manager_reports_lan_hostname_port_tailscale_and_controls(monkeypatch, tmp_path):
    """Verify RemoteAccessManager reports accurate SSH status/command and enable/disable/restart actions."""
    cfg_dir = tmp_path / "sshd_config.d"
    cfg_dir.mkdir()
    (cfg_dir / "99-rltv-hardening.conf").write_text("Port 22\nPermitRootLogin no\n", encoding="utf-8")
    mgr = RemoteAccessManager(sshd_config_dir=cfg_dir, ssh_user="rltv")

    state = {"active": True, "enabled": True}

    def fake_run(cmd, timeout=4.0):
        class R:
            returncode = 0
            stdout = ""
            stderr = ""
        r = R()
        if cmd[:2] == ["systemctl", "is-active"]:
            r.stdout = "active\n" if state["active"] else "inactive\n"
            r.returncode = 0 if state["active"] else 3
        elif cmd[:2] == ["systemctl", "is-enabled"]:
            r.stdout = "enabled\n" if state["enabled"] else "disabled\n"
        elif cmd[:3] == ["systemctl", "disable", "--now"]:
            state["active"] = False
            state["enabled"] = False
        elif cmd[:3] == ["systemctl", "enable", "--now"]:
            state["active"] = True
            state["enabled"] = True
        elif cmd[:2] == ["systemctl", "restart"]:
            state["active"] = True
        elif cmd[:2] == ["ip", "-4"]:
            r.stdout = "2: eth0    inet 192.168.1.150/24 brd 192.168.1.255 scope global eth0\n"
        elif cmd[:2] == ["tailscale", "ip"]:
            r.stdout = "100.64.10.20\n"
        return r

    monkeypatch.setattr("rltv_remote_access._run", fake_run)
    monkeypatch.setattr("shutil.which", lambda name: f"/usr/bin/{name}")

    st = mgr.get_status()
    assert st["status"] == "Running"
    assert st["lanIp"] == "192.168.1.150"
    assert st["port"] == 22
    assert st["username"] == "rltv"
    assert st["tailscaleIp"] == "100.64.10.20"
    assert st["sshCommand"] == "ssh rltv@192.168.1.150"
    assert st["rootLoginDisabled"] is True
    assert st["pubkeyAuthEnabled"] is True

    dis = mgr.control_service("disable")
    assert dis["ok"] is True and dis["remoteAccess"]["status"] == "Stopped"

    en = mgr.control_service("enable")
    assert en["ok"] is True and en["remoteAccess"]["status"] == "Running"

    rst = mgr.control_service("restart")
    assert rst["ok"] is True and rst["remoteAccess"]["status"] == "Running"


# ==============================================================================
# PART 2-6: ENTERPRISE OTA SECURITY & END-TO-END SCENARIOS (ALL 15 CASES)
# ==============================================================================

def test_ota_security_no_private_key_in_image_and_https_hostname_only():
    """Security gates: private signing key MUST NOT exist in TV image; TV config MUST use https://rltvota.rishabhslab.in."""
    assert list(CHROOT.rglob("*signing.key*")) == [], "Private key leaked into TV chroot!"
    assert (CHROOT / "etc/rltv/ota-signing.pub").is_file()
    ota_conf = (CHROOT / "etc/rltv/ota.conf").read_text(encoding="utf-8")
    assert "OTA_BASE_URL=https://rltvota.rishabhslab.in" in ota_conf
    assert "OTA_CHANNEL=stable" in ota_conf
    assert not re.search(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", ota_conf)

    # Dedicated low-privilege rltv-ota user & enabled systemd service
    svc = (CHROOT / "etc/systemd/system/rltv-ota.service").read_text(encoding="utf-8")
    assert "User=rltv-ota" in svc
    assert (CHROOT / "etc/systemd/system/multi-user.target.wants/rltv-ota.service").is_symlink()

    # Non-HTTPS production URL must be rejected by engine
    eng = RLTVOTAEngine(
        config_path=CHROOT / "etc/rltv/ota.conf",
        work_dir=Path("/tmp/rltv-test-https-only"),
        public_key_path=CHROOT / "etc/rltv/ota-signing.pub",
        allow_insecure_http_for_tests=False,
    )
    with pytest.raises(ValueError, match="non-HTTPS"):
        eng._validate_url_scheme("http://rltvota.rishabhslab.in/api/v1/ota/stable/manifest.json")


def test_ota_no_update_available_and_server_unavailable(live_ota_env):
    """Covers: (1) No update available (404 / same version) and (14) Server unavailable."""
    eng, _, _ = live_ota_env["make_engine"](current_ver="1.0.0", channel="stable")
    res_empty = eng.check_for_updates()
    assert res_empty["ok"] is True
    assert res_empty["ota"]["status"] == "up_to_date"
    assert res_empty["ota"]["updateAvailable"] is False

    # Server unavailable (dead port)
    dead_port = _free_port()
    eng_off, _, _ = live_ota_env["make_engine"](current_ver="1.0.0", server_url=f"http://127.0.0.1:{dead_port}")
    res_off = eng_off.check_for_updates()
    assert res_off["ok"] is False
    assert res_off["ota"]["serverStatus"] == "offline"


def test_ota_full_lifecycle_interrupted_resume_atomic_install_preserve_userdata_and_rollback(live_ota_env):
    """Covers: (2) New update available, (3) Manifest parsing, (4) Interrupted download,
    (5) HTTP 206 download resumption, (12) Successful atomic staged install preserving user data,
    (15) Reboot recovery of downloaded package & version, and (13) Client + server rollback."""
    tmp = live_ota_env["tmp_path"]
    pkg = _make_update_tar(
        tmp / "rltv-os-1.2.0-amd64.tar.gz",
        {
            "opt/rltv/launcher/release.txt": "RLTV OS 1.2.0 payload\n",
            "opt/rltv/launcher/blob.bin": os.urandom(120_000),
            "opt/rltv/system/new-feature.txt": "OTA delivered feature\n",
        },
    )
    manifest = live_ota_env["publish"](pkg, version="1.2.0", channel="stable", notes="Improved playback & OTA")
    assert manifest["latest_version"] == "1.2.0"
    assert manifest["signature"]

    eng, ver_file, tv_root = live_ota_env["make_engine"](current_ver="1.0.0", channel="stable")
    # Seed existing OS file + protected user data (streaming auth profile, SSH keys, Wi-Fi config)
    existing_os = tv_root / "opt/rltv/launcher/release.txt"
    existing_os.parent.mkdir(parents=True, exist_ok=True)
    existing_os.write_text("RLTV OS 1.0.0 original\n", encoding="utf-8")

    yt_cookies = tv_root / "home/rltv/.config/rltv-profiles/youtube/Default/Cookies"
    yt_cookies.parent.mkdir(parents=True, exist_ok=True)
    yt_cookies.write_bytes(b"SQLite format 3\x00USER_YT_AUTH_DATA")
    ssh_keys = tv_root / "home/rltv/.ssh/authorized_keys"
    ssh_keys.parent.mkdir(parents=True, exist_ok=True)
    ssh_keys.write_text("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITEST test@example.invalid\n", encoding="utf-8")

    # Check for updates -> Update Available
    chk = eng.check_for_updates()
    assert chk["ok"] is True
    assert chk["ota"]["status"] == "update_available"
    assert chk["ota"]["latestVersion"] == "1.2.0"
    assert "Improved playback" in chk["ota"]["releaseNotes"]

    # Interrupted download (stops at 1024 bytes)
    dl_part = eng.download_update(max_bytes_for_test_interrupt=1024)
    assert dl_part["ok"] is False
    assert dl_part.get("interrupted") is True
    assert dl_part["downloadedBytes"] == 1024

    # Simulate reboot mid-download: instantiate brand new engine from same work_dir & resume via HTTP 206!
    eng_rebooted = RLTVOTAEngine(
        config_path=eng.config_path,
        work_dir=eng.work_dir,
        version_file=ver_file,
        public_key_path=live_ota_env["pub"],
        apply_helper=REPO_ROOT / "system" / "scripts" / "rltv-ota-apply",
        allow_insecure_http_for_tests=True,
    )
    dl_full = eng_rebooted.download_update()
    assert dl_full["ok"] is True
    assert dl_full["ota"]["downloaded"] is True
    assert dl_full["ota"]["downloadProgress"] == 100

    # Simulate reboot after download completes: verified file survives!
    eng_post_dl = RLTVOTAEngine(
        config_path=eng.config_path,
        work_dir=eng.work_dir,
        version_file=ver_file,
        public_key_path=live_ota_env["pub"],
        apply_helper=REPO_ROOT / "system" / "scripts" / "rltv-ota-apply",
        allow_insecure_http_for_tests=True,
    )
    assert eng_post_dl.get_status()["downloaded"] is True

    # Atomic staged installation into tv_root
    inst = eng_post_dl.install_update(target_root=tv_root)
    assert inst["ok"] is True
    assert inst["ota"]["status"] == "restart_required"
    assert ver_file.read_text(encoding="utf-8").strip() == "1.2.0"
    assert "RLTV OS 1.2.0 payload" in existing_os.read_text(encoding="utf-8")
    assert (tv_root / "opt/rltv/system/new-feature.txt").is_file()
    # User data, YouTube Cookies, and SSH authorized_keys MUST be completely untouched!
    assert yt_cookies.read_bytes() == b"SQLite format 3\x00USER_YT_AUTH_DATA"
    assert "ssh-ed25519" in ssh_keys.read_text(encoding="utf-8")

    # Client-side rollback back to v1.0.0
    rb = eng_post_dl.rollback_last_update(version="1.0.0", target_root=tv_root)
    assert rb["ok"] is True
    assert ver_file.read_text(encoding="utf-8").strip() == "1.0.0"
    assert existing_os.read_text(encoding="utf-8") == "RLTV OS 1.0.0 original\n"
    assert not (tv_root / "opt/rltv/system/new-feature.txt").exists()

    # Server-side CLI rollback test
    pkg13 = _make_update_tar(tmp / "rltv-os-1.3.0-amd64.tar.gz", {"opt/rltv/launcher/release.txt": "1.3.0\n"})
    live_ota_env["publish"](pkg13, version="1.3.0", channel="stable")
    live_ota_env["rollback"]("1.2.0", channel="stable")
    chk_after_rb = eng_post_dl.check_for_updates()
    assert chk_after_rb["ok"] is True
    assert chk_after_rb["ota"]["latestVersion"] == "1.2.0"


def test_ota_rejects_bad_checksum_bad_signature_wrong_arch_downgrade_unsupported_path_and_low_space(live_ota_env):
    """Covers: (6) Incorrect checksum, (7) Invalid signature, (8) Wrong architecture,
    (9) Unsupported upgrade path & downgrade attack, (10) Insufficient disk space, and channel isolation."""
    tmp = live_ota_env["tmp_path"]
    pkg = _make_update_tar(tmp / "rltv-os-1.2.0-amd64.tar.gz", {"opt/rltv/x.txt": "hello"})
    manifest = live_ota_env["publish"](pkg, version="1.2.0", channel="stable", min_ver="1.1.0", arch="amd64")

    # (9a) Unsupported upgrade path (1.0.0 < min_ver 1.1.0)
    eng_old, _, _ = live_ota_env["make_engine"](current_ver="1.0.0", channel="stable")
    res_min = eng_old.check_for_updates()
    assert res_min["ok"] is False
    assert "minimum_supported_version" in res_min["message"]

    # (9b) Downgrade attack (current 1.5.0 > target 1.2.0)
    eng_new, _, _ = live_ota_env["make_engine"](current_ver="1.5.0", channel="stable")
    res_dg = eng_new.check_for_updates()
    assert res_dg["ok"] is False
    assert "Downgrade blocked" in res_dg["message"]

    # (8) Wrong architecture (device is arm64, package is amd64)
    eng_arm, _, _ = live_ota_env["make_engine"](current_ver="1.1.0", channel="stable", arch="arm64")
    res_arch = eng_arm.check_for_updates()
    assert res_arch["ok"] is False
    assert "Architecture mismatch" in res_arch["message"]

    # (7) Invalid Ed25519 signature (even with valid SHA-256!)
    eng_ok, _, _ = live_ota_env["make_engine"](current_ver="1.1.0", channel="stable")
    forged = dict(manifest)
    forged["signature"] = "AAAA" + manifest["signature"][4:]
    ok_sig, reason_sig = eng_ok.validate_manifest(forged, "stable")
    assert ok_sig is False
    assert "Ed25519 signature" in reason_sig

    # Cross-channel rejection (stable manifest presented on beta channel)
    ok_ch, reason_ch = eng_ok.validate_manifest(manifest, "beta")
    assert ok_ch is False
    assert "Cross-channel" in reason_ch

    # (10) Insufficient disk space
    eng_full_disk, _, _ = live_ota_env["make_engine"](current_ver="1.1.0", channel="stable", min_free_override=10**18)
    assert eng_full_disk.check_for_updates()["ok"] is True
    res_space = eng_full_disk.download_update()
    assert res_space["ok"] is False
    assert "Insufficient disk space" in res_space["message"]

    # (6) Incorrect SHA-256 checksum detected on download
    # Tamper server-stored package file after signing so downloaded bytes mismatch signed sha256
    server_pkg = live_ota_env["data_dir"] / "releases" / "stable" / "1.2.0" / "rltv-os-1.2.0-amd64.tar.gz"
    server_pkg.write_bytes(server_pkg.read_bytes() + b"CORRUPTED")
    assert eng_ok.check_for_updates()["ok"] is True
    res_sha = eng_ok.download_update()
    assert res_sha["ok"] is False
    assert "SHA-256 checksum mismatch" in res_sha["message"]


def test_ota_failed_installation_auto_rolls_back_and_blocks_protected_paths(live_ota_env):
    """Covers: (11) Failed installation triggers automatic atomic rollback leaving original system untouched,
    and packages attempting to overwrite /home or /etc/ssh are strictly rejected."""
    tmp = live_ota_env["tmp_path"]

    # 11a. Mid-install failure triggers automatic rollback!
    bad_pkg = _make_update_tar(
        tmp / "rltv-os-1.2.1-amd64.tar.gz",
        {
            "opt/rltv/app.txt": "NEW BROKEN CONTENT\n",
            ".rltv-fail-install": "trigger rollback",
        },
    )
    live_ota_env["publish"](bad_pkg, version="1.2.1", channel="beta")
    eng, ver_file, tv_root = live_ota_env["make_engine"](current_ver="1.0.0", channel="beta")
    orig = tv_root / "opt/rltv/app.txt"
    orig.parent.mkdir(parents=True, exist_ok=True)
    orig.write_text("GOOD ORIGINAL 1.0.0\n", encoding="utf-8")

    assert eng.check_for_updates()["ok"] is True
    assert eng.download_update()["ok"] is True
    res_fail = eng.install_update(target_root=tv_root)
    assert res_fail["ok"] is False
    assert res_fail["ota"]["status"] == "failed"
    # Verify automatic rollback restored original file & version!
    assert orig.read_text(encoding="utf-8") == "GOOD ORIGINAL 1.0.0\n"
    assert ver_file.read_text(encoding="utf-8").strip() == "1.0.0"

    # 11b. Package trying to overwrite /home/rltv or /etc/ssh is strictly blocked before touching disk
    evil_pkg = _make_update_tar(
        tmp / "rltv-os-1.2.2-amd64.tar.gz",
        {"home/rltv/.ssh/authorized_keys": "evil-key"},
    )
    live_ota_env["publish"](evil_pkg, version="1.2.2", channel="development")
    eng_dev, _, tv_root2 = live_ota_env["make_engine"](current_ver="1.0.0", channel="development")
    eng_dev.set_config(channel="development")
    assert eng_dev.check_for_updates()["ok"] is True
    assert eng_dev.download_update()["ok"] is True
    res_evil = eng_dev.install_update(target_root=tv_root2)
    assert res_evil["ok"] is False
    assert "protected" in res_evil["message"].lower()


def test_progress_read_is_independent_of_transfer_and_switch_clears_release(tmp_path):
    engine = RLTVOTAEngine(work_dir=tmp_path)
    engine.state.update(status="downloading", downloadProgress=37, downloadedBytes=3700,
                        totalBytes=10000, releaseName="Stable build", releaseNotes="Old notes",
                        releaseDate="2026-12-18", latestVersion="2.0.0", updateAvailable=True,
                        lastCheckedAt="2026-12-18T08:00:00Z")
    result = []
    with engine._lock:
        engine._save_state()
        reader = threading.Thread(target=lambda: result.append(engine.get_status()))
        reader.start()
        reader.join(timeout=1)
        assert result and result[0]["downloadProgress"] == 37
    engine.state.update(status="failed")
    selected = engine.set_config(channel="beta")["ota"]
    assert selected["channel"] == "beta" and selected["status"] == "idle"
    assert not any(selected[k] for k in ("releaseName", "releaseNotes", "releaseDate",
                                       "latestVersion", "downloadedBytes", "totalBytes", "lastCheckedAt"))
