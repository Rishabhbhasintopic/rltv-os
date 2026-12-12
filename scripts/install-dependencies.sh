#!/usr/bin/env bash
# ==============================================================================
# RL TV OS — Dependency Installation Script (Debian 13 Trixie)
# Idempotent, logged, checks disk space and network connectivity.
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="${ROOT_DIR}/dist/logs"
mkdir -p "${LOG_DIR}"
LOG_FILE="${LOG_DIR}/install-dependencies.log"

log() {
    local msg="[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] [DEPS] $*"
    echo "${msg}" | tee -a "${LOG_FILE}"
}

run_root() {
    if [ "$(id -u)" -eq 0 ]; then
        "$@"
    elif command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
        sudo "$@"
    else
        ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new root@127.0.0.1 "$@"
    fi
}

check_disk_space() {
    local avail_kb
    avail_kb=$(df -k "${ROOT_DIR}" | awk 'NR==2 {print $4}')
    local avail_gb=$((avail_kb / 1024 / 1024))
    log "Available disk space: ${avail_gb} GiB"
    if [ "${avail_gb}" -lt 10 ]; then
        log "ERROR: At least 10 GiB free space is required. Found ${avail_gb} GiB."
        exit 1
    fi
}

check_network() {
    if ! curl -sI --connect-timeout 10 https://deb.debian.org >/dev/null; then
        log "ERROR: Cannot reach https://deb.debian.org. Check network connection."
        exit 1
    fi
    log "Network connectivity to deb.debian.org verified."
}

PACKAGES=(
    nodejs
    npm
    python3-evdev
    python3-websockets
    python3-aiohttp
    python3-pytest
    python3-pil
    python3-yaml
    python3-psutil
    live-build
    debootstrap
    squashfs-tools
    xorriso
    grub-pc-bin
    grub-efi-amd64-bin
    grub-common
    grub2-common
    mtools
    dosfstools
    isolinux
    syslinux-common
    calamares
    calamares-settings-debian
    labwc
    cage
    wtype
    wvkbd
    wlr-randr
    wl-clipboard
    xwayland
    chromium
    kodi
    pipewire
    pipewire-pulse
    wireplumber
    alsa-utils
    ffmpeg
    gstreamer1.0-plugins-base
    gstreamer1.0-plugins-good
    gstreamer1.0-plugins-bad
    gstreamer1.0-libav
    mesa-va-drivers
    mesa-vulkan-drivers
    plymouth
    plymouth-themes
    network-manager
    ovmf
    qemu-system-x86
    librsvg2-bin
    jq
    curl
    sqlite3
)

main() {
    log "Starting RL TV OS dependency check and installation..."
    check_disk_space
    check_network

    local missing=()
    for pkg in "${PACKAGES[@]}"; do
        if ! dpkg-query -W -f='${Status}' "${pkg}" 2>/dev/null | grep -q "install ok installed"; then
            missing+=("${pkg}")
        fi
    done

    if [ "${#missing[@]}" -eq 0 ]; then
        log "All ${#PACKAGES[@]} required Debian packages are already installed."
    else
        log "Installing ${#missing[@]} missing packages: ${missing[*]}"
        run_root "DEBIAN_FRONTEND=noninteractive apt-get update -y && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ${missing[*]}" 2>&1 | tee -a "${LOG_FILE}"
        log "Package installation completed successfully."
    fi

    log "Verifying essential commands..."
    for cmd in node npm python3 mksquashfs xorriso grub-mkrescue chromium kodi labwc cage calamares; do
        if command -v "${cmd}" >/dev/null 2>&1; then
            log "  [OK] ${cmd} -> $(command -v "${cmd}")"
        else
            log "  [ERROR] Command ${cmd} still missing after install!"
            exit 1
        fi
    done

    log "All RL TV OS dependencies verified."
}

main "$@"
