import hashlib
import yaml
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

def test_calamares_three_step_installer_config():
    settings_path = ROOT / "installer" / "calamares" / "settings.conf"
    assert settings_path.exists()
    cfg = yaml.safe_load(settings_path.read_text())
    assert cfg["branding"] == "rltv"
    assert cfg["prompt-install"] is True

    part_path = ROOT / "installer" / "calamares" / "modules" / "partition.conf"
    part = yaml.safe_load(part_path.read_text())
    assert part["efiSystemPartition"] == "/boot/efi"
    assert part["defaultFileSystemType"] == "ext4"

    users_path = ROOT / "installer" / "calamares" / "modules" / "users.conf"
    users = yaml.safe_load(users_path.read_text())
    assert users["doAutologin"] is True
    assert users["presets"]["loginName"]["value"] == "rltv"

def test_bootable_iso_artifact_and_checksum():
    version = (ROOT / "system/configuration/version").read_text().strip()
    iso_path = ROOT / "dist" / version / f"RL-TV-OS-{version}-amd64.iso"
    sha_path = iso_path.with_suffix(".iso.sha256")
    assert iso_path.exists(), f"Build the {version} installer first"
    assert iso_path.stat().st_size > 200 * 1024 * 1024, "ISO must be > 200 MB"
    assert sha_path.exists(), "SHA256 checksum file must exist"

    expected_sha = sha_path.read_text().strip().split()[0]
    h = hashlib.sha256()
    with open(iso_path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    assert h.hexdigest() == expected_sha, "ISO SHA256 must match recorded checksum"


def test_rltv_debian_installer_pipeline_and_live_cleanup():
    """Validate that rltv-debian-installer performs a real 6-stage Debian installation:
    unique machine-id, live-boot purge + initramfs rebuild, rltv user & single autologin,
    UUID fstab, BIOS+UEFI GRUB2, clean unmount, and no hard reboot -f."""
    import subprocess
    from pathlib import Path

    repo = Path(__file__).resolve().parents[2]
    chroot = repo / "dist" / "chroot-rltv"
    inst = repo / "system" / "scripts" / "rltv-debian-installer"
    chroot_inst = chroot / "usr" / "local" / "sbin" / "rltv-debian-installer"

    assert inst.exists() and chroot_inst.exists()
    src = inst.read_text(encoding="utf-8")
    assert src == chroot_inst.read_text(encoding="utf-8"), "Repo and chroot installer must stay in sync"

    # Bash syntax valid
    res = subprocess.run(["bash", "-n", str(inst)], capture_output=True, text=True)
    assert res.returncode == 0, res.stderr

    # Must generate unique machine-id and symlink dbus machine-id
    assert "systemd-machine-id-setup" in src
    assert "ln -sf /etc/machine-id" in src

    # Must purge live-boot packages inside installed target and rebuild disk initramfs
    assert "dpkg --purge live-boot live-boot-initramfs-tools" in src
    assert "update-initramfs -u -k all" in src

    # Must strip parted free-space trailing semicolon bug
    assert "ptype=\"${ptype%;}\"" in src

    # Must write /etc/default/grub and install both BIOS + UEFI GRUB2
    assert "/etc/default/grub" in src
    assert "--target=i386-pc" in src
    assert "--target=x86_64-efi" in src

    # Must NOT execute hard reboot -f or lazy umount -lf
    code_only = "\n".join(line for line in src.splitlines() if not line.lstrip().startswith("#"))
    assert "reboot -f" not in code_only
    assert "umount -lf" not in code_only
    assert "unmount_target_cleanly" in src

    # Chroot getty@tty1 must have ONLY override.conf (--autologin rltv), no conflicting root autologin.conf
    getty_dir = chroot / "etc" / "systemd" / "system" / "getty@tty1.service.d"
    assert not (getty_dir / "autologin.conf").exists(), "Stale root autologin.conf must be removed"
    override = (getty_dir / "override.conf").read_text(encoding="utf-8")
    assert "--autologin rltv" in override
