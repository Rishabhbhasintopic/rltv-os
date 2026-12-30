#!/usr/bin/env bash
# Run only in a disposable Debian 13 amd64 CI container.
set -euo pipefail
source /etc/os-release
[[ "$ID" = debian && "$VERSION_ID" = 13 && $(dpkg --print-architecture) = amd64 ]]
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends \
  ca-certificates curl build-essential cmake meson ninja-build pkg-config \
  libwlroots-0.18-dev libwayland-dev libxkbcommon-dev wayland-protocols libpixman-1-dev \
  libavahi-compat-libdnssd-dev libplist-dev libssl-dev libgstreamer1.0-dev \
  libgstreamer-plugins-base1.0-dev libx11-dev libxau-dev \
  python3 fonts-dejavu-core python3-pil python3-aiohttp python3-evdev python3-yaml \
  python3-cryptography python3-uvicorn python3-fastapi python3-pytest python3-pytest-asyncio \
  squashfs-tools xorriso zstd file
