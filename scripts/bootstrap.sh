#!/usr/bin/env bash
# ==============================================================================
# RL TV OS — Master Bootstrap Script (bootstrap.sh)
# Verifies environment, installs dependencies, builds the TV launcher,
# and stages the system overlay.
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="${ROOT_DIR}/dist/logs"
mkdir -p "${LOG_DIR}"
LOG_FILE="${LOG_DIR}/bootstrap.log"

log() {
    echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] [BOOTSTRAP] $*" | tee -a "${LOG_FILE}"
}

main() {
    log "=== Bootstrapping RL TV OS Build Environment ==="
    "${ROOT_DIR}/scripts/install-dependencies.sh"
    "${ROOT_DIR}/scripts/build-launcher.sh"
    "${ROOT_DIR}/scripts/configure-system.sh" "${ROOT_DIR}/dist/staging-rootfs"
    log "=== RL TV OS Bootstrap Complete ==="
}

main "$@"
