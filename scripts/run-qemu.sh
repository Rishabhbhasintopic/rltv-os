#!/usr/bin/env bash
# ==============================================================================
# RL TV OS — Interactive QEMU Test & Boot Runner (scripts/run-qemu.sh)
#
# Usage:
#   ./scripts/run-qemu.sh              # Auto-detect GUI or start VNC on :1 (port 5901)
#   ./scripts/run-qemu.sh --gui        # Open graphical GTK/SDL window on local desktop
#   ./scripts/run-qemu.sh --vnc        # Run with VNC on 127.0.0.1:5901 (connect from Mac: vnc://127.0.0.1:5901)
#   ./scripts/run-qemu.sh --installer  # Attach a 16GB virtual disk to test the 3-Click Calamares Installer
#   ./scripts/run-qemu.sh --serial     # Headless serial console boot in current terminal
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ISO_VERSION="${ISO_VERSION:-$(cat "${ROOT_DIR}/system/configuration/version")}"
ISO_PATH="${ROOT_DIR}/dist/RL-TV-OS-${ISO_VERSION}-amd64.iso"
DISK_PATH="${ROOT_DIR}/dist/rltv-test-disk.qcow2"
SERIAL_LOG="${ROOT_DIR}/dist/logs/qemu-interactive.log"
mkdir -p "${ROOT_DIR}/dist/logs"

if [ ! -f "${ISO_PATH}" ]; then
    echo "ERROR: ISO not found at ${ISO_PATH}. Run ./scripts/build-iso.sh first."
    exit 1
fi

MODE="${1:---auto}"

# Create virtual disk if testing installer or if it doesn't exist yet
if [ ! -f "${DISK_PATH}" ]; then
    qemu-img create -f qcow2 "${DISK_PATH}" 16G >/dev/null
fi

ACCEL_FLAGS=("-accel" "tcg,thread=multi" "-cpu" "max")
if [ -e /dev/kvm ] && [ -r /dev/kvm ] && [ -w /dev/kvm ]; then
    ACCEL_FLAGS=("-enable-kvm" "-cpu" "host")
fi

COMMON_ARGS=(
    "${ACCEL_FLAGS[@]}"
    -m 4096
    -smp 4
    -cdrom "${ISO_PATH}"
    -drive "file=${DISK_PATH},format=qcow2,if=virtio"
    -boot d
    -vga virtio
    -usb
    -device usb-kbd
    -device usb-tablet
    -netdev "user,id=net0,hostfwd=tcp:127.0.0.1:18765-:8765"
    -device "virtio-net-pci,netdev=net0"
)

case "${MODE}" in
    --gui)
        echo "Starting RL TV OS in QEMU Graphical Window..."
        exec qemu-system-x86_64 "${COMMON_ARGS[@]}" -display gtk -serial "file:${SERIAL_LOG}"
        ;;
    --vnc)
        echo "=================================================================="
        echo "Starting RL TV OS in QEMU with VNC Display & Port Forwarding:"
        echo "  • VNC Display      : vnc://127.0.0.1:5901  (Display :1)"
        echo "  • Host Forward URL : http://127.0.0.1:18765"
        echo "  • Serial Boot Log  : ${SERIAL_LOG}"
        echo "=================================================================="
        exec qemu-system-x86_64 "${COMMON_ARGS[@]}" -vnc 127.0.0.1:1 -serial "file:${SERIAL_LOG}"
        ;;
    --serial)
        echo "Starting RL TV OS in QEMU Serial Console (Press Ctrl+A then X to exit)..."
        exec qemu-system-x86_64 "${COMMON_ARGS[@]}" -display none -serial mon:stdio
        ;;
    --installer)
        echo "Starting RL TV OS in QEMU with 16GB Virtual Disk (${DISK_PATH}) for Calamares Installer..."
        if [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; then
            exec qemu-system-x86_64 "${COMMON_ARGS[@]}" -display gtk -serial "file:${SERIAL_LOG}"
        else
            echo "Connect via VNC at: vnc://127.0.0.1:5901"
            exec qemu-system-x86_64 "${COMMON_ARGS[@]}" -vnc 127.0.0.1:1 -serial "file:${SERIAL_LOG}"
        fi
        ;;
    *)
        if [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; then
            echo "Detected local desktop display — launching QEMU GUI + VNC on :5901..."
            exec qemu-system-x86_64 "${COMMON_ARGS[@]}" -display gtk -vnc 127.0.0.1:1 -serial "file:${SERIAL_LOG}"
        else
            echo "=================================================================="
            echo "No local X11/Wayland DISPLAY detected in SSH session."
            echo "Starting QEMU with VNC server enabled on port 5901!"
            echo "  • From macOS Finder / Screen Sharing: open vnc://127.0.0.1:5901"
            echo "  • Serial Boot Log: ${SERIAL_LOG}"
            echo "=================================================================="
            exec qemu-system-x86_64 "${COMMON_ARGS[@]}" -vnc 127.0.0.1:1 -serial "file:${SERIAL_LOG}"
        fi
        ;;
esac
