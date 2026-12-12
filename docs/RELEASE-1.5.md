# RLTV OS 1.5 Stable

RLTV OS 1.5.0 is available for 64-bit Intel and AMD PCs. The installer and the signed Stable update use the same launcher tested on a physical TV in Beta 3.

[Download the 1.5 ISO](https://github.com/Rishabhbhasintopic/rltv-os/releases/download/v1.5.0/RL-TV-OS-1.5.0-amd64.iso) · [SHA-256](https://github.com/Rishabhbhasintopic/rltv-os/releases/download/v1.5.0/RL-TV-OS-1.5.0-amd64.iso.sha256) · [Website](https://rltv.rishabhslab.in/) · [Source](https://github.com/Rishabhbhasintopic/rltv-os/tree/v1.5.0)

## What's new

- **Home** keeps favorite apps, recent activity and provider search within reach of the remote.
- **Settings** remembers your place. Display and device checks run in the background so a slow HDMI probe can no longer block the backend's health check.
- **Quick controls** opens with a long press on OK or the Menu button. Adjust volume, output, brightness, theme and power.
- **Screensaver** offers local artwork, animated scenes, a custom clock, motion and brightness controls, an idle timer and a full-screen preview. Press a direction to wake the TV.
- **Apps** run in Chromium profiles or native Kodi. The Android subsystem has been removed.

## Upgrade an existing TV

On version 1.1.2 or later, open **Settings → Software Updates**. On older builds, look under **System**. Select **Stable**, including if you tested Beta 3. Choose **Check for Updates**, verify **1.5.0**, download, install and restart. Leave power connected. The updater verifies the signed manifest and package, preserves your profiles and creates a recovery snapshot. No USB drive or reinstall is needed.

## Install from USB

1. Download `RL-TV-OS-1.5.0-amd64.iso` and its `.sha256` file. On Linux, verify them in the same directory with `sha256sum -c RL-TV-OS-1.5.0-amd64.iso.sha256`.
2. Write the ISO to a spare USB drive. This erases the USB drive. Boot from USB and choose **Try live** to check your display, remote and audio.
3. **Back up your data and use a spare target disk. Installation can erase the disk and replace its bootloader.** Reboot from USB and choose **Install**. Check the disk name and capacity. The confirmation defaults to **No**.
4. When the PC restarts, remove the USB drive and boot from the installed disk.

The installer creates a fresh system identity and SSH host keys. It has no shared login password. This ISO excludes Google's Widevine module. Some DRM-protected streams may not play without it. The OTA leaves existing Widevine installations in place. HDMI-CEC and streaming support depend on your hardware and provider.

## Recover an OTA installation

Select **Restore** in Software Updates, confirm and restart. Recovery requires a matching local snapshot. If the launcher is unavailable, run this from an administrator terminal on the TV.

```sh
sudo /usr/local/sbin/rltv-ota-apply --rollback && sudo systemctl reboot
```

Rollback restores the previous OTA version. It cannot recover a disk erased by a USB installation.

## SHA-256

```text
feee024903e5978fe97c1c2f9cfe3e0028921ad1da91f1721fc2c41e6a1fbf5d  RL-TV-OS-1.5.0-amd64.iso
276e45bc3f948c60e5179ec4db43cd78c961a295596d892d67311ea107d76b67  rltv-os-1.5.0-amd64.tar.gz
```
