#!/usr/bin/env bash
# ==============================================================================
# RL TV OS — Clean Build Artifacts Script (clean-build.sh)
# Safely cleans temporary staging directories without deleting final ISO or source.
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="${ROOT_DIR}/dist/logs"
mkdir -p "${LOG_DIR}"
LOG_FILE="${LOG_DIR}/clean-build.log"

log() {
    echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] [CLEAN-BUILD] $*" | tee -a "${LOG_FILE}"
}

main() {
    log "Cleaning temporary build staging directories..."
    rm -rf "${ROOT_DIR}/dist/staging-rootfs" \
           "${ROOT_DIR}/dist/iso-stage"
    if [ "${1:-}" = "--all" ]; then
        log "Cleaning launcher/dist as well (--all specified)..."
        rm -rf "${ROOT_DIR}/launcher/dist"
    fi
    log "Clean completed safely."
}

main "$@"
