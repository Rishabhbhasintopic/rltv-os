#!/usr/bin/env bash
set -euo pipefail

# Ensure session runs as the default non-root Linux TV user "rltv"
if [ "$(id -u)" -eq 0 ] && id rltv >/dev/null 2>&1; then
    exec su -l rltv -c "/opt/rltv/system/wayland/rltv-session.sh"
fi

# Run Debian boot/install menu as root only on Live media (before /etc/rltv/.installed exists)
if [ -x /usr/local/sbin/rltv-debian-installer ] && [ ! -f /etc/rltv/.installed ] && [ ! -f /tmp/.rltv-installer-done ]; then
    sudo -n /usr/local/sbin/rltv-debian-installer || true
    touch /tmp/.rltv-installer-done
fi

LOG_FILE="/tmp/rltv-session.log"
exec > >(tee -a "${LOG_FILE}" 2>/dev/null) 2>&1
echo "[RLTV-SESSION] Starting RL TV OS Wayland Session as user=$(id -un) uid=$(id -u) HOME=${HOME}..."

for mod in drm drm_kms_helper virtio_gpu bochs usbhid hid_generic evdev uinput; do
    sudo -n /sbin/modprobe "$mod" 2>/dev/null || true
done

export XDG_SESSION_TYPE=wayland
export XDG_CURRENT_DESKTOP=RLTV
export MOZ_ENABLE_WAYLAND=1
export QT_QPA_PLATFORM=wayland
export GDK_BACKEND=wayland
export WLR_NO_HARDWARE_CURSORS=1
export WLR_RENDERER_ALLOW_SOFTWARE=1

if systemd-detect-virt -q 2>/dev/null; then
    export WLR_RENDERER=pixman
    export LIBGL_ALWAYS_SOFTWARE=1
fi

if [ -z "${XDG_RUNTIME_DIR:-}" ] || [ ! -w "${XDG_RUNTIME_DIR}" ]; then
    export XDG_RUNTIME_DIR="/tmp/rltv-runtime-$(id -u)"
    mkdir -p "${XDG_RUNTIME_DIR}"
    chmod 700 "${XDG_RUNTIME_DIR}"
fi

if command -v pipewire >/dev/null 2>&1 && ! pgrep -u "$(id -u)" -x pipewire >/dev/null 2>&1; then
    pipewire >/dev/null 2>&1 &
    sleep 0.3
    pipewire-pulse >/dev/null 2>&1 &
    wireplumber >/dev/null 2>&1 &
fi

for i in $(seq 1 40); do
    if curl -sf http://127.0.0.1:8765/api/telemetry >/dev/null 2>&1; then
        echo "[RLTV-SESSION] rltv-backend is READY on http://127.0.0.1:8765"
        break
    fi
    sleep 0.5
done

# Ensure NetworkManager brings up Ethernet/Wi-Fi cleanly and log live network state
if command -v nmcli >/dev/null 2>&1; then
    sudo -n nmcli networking on 2>/dev/null || true
    sudo -n nmcli radio wifi on 2>/dev/null || true
    for dev in $(nmcli -t -f DEVICE,TYPE,STATE dev 2>/dev/null | awk -F: '$2=="ethernet" && ($3=="disconnected" || $3=="unavailable"){print $1}'); do
        sudo -n nmcli dev connect "$dev" >/dev/null 2>&1 || true
    done
fi
echo "[RLTV-NET] user: $(id -un) HOME=${HOME} XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR}"
echo "[RLTV-NET] ip: $(ip -br a 2>/dev/null | tr '\n' ';')"
echo "[RLTV-NET] nmcli: $(nmcli -t -f DEVICE,TYPE,STATE,CONNECTION dev 2>/dev/null | tr '\n' ';')"
echo "[RLTV-NET] resolv: $(grep nameserver /etc/resolv.conf 2>/dev/null | tr '\n' ';')"
echo "[RLTV-NET] telemetry: $(curl -sf http://127.0.0.1:8765/api/telemetry 2>/dev/null || true)"
sudo -n sh -c "cat ${LOG_FILE} > /dev/ttyS0" 2>/dev/null || true

sudo -n mkdir -p /run/rltv /run/rltv/locks /var/lib/rltv 2>/dev/null || true
sudo -n chown -R rltv:rltv /run/rltv 2>/dev/null || true
sudo -n touch /var/lib/rltv/auth-diagnostics.log /var/lib/rltv/auth-meta.json 2>/dev/null || true
sudo -n chmod 666 /var/lib/rltv/auth-diagnostics.log /var/lib/rltv/auth-meta.json 2>/dev/null || true
LAUNCH_CMD="/usr/local/bin/rltv-app-supervisor"
echo "[RLTV-SESSION] Starting Wayland Compositor with command: ${LAUNCH_CMD}"
if [ -S /run/seatd.sock ] && [ -w /run/seatd.sock ]; then
    export LIBSEAT_BACKEND=seatd
    exec dbus-run-session -- cage -s -- ${LAUNCH_CMD}
else
    exec dbus-run-session -- cage -s -- ${LAUNCH_CMD}
fi
