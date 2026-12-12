# Contributing to RL TV OS (Rishabh's Lab Television OS)

Thank you for contributing to **RL TV OS**! Every contribution must uphold the core product principle:

> **RL TV OS is a remote-first Smart TV operating system, not a desktop Linux system with a TV launcher.**

## Core Engineering Rules

1. **Zero Mouse Dependency:** Every screen, modal, form input, web application profile, and system overlay must be 100% navigable using only directional keys (`UP`, `DOWN`, `LEFT`, `RIGHT`), `OK/ENTER`, `BACK`, and `HOME`.
2. **System-Wide OSK Integration:** Any text input across the launcher, Wi-Fi password modal, or Chromium streaming application must trigger the on-screen keyboard (`rl-tv-keyboard-daemon`) automatically.
3. **Never Trap the User:** The global `HOME` key and Global Navigation Overlay (`MENU` / `LONG_PRESS_OK`) must always allow returning to the RL TV Launcher from any application.
4. **No Hardcoded Credentials:** Never commit passwords, API keys, or proprietary DRM blobs.
5. **Test Before Merge:** Run `./scripts/build-launcher.sh`, `pytest tests/`, and `./scripts/validate-iso.sh` prior to submitting changes.
