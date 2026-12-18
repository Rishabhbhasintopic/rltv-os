#!/usr/bin/env bash
# ==============================================================================
# RL TV OS — System Configuration & Staging Script (configure-system.sh)
# Stages systemd services, udev rules, Kodi keymaps, Wayland labwc/cage configs,
# Plymouth boot splash theme, and /etc/rltv configuration into a target rootfs
# (or /opt/rltv on the host in --stage-only mode).
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ISO_VERSION="$(cat "${ROOT_DIR}/system/configuration/version")"
TARGET_ROOT="${1:-${ROOT_DIR}/dist/staging-rootfs}"
LOG_DIR="${ROOT_DIR}/dist/logs"
mkdir -p "${LOG_DIR}"
LOG_FILE="${LOG_DIR}/configure-system.log"

log() {
    echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] [CONFIGURE-SYSTEM] $*" | tee -a "${LOG_FILE}"
}

main() {
    log "Configuring RL TV OS system files into target root: ${TARGET_ROOT}"
    mkdir -p "${TARGET_ROOT}/opt/rltv" \
             "${TARGET_ROOT}/etc/rltv" \
             "${TARGET_ROOT}/etc/systemd/system/getty@tty1.service.d" \
             "${TARGET_ROOT}/etc/udev/rules.d" \
             "${TARGET_ROOT}/usr/local/bin" \
             "${TARGET_ROOT}/usr/share/plymouth/themes/rltv" \
             "${TARGET_ROOT}/etc/skel/.kodi/userdata/keymaps" \
             "${TARGET_ROOT}/etc/skel/.config/labwc" \
             "${TARGET_ROOT}/etc/skel/Media/Movies" \
             "${TARGET_ROOT}/etc/skel/Media/Music" \
             "${TARGET_ROOT}/etc/calamares"

    # 1. Copy compiled launcher and system daemons
    # Stage only the compiled UI and runtime. Local provisioning packages,
    # source checkouts and Python caches must never leak into the image.
    mkdir -p "${TARGET_ROOT}/opt/rltv/launcher" "${TARGET_ROOT}/opt/rltv/system"
    cp -rf "${ROOT_DIR}/launcher/dist" "${TARGET_ROOT}/opt/rltv/launcher/"
    tar -C "${ROOT_DIR}/system" --exclude=__pycache__ --exclude='*.pyc' \
        --exclude='provision-apks' --exclude='*.apk' --exclude='*.apks' --exclude='*.xapk' \
        --exclude='*waydroid*' --exclude='*android*' -cf - . | tar -C "${TARGET_ROOT}/opt/rltv/system" -xf -
    if [ ! -x "${ROOT_DIR}/dist/jellyfin-player/bin/jellyfinmediaplayer" ]; then
        echo "Run python3 scripts/prepare-jellyfin.py before configuring the image." >&2
        exit 1
    fi
    mkdir -p "${TARGET_ROOT}/opt/rltv/system/jellyfin/player"
    cp -a "${ROOT_DIR}/dist/jellyfin-player/." "${TARGET_ROOT}/opt/rltv/system/jellyfin/player/"
    cp -rf "${ROOT_DIR}/assets" "${TARGET_ROOT}/opt/rltv/"

    # 2. Install keymap & OS metadata
    cp -f "${ROOT_DIR}/system/configuration/keymap.json" "${TARGET_ROOT}/etc/rltv/keymap.json"
    mkdir -p "${TARGET_ROOT}/etc/ssh/sshd_config.d" "${TARGET_ROOT}/etc/sudoers.d" "${TARGET_ROOT}/usr/local/sbin"
    cp -f "${ROOT_DIR}/system/configuration/ota.conf" "${TARGET_ROOT}/etc/rltv/ota.conf"
    cp -f "${ROOT_DIR}/system/configuration/ota-signing.pub" "${TARGET_ROOT}/etc/rltv/ota-signing.pub"
    cp -f "${ROOT_DIR}/system/configuration/version" "${TARGET_ROOT}/etc/rltv/version"
    cp -f "${ROOT_DIR}/system/configuration/sshd-99-rltv-hardening.conf" "${TARGET_ROOT}/etc/ssh/sshd_config.d/99-rltv-hardening.conf"
    cp -f "${ROOT_DIR}/system/configuration/sudoers-rltv-ota" "${TARGET_ROOT}/etc/sudoers.d/rltv-ota"
    chmod 440 "${TARGET_ROOT}/etc/sudoers.d/rltv-ota"
    cp -f "${ROOT_DIR}/system/scripts/rltv-ota-apply" "${TARGET_ROOT}/usr/local/sbin/rltv-ota-apply"
    cp -f "${ROOT_DIR}/system/scripts/rltv-graceful-browser-stop" "${TARGET_ROOT}/usr/local/sbin/rltv-graceful-browser-stop"
    cp -f "${ROOT_DIR}/system/scripts/rltv-debian-installer" "${TARGET_ROOT}/usr/local/sbin/rltv-debian-installer"
    cp -f "${ROOT_DIR}/system/scripts/rltv-app-supervisor" "${TARGET_ROOT}/usr/local/bin/rltv-app-supervisor"
    chmod 755 "${TARGET_ROOT}/usr/local/sbin/rltv-ota-apply" "${TARGET_ROOT}/usr/local/sbin/rltv-graceful-browser-stop" "${TARGET_ROOT}/usr/local/sbin/rltv-debian-installer" "${TARGET_ROOT}/usr/local/bin/rltv-app-supervisor"
    cat > "${TARGET_ROOT}/etc/rltv/os-release" << OSEOF
NAME="RL TV OS"
VERSION="${ISO_VERSION} (Rishabh's Lab Television Edition)"
ID=rltv
ID_LIKE=debian
PRETTY_NAME="RL TV OS ${ISO_VERSION} (Debian 13 Trixie Smart TV)"
VERSION_ID="${ISO_VERSION}"
HOME_URL="https://rltv.rishabhslab.in/"
OSEOF

    mkdir -p "${TARGET_ROOT}/etc/systemd/logind.conf.d"
    cp -f "${ROOT_DIR}/system/configuration/90-rltv-power-key.conf" "${TARGET_ROOT}/etc/systemd/logind.conf.d/"

    # 3. Install CLI utilities into /usr/local/bin
    cp -f "${ROOT_DIR}/system/scripts/rltv-launch-app" "${TARGET_ROOT}/usr/local/bin/rltv-launch-app"
    cp -f "${ROOT_DIR}/system/scripts/rltv-watchdog.sh" "${TARGET_ROOT}/usr/local/bin/rltv-watchdog"
    ln -sf "/opt/rltv/system/input-manager/rltv_input_daemon.py" "${TARGET_ROOT}/usr/local/bin/rltv-input-daemon"
    ln -sf "/opt/rltv/system/keyboard-service/rltv_keyboard_daemon.py" "${TARGET_ROOT}/usr/local/bin/rltv-keyboard-daemon"
    ln -sf "/opt/rltv/system/app-adapter/rltv_app_manager.py" "${TARGET_ROOT}/usr/local/bin/rltv-app-manager"
    chmod +x "${TARGET_ROOT}/usr/local/bin/rltv-launch-app" "${TARGET_ROOT}/usr/local/bin/rltv-watchdog"

    # 4. Install systemd service units & autologin
    cp -f "${ROOT_DIR}/system/services/"*.service "${TARGET_ROOT}/etc/systemd/system/"
    cp -f "${ROOT_DIR}/system/configuration/getty-tty1-autologin.conf" \
          "${TARGET_ROOT}/etc/systemd/system/getty@tty1.service.d/override.conf"

    # 5. Install udev rules
    cp -f "${ROOT_DIR}/system/udev/99-rltv-remotes.rules" \
          "${TARGET_ROOT}/etc/udev/rules.d/99-rltv-remotes.rules"

    # 6. Install Kodi remote keymaps & media sources into /etc/skel
    cp -rf "${ROOT_DIR}/system/configuration/kodi/userdata/"* \
           "${TARGET_ROOT}/etc/skel/.kodi/userdata/"
    cp -f "${ROOT_DIR}/system/wayland/labwc-rc.xml" \
          "${TARGET_ROOT}/etc/skel/.config/labwc/rc.xml"

    # 7. Install Plymouth Boot Animation Theme
    cp -f "${ROOT_DIR}/assets/boot/boot-logo.png" "${TARGET_ROOT}/usr/share/plymouth/themes/rltv/boot-logo.png"
    cat > "${TARGET_ROOT}/usr/share/plymouth/themes/rltv/rltv.plymouth" << 'PLYEOF'
[Plymouth Theme]
Name=RL TV OS Boot Animation
Description=Rishabh's Lab Television OS Cinematic Boot Splash
ModuleName=script

[script]
ImageDir=/usr/share/plymouth/themes/rltv
ScriptFile=/usr/share/plymouth/themes/rltv/rltv.script
PLYEOF

    cat > "${TARGET_ROOT}/usr/share/plymouth/themes/rltv/rltv.script" << 'SCRIPTEOF'
Window.SetBackgroundTopColor(0.02, 0.03, 0.07);
Window.SetBackgroundBottomColor(0.04, 0.06, 0.13);
logo.image = Image("boot-logo.png");
logo.sprite = Sprite(logo.image);
logo.sprite.SetX(Window.GetWidth() / 2 - logo.image.GetWidth() / 2);
logo.sprite.SetY(Window.GetHeight() / 2 - logo.image.GetHeight() / 2);
SCRIPTEOF

    log "RL TV OS system configuration staged successfully in ${TARGET_ROOT}"
}

main "$@"
