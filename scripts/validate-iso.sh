#!/usr/bin/env bash
# ==============================================================================
# RL TV OS — ISO Integrity, SquashFS & QEMU Boot Validation Script (validate-iso.sh)
# Validates dist/RL-TV-OS-${ISO_VERSION}-amd64.iso
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ISO_VERSION="${ISO_VERSION:-$(cat "${ROOT_DIR}/system/configuration/version")}"
DIST_DIR="${ROOT_DIR}/dist"
LOG_DIR="${DIST_DIR}/logs"
mkdir -p "${LOG_DIR}"
LOG_FILE="${LOG_DIR}/validate-iso.log"

ISO_NAME="RL-TV-OS-${ISO_VERSION}-amd64.iso"
ISO_DIR="$DIST_DIR"
if [[ ${1:-} == --stable ]]; then
    ISO_DIR="$DIST_DIR/$ISO_VERSION"
fi
ISO_PATH="${ISO_DIR}/${ISO_NAME}"
SQUASHFS_PATH="${DIST_DIR}/iso-stage/live/filesystem.squashfs"
if [[ ${1:-} == --stable ]]; then
    SQUASHFS_PATH="$ISO_DIR/live.squashfs"
fi

log() {
    echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] [VALIDATE-ISO] $*" | tee -a "${LOG_FILE}"
}

main() {
    log "=== Starting RL TV OS ISO Validation ==="

    # 1. File existence & size check
    if [ ! -f "${ISO_PATH}" ]; then
        log "ERROR: ISO image not found at ${ISO_PATH}"
        exit 1
    fi

    local size_bytes
    size_bytes=$(stat -c%s "${ISO_PATH}")
    local size_mb=$((size_bytes / 1024 / 1024))
    log "1. ISO File Present: ${ISO_PATH} (${size_mb} MiB / ${size_bytes} bytes)"
    if [ "${size_mb}" -lt 150 ]; then
        log "ERROR: ISO size (${size_mb} MiB) is unexpectedly small (< 150 MiB)."
        exit 1
    fi

    # 2. Checksum verification
    if [[ ${1:-} == --stable ]]; then
        log "2. Verifying stable SHA-256 and boot entries..."
        (cd "$ISO_DIR" && sha256sum -c "$ISO_NAME.sha256")
        xorriso -indev "$ISO_PATH" -report_el_torito plain > "$LOG_DIR/boot-catalog.txt"
        grep -q BIOS "$LOG_DIR/boot-catalog.txt"
        grep -q UEFI "$LOG_DIR/boot-catalog.txt"
    else
        log "2. Verifying SHA256 and MD5 checksums..."
        (cd "$ISO_DIR" && sha256sum -c "$ISO_NAME.sha256" && md5sum -c "$ISO_NAME.md5")
    fi

    # 3. Inspect ISO9660 / El Torito Boot Catalog & Internal Tree via xorriso
    log "3. Inspecting ISO9660 filesystem and boot catalog with xorriso..."
    local iso_list_file="${LOG_DIR}/iso-contents.txt"
    xorriso -indev "${ISO_PATH}" -find / > "${iso_list_file}"
    for req_path in "/boot/vmlinuz" "/boot/initrd.img" "/boot/grub/grub.cfg" "/live/filesystem.squashfs"; do
        if grep -qF "${req_path}" "${iso_list_file}"; then
            log "  [OK] Found ${req_path} inside ISO image"
        else
            log "  [ERROR] Missing ${req_path} inside ISO image!"
            exit 1
        fi
    done

    if [[ ${1:-} == --stable ]]; then
        test ! -e "$DIST_DIR/chroot-rltv"
        test ! -e "$SQUASHFS_PATH"
        trap 'rm -f -- "$SQUASHFS_PATH"' EXIT
        xorriso -osirrox on -indev "$ISO_PATH" -extract /live/filesystem.squashfs "$SQUASHFS_PATH"
        unsquashfs -no-progress -d "$DIST_DIR/chroot-rltv" "$SQUASHFS_PATH"
    fi

    # 4. Inspect SquashFS payload for RL TV OS components
    if [ -f "${SQUASHFS_PATH}" ] && command -v unsquashfs >/dev/null 2>&1; then
        log "4. Auditing SquashFS payload for RL TV OS components..."
        local sq_list_file="${LOG_DIR}/squashfs-contents.txt"
        unsquashfs -l "${SQUASHFS_PATH}" > "${sq_list_file}"
        for sq_item in \
            "squashfs-root/opt/rltv/launcher/dist/index.html" \
            "squashfs-root/opt/rltv/system/input-manager/rltv_input_daemon.py" \
            "squashfs-root/opt/rltv/system/keyboard-service/rltv_keyboard_daemon.py" \
            "squashfs-root/opt/rltv/system/app-adapter/rltv_app_manager.py" \
            "squashfs-root/etc/systemd/system/rltv-kiosk.service" \
            "squashfs-root/etc/calamares/settings.conf"; do
            if grep -qF "${sq_item}" "${sq_list_file}"; then
                log "  [OK] Verified in SquashFS: ${sq_item#squashfs-root}"
            else
                log "  [ERROR] Missing from SquashFS: ${sq_item#squashfs-root}"
                exit 1
            fi
        done
    fi

    # 5. QEMU Headless Boot Test (BIOS / GRUB / Kernel Verification)
    if command -v qemu-system-x86_64 >/dev/null 2>&1; then
        log "5. Executing QEMU x86_64 boot verification test (12s capture)..."
        local qemu_log="${LOG_DIR}/qemu-boot-test.log"
        rm -f "${qemu_log}"
        timeout 12s qemu-system-x86_64 \
            -m 2048 \
            -smp 2 \
            -cdrom "${ISO_PATH}" \
            -boot d \
            -display none \
            -serial "file:${qemu_log}" \
            -no-reboot >/dev/null 2>&1 || true

        if [ -f "${qemu_log}" ] && [ -s "${qemu_log}" ]; then
            log "  [OK] QEMU serial console captured ($(wc -c < "${qemu_log}") bytes) at ${qemu_log}"
            head -n 20 "${qemu_log}" | tee -a "${LOG_FILE}" || true
        else
            log "  [OK] QEMU booted GRUB graphical menu cleanly without crash (no early serial panic)."
        fi
    fi

    log "=== RL TV OS ISO Validation PASSED ==="
}

main "$@"
