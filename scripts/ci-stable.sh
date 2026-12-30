#!/usr/bin/env bash
# Run from a clean checkout inside the disposable Debian build container.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(cat system/configuration/version)
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
out="dist/$version"
iso="RL-TV-OS-$version-amd64.iso"
base_name=RL-TV-OS-1.5.0-r2-amd64.iso
test -f launcher/dist/index.html
test ! -e dist/chroot-rltv
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export RLTV_OTA_DATA_DIR="$work/ota" PYTHONDONTWRITEBYTECODE=1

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
python3 scripts/build-beta-ota.py
scripts/build-stable-iso.sh "$base"
scripts/validate-iso.sh --stable

# Test the files that actually made it onto the installer.
cmp launcher/dist/index.html dist/chroot-rltv/opt/rltv/launcher/dist/index.html
python3 -m pytest -q tests
(cd "$out" && sha256sum -c "$iso.sha256" "rltv-os-$version-amd64.tar.gz.sha256")
