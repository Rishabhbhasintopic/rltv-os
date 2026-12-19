#!/usr/bin/env python3
"""
RL TV OS — Remote Terminal Access (OpenSSH) Management Module
Reports live OpenSSH service status, LAN IP, hostname, port, username,
Tailscale IP (when installed & connected), copyable SSH command, and
provides systemd-backed Enable / Disable / Restart controls.
"""

import glob
import logging
import os
import re
import shutil
import socket
import subprocess
from pathlib import Path
from typing import Dict, Optional

logger = logging.getLogger("rltv-remote-access")

SSH_SERVICE_CANDIDATES = ("ssh", "sshd")
SSH_ADMIN_USER = os.environ.get("RLTV_SSH_USER", "rltv")


def _run(cmd, timeout: float = 4.0) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, check=False)


class RemoteAccessManager:
    def __init__(
        self,
        sshd_config_dir: Optional[Path] = None,
        ssh_user: str = SSH_ADMIN_USER,
    ):
        self.sshd_config_dir = sshd_config_dir or Path("/etc/ssh/sshd_config.d")
        self.sshd_main_config = Path("/etc/ssh/sshd_config")
        self.ssh_user = ssh_user
        self.setup_marker = Path("/etc/rltv/ssh-setup-required")

    def password_mode(self):
        if self.setup_marker.exists():
            return "initial"
        # passwd -S reports account status without exposing any password hashes.
        try:
            fields = _run(["passwd", "-S", self.ssh_user]).stdout.split()
            if fields[0] == self.ssh_user:
                return {"P": "change", "L": "unset", "NP": "unset"}.get(fields[1], "unavailable")
        except (IndexError, OSError, subprocess.TimeoutExpired):
            pass
        return "unavailable"

    def change_password(self, current, new, confirm):
        def fail(message):
            return {"ok": False, "message": message}
        if any(not isinstance(value, str) or len(value) > 512 or not value.isprintable()
               for value in (current, new, confirm)):
            return fail("Enter a single line for each password.")
        if new != confirm:
            return fail("Passwords do not match. Try again.")
        if not 10 <= len(new) <= 128 or len(new.strip()) < 10 or ":" in new or new == current:
            return fail("Use a different password of 10–128 characters without colons.")
        mode = self.password_mode()
        user = self.ssh_user
        if mode == "change":
            if not current:
                return fail("Enter your current password.")
            # Let Debian PAM verify the current password as the unprivileged user.
            cmd = ["runuser", "-u", user, "--", "passwd"]
            data = f"{current}\n{new}\n{new}\n"
        elif mode in ("initial", "unset"):
            cmd = ["chpasswd"]
            data = f"{user}:{new}\n"
        else:
            return fail("Password settings are unavailable on this system.")
        try:
            result = subprocess.run(cmd, input=data.encode(), stdout=subprocess.DEVNULL,
                                    stderr=subprocess.DEVNULL, timeout=12, check=False)
            if result.returncode:
                return fail("Password not changed. Check the current password and try a stronger new one.")
            if mode == "initial":
                self.setup_marker.unlink()
        except (OSError, subprocess.TimeoutExpired, UnicodeError):
            return fail("Could not confirm the password change. Check your SSH settings.")
        return {"ok": True, "message": "Password saved. SSH stays off until you enable it."
                if mode == "initial" else "SSH password saved."}


    def _resolve_service_name(self) -> str:
        if not shutil.which("systemctl"):
            return "ssh"
        for name in SSH_SERVICE_CANDIDATES:
            res = _run(["systemctl", "cat", f"{name}.service"])
            if res.returncode == 0:
                return name
        return "ssh"

    def get_ssh_port(self) -> int:
        port = 22
        files = []
        if self.sshd_config_dir.is_dir():
            files.extend(sorted(Path(p) for p in glob.glob(str(self.sshd_config_dir / "*.conf"))))
        if self.sshd_main_config.exists():
            files.append(self.sshd_main_config)
        for cfg in files:
            try:
                for raw_line in cfg.read_text(encoding="utf-8", errors="ignore").splitlines():
                    line = raw_line.strip()
                    if not line or line.startswith("#"):
                        continue
                    m = re.match(r"^Port\s+(\d+)$", line, re.IGNORECASE)
                    if m:
                        port = int(m.group(1))
                        return port
            except OSError:
                continue
        return port

    def get_lan_ip(self) -> str:
        if shutil.which("ip"):
            res = _run(["ip", "-4", "-o", "addr", "show", "scope", "global"])
            if res.returncode == 0:
                for line in res.stdout.splitlines():
                    parts = line.split()
                    if len(parts) >= 4:
                        iface = parts[1]
                        if iface.startswith(("lo", "docker", "br-", "veth", "tailscale", "rinix-tap")):
                            continue
                        ip_cidr = parts[3]
                        return ip_cidr.split("/")[0]
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("1.1.1.1", 80))
            ip = s.getsockname()[0]
            s.close()
            return ip
        except Exception:
            return ""

    def get_tailscale_ip(self) -> Optional[str]:
        if not shutil.which("tailscale"):
            return None
        try:
            res = _run(["tailscale", "ip", "-4"], timeout=2.0)
            if res.returncode == 0:
                ip = res.stdout.strip().splitlines()[0].strip() if res.stdout.strip() else ""
                if ip:
                    return ip
        except Exception:
            pass
        return None

    def get_hostname(self) -> str:
        try:
            h = socket.gethostname().strip()
            if h:
                return h
        except Exception:
            pass
        try:
            return Path("/etc/hostname").read_text(encoding="utf-8").strip() or "rltv-os"
        except Exception:
            return "rltv-os"

    def get_status(self) -> Dict[str, object]:
        svc = self._resolve_service_name()
        running = False
        enabled = False
        installed = shutil.which("sshd") is not None or Path("/usr/sbin/sshd").exists()
        if shutil.which("systemctl") and installed:
            act = _run(["systemctl", "is-active", svc])
            running = act.stdout.strip() == "active"
            en = _run(["systemctl", "is-enabled", svc])
            enabled = en.stdout.strip() == "enabled"

        lan_ip = self.get_lan_ip()
        hostname = self.get_hostname()
        port = self.get_ssh_port()
        tailscale_ip = self.get_tailscale_ip()
        target_host = lan_ip or f"{hostname}.local"
        port_flag = f" -p {port}" if port != 22 else ""
        ssh_cmd = f"ssh{port_flag} {self.ssh_user}@{target_host}"
        tailscale_cmd = f"ssh{port_flag} {self.ssh_user}@{tailscale_ip}" if tailscale_ip else None

        auth_keys_path = Path(f"/home/{self.ssh_user}/.ssh/authorized_keys")
        pubkey_count = 0
        if auth_keys_path.exists():
            try:
                pubkey_count = sum(
                    1
                    for line in auth_keys_path.read_text(encoding="utf-8", errors="ignore").splitlines()
                    if line.strip() and not line.strip().startswith("#")
                )
            except OSError:
                pubkey_count = 0

        return {
            "installed": installed,
            "passwordMode": self.password_mode(),
            "serviceName": svc,
            "status": "Running" if running else "Stopped",
            "running": running,
            "enabledAtBoot": enabled,
            "lanIp": lan_ip or "Unavailable",
            "hostname": hostname,
            "port": port,
            "username": self.ssh_user,
            "tailscaleIp": tailscale_ip,
            "sshCommand": ssh_cmd,
            "tailscaleCommand": tailscale_cmd,
            "rootLoginDisabled": True,
            "pubkeyAuthEnabled": True,
            "authorizedKeysCount": pubkey_count,
        }

    def control_service(self, action: str) -> Dict[str, object]:
        if action not in ("enable", "disable", "restart"):
            return {"ok": False, "message": f"Unsupported SSH action: {action}"}
        if not shutil.which("systemctl"):
            return {"ok": False, "message": "systemctl is not available in this environment"}

        if action in ("enable", "restart") and self.setup_marker.exists():
            return {"ok": False, "message": "Set your own SSH password before enabling remote access."}
        svc = self._resolve_service_name()
        if action == "enable":
            # Ensure host keys exist before starting sshd
            if shutil.which("ssh-keygen") and not glob.glob("/etc/ssh/ssh_host_*_key"):
                _run(["ssh-keygen", "-A"], timeout=10.0)
            res = _run(["systemctl", "enable", "--now", svc], timeout=8.0)
            ok = res.returncode == 0
            msg = "SSH Remote Access enabled and running." if ok else (res.stderr.strip() or "Failed to enable SSH.")
        elif action == "disable":
            res = _run(["systemctl", "disable", "--now", svc], timeout=8.0)
            ok = res.returncode == 0
            msg = "SSH Remote Access disabled and stopped." if ok else (res.stderr.strip() or "Failed to disable SSH.")
        else:
            res = _run(["systemctl", "restart", svc], timeout=8.0)
            ok = res.returncode == 0
            msg = "SSH service restarted." if ok else (res.stderr.strip() or "Failed to restart SSH.")

        status = self.get_status()
        return {"ok": ok, "message": msg, "remoteAccess": status}
