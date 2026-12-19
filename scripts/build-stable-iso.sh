#!/usr/bin/env bash
# Build a standalone BIOS/UEFI installer from a checksum-pinned Debian live base.
# Use a clean checkout after build-launcher.sh and build-beta-ota.py.
set -euo pipefail
umask 022
repo="$(cd "$(dirname "$0")/.." && pwd)"
version="$(cat "$repo/system/configuration/version")"
[[ $EUID = 0 && $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
base=$(realpath "${1:?Supply the pinned 1.5.0-r2 or original 1.3.0 amd64 ISO}")
out="$repo/dist/$version"
# Installer revisions do not change the installed OS version or OTA channel.
image_version="$version"
if [[ "$version" == 1.5.0 ]]; then image_version="$version-r2"; fi
name="RL-TV-OS-$image_version-amd64.iso"
package="rltv-os-$version-amd64.tar.gz"
test ! -e "$out/$name"
case "$(sha256sum "$base" | cut -d" " -f1)" in
    871dd120e72e3a8a24e0265e75a1d70cb9bb2a0b5dc39c8107fad874074401d2) r2=yes ;;
    1dc1de3fcc20e6af43e520729e6daad67b5d532b6a8aac1fc5a7d89d7838b54d) r2=no ;;
    *) echo "Unknown base ISO" >&2; exit 1 ;;
esac
(cd "$out"; sha256sum -c "$package.sha256")
build=$(mktemp -d /var/tmp/rltv-iso.XXXXXXXX)
trap 'rm -rf -- "$build"' EXIT
root="$build/root"
disc="$build/disc"
mkdir -p "$disc"/{boot/grub,live}
if [[ $r2 = yes ]]; then
    xorriso -osirrox on -indev "$base" -extract /boot/grub "$disc/boot/grub" \
        -extract /efi.img "$disc/efi.img" -extract /efi "$disc/efi" -extract /.disk "$disc/.disk"
fi
xorriso -osirrox on -indev "$base" \
    -extract /boot/vmlinuz "$disc/boot/vmlinuz" \
    -extract /boot/initrd.img "$disc/boot/initrd.img" \
    -extract /live/filesystem.squashfs "$build/base.squashfs"
unsquashfs -no-progress -d "$root" "$build/base.squashfs"

# The base supplies Debian, kernel, firmware, media dependencies and service
# enablement. Always replace the complete project tree with this release.
rm -rf "$root/opt/rltv" "$root/etc/systemd/system/rltv-waydroid.service"
# Presets can re-enable disabled units on first boot. Remove the base's
# lab-only packages inside the offline tree so they cannot start on a TV.
if [[ $r2 = no ]]; then
    dpkg --root="$root" --no-triggers --purge rinix-{installer,isolation-services,netd,drivers,fsd,core,ipc}
    chroot "$root" /sbin/ldconfig
    rm -f "$root/etc/systemd/system/multi-user.target.wants/rinixd.service"
    # This pair is installed outside dpkg and writes diagnostics over tty1.
    rm -f "$root/usr/bin/rinix-boot-telemetry" "$root/usr/lib/systemd/system/rinix-boot-telemetry.service"
    # Discard the service user's copied profile and separately licensed DRM module.
    rm -rf "$root/tmp/rinix" "$root/var/lib/rltv/ota/.kodi" "$root/usr/lib/chromium/WidevineCdm"
    rm -f "$root"/{home/rltv,root}/.local/lib/libwidevinecdm.so
fi
"$repo/scripts/configure-system.sh" "$build/overlay"
chown -R root:root "$build/overlay"
chmod -R a+rX,go-w "$build/overlay"
chmod 440 "$build/overlay/etc/sudoers.d/rltv-ota"
cp -af "$build/overlay/." "$root/"
cp "$root/etc/rltv/os-release" "$root/etc/os-release"
cp -a "$root/etc/skel/.kodi/userdata/." "$root/home/rltv/.kodi/userdata/"
chown -R 1001:1001 "$root/home/rltv/.kodi"
chmod -R a+rX,go-w "$root/opt/rltv" "$root/etc/rltv" "$root/etc/skel/.kodi"
chmod 755 "$root"/opt/rltv/system/{scripts/*,wayland/rltv-session.sh}
chmod 755 "$root"/usr/local/{bin/rltv-{launch-app,app-supervisor,watchdog},sbin/rltv-*}
chmod 644 "$root"/etc/systemd/system/rltv-*.service "$root"/etc/systemd/system/getty@tty1.service.d/override.conf
rm -f "$root/etc/systemd/system/getty@tty1.service.d/autologin.conf"
# Include the actual OTA runtime in the installation image, excluding only
# OTA-specific migration files and masks for already retired services.
tar -xzf "$out/$package" -C "$root" --exclude='*/retire_legacy.py' --exclude='*waydroid*' --exclude='*/15-retire-legacy.conf'
cmp "$root/etc/rltv/ota-signing.pub" "$repo/system/configuration/ota-signing.pub"
grep -qx 'OTA_CHANNEL=stable' "$root/etc/rltv/ota.conf"
grep -q -- '--autologin rltv' "$root/etc/systemd/system/getty@tty1.service.d/override.conf"

# No inherited account passwords, network state, SSH keys or machine identity.
rm -rf "$root/root/.ssh" "$root/home/rinix" "$root/home/rltv/.ssh" "$root/var/log/journal/"*
rm -f "$root/etc/systemd/system/serial-getty@ttyS0.service.d/autologin.conf"
sed -i '/^rinix[[:space:]]/d' "$root/etc/sudoers.d/99-rltv-kiosk"
rm -f "$root"/etc/{subuid-,subgid-,passwd-,group-,shadow-,gshadow-,sudoers.d/rinix,ssh/ssh_host_*,machine-id} \
    "$root"/var/lib/{dbus/machine-id,systemd/random-seed,NetworkManager/secret_key} \
    "$root"/etc/NetworkManager/system-connections/* "$root"/var/backups/{passwd,shadow,group,gshadow}.bak
sed -i -E '/^rinix:/d; s/^(root|rltv):[^:]*:/\1:!:/' "$root/etc/shadow"
sed -i '/^rinix:/d' "$root"/etc/{passwd,group,gshadow,subuid,subgid}
for db in "$root"/etc/{group,gshadow}; do
    sed -i -E 's/([:,])rinix,/\1/g;s/,rinix$//;s/:rinix$/:/' "$db"
done
echo uninitialized > "$root/etc/machine-id"
ln -sfn /etc/machine-id "$root/var/lib/dbus/machine-id"
rm -f "$root/etc/resolv.conf"
touch "$root/etc/resolv.conf"
rm -f "$root"/usr/share/doc/python3-aiohttp/examples/server.{key,crt}
find "$root/var/log" -type f -exec truncate -s0 {} +
find "$root/var/cache/apt/archives" -name '*.deb' -delete
if find "$root" \( -iname '*waydroid*' -o -iname '*widevinecdm*' -o -name 'rinix*' -o -name '*.apk' -o -name '*.key' -o -name 'ssh_host_*_key' -o -name 'authorized_keys' \) -print -quit | grep -q .; then
    echo "Unexpected private key or retired runtime in staging" >&2
    exit 1
fi
awk -F: '$2 !~ /^[!*]/ {exit 1}' "$root/etc/shadow"
test -s "$root/opt/rltv/system/scripts/rltv-install-confirm.py"
if [[ $(uname -m) == x86_64 ]]; then
    chroot "$root" /usr/bin/python3 -IB -c 'import curses, evdev'
else
    test -f "$root/usr/lib/python3/dist-packages/evdev/__init__.py"
    test -x "$root/usr/bin/python3"
fi
test -x "$root/opt/rltv/system/mirror/runtime/uxplay"
test -x "$root/opt/rltv/system/jellyfin/player/bin/jellyfinmediaplayer"
test -x "$root/opt/rltv/system/wayland/rltv-cage"
cat > "$disc/boot/grub/grub.cfg" <<CFG
set default=0
set timeout=6
insmod all_video
insmod gfxterm
insmod part_gpt
insmod part_msdos
set menu_color_normal=white/black
set menu_color_highlight=black/white
menuentry "RLTV OS $version - Try live" {
    linux /boot/vmlinuz boot=live components quiet rltv.mode=live username=rltv hostname=rltv-os console=ttyS0,115200 console=tty0
    initrd /boot/initrd.img
}
menuentry "Install RLTV OS $image_version - choose a disk and confirm" {
    linux /boot/vmlinuz boot=live components quiet rltv.mode=installer username=rltv hostname=rltv-os console=ttyS0,115200 console=tty0
    initrd /boot/initrd.img
}
menuentry "RLTV OS $version - HDMI compatibility (1280x720)" {
    linux /boot/vmlinuz boot=live components quiet rltv.mode=live video=1280x720 username=rltv hostname=rltv-os console=ttyS0,115200 console=tty0
    initrd /boot/initrd.img
}
CFG
mksquashfs "$root" "$disc/live/filesystem.squashfs" -noappend -no-progress -comp zstd -Xcompression-level 8 -processors 4
if [[ $r2 = yes ]]; then
    # Rebuild BIOS and UEFI partition bounds for the new SquashFS size.
    xorriso -as mkisofs -R -V "RLTV_OS_${image_version//[.-]/_}" \
        --grub2-mbr "--interval:local_fs:0s-15s:zero_mbrpt,zero_gpt,zero_apm:$base" \
        --protective-msdos-label -partition_cyl_align off -efi-boot-part --efi-boot-image \
        -c boot.catalog -b boot/grub/i386-pc/eltorito.img -no-emul-boot -boot-load-size 4 \
        -boot-info-table --grub2-boot-info -eltorito-alt-boot -e efi.img -no-emul-boot \
        -o "$build/$name" "$disc"
else
    grub-mkrescue -o "$build/$name" "$disc" -- -volid "RLTV_OS_${image_version//[.-]/_}"
fi
xorriso -indev "$build/$name" -report_el_torito plain > "$build/boot.txt"
grep -q BIOS "$build/boot.txt"
grep -q UEFI "$build/boot.txt"
install -m 644 "$build/$name" "$out/$name"
(cd "$out"; sha256sum "$name" | tee "$name.sha256")
