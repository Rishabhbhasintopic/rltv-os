#!/usr/bin/env bash
# Run from a clean checkout inside the disposable Debian build container.
set -euo pipefail
cd "$(dirname "$0")/.."
base_name=RL-TV-OS-1.5.0-r2-amd64.iso
test -f launcher/dist/index.html
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export PYTHONDONTWRITEBYTECODE=1

# A local base is useful for repeat builds. build-stable-iso.sh verifies
# the exact digest before extracting either a local or a downloaded base.
base=${1:-"$work/$base_name"}
if [[ $# == 0 ]]; then
    curl --fail --show-error --silent --location --retry 3 --proto '=https' \
        "https://github.com/Rishabhbhasintopic/rltv-os/releases/download/v1.5.0/$base_name" -o "$base"
fi
python3 scripts/prepare-jellyfin.py
python3 scripts/prepare-overlay.py
python3 scripts/prepare-mirror.py
# The existing ISO builder requires this local payload. Only the ISO is released.
python3 scripts/build-beta-ota.py
scripts/build-stable-iso.sh "$base"
