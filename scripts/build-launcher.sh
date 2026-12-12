#!/usr/bin/env bash
# ==============================================================================
# RL TV OS — Build Launcher Script
# Compiles the React + TypeScript + Tailwind CSS TV Launcher into launcher/dist
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LAUNCHER_DIR="${ROOT_DIR}/launcher"
LOG_DIR="${ROOT_DIR}/dist/logs"
mkdir -p "${LOG_DIR}"
LOG_FILE="${LOG_DIR}/build-launcher.log"

log() {
    echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] [BUILD-LAUNCHER] $*" | tee -a "${LOG_FILE}"
}

main() {
    log "Building RL TV OS Launcher in ${LAUNCHER_DIR}..."
    cd "${LAUNCHER_DIR}"
    if [ ! -d "node_modules" ]; then
        log "Installing npm packages..."
        npm install --no-audit --no-fund 2>&1 | tee -a "${LOG_FILE}"
    fi
    npm run build 2>&1 | tee -a "${LOG_FILE}"
    if [ ! -f "${LAUNCHER_DIR}/dist/index.html" ]; then
        log "ERROR: Launcher build failed — dist/index.html not found!"
        exit 1
    fi
    log "Launcher production bundle built successfully at ${LAUNCHER_DIR}/dist"
}

main "$@"
