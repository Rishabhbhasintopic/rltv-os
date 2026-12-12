# RLTV OS 1.5 Stable

RLTV OS 1.5.0 is available for 64-bit Intel and AMD PCs. The installer and the signed Stable update use the same launcher tested on a physical TV in Beta 3.

[Download Installer R2](https://github.com/Rishabhbhasintopic/rltv-os/releases/download/v1.5.0/RL-TV-OS-1.5.0-r2-amd64.iso) · [SHA-256](https://github.com/Rishabhbhasintopic/rltv-os/releases/download/v1.5.0/RL-TV-OS-1.5.0-r2-amd64.iso.sha256) · [Website](https://rltv.rishabhslab.in/) · [Installer source](https://github.com/Rishabhbhasintopic/rltv-os/tree/installer-1.5.0-r2)

## Installer R2

[Windows, Linux, macOS and Proxmox setup guide](https://github.com/Rishabhbhasintopic/rltv-os/blob/installer-1.5.0-r2/docs/INSTALL.md) · [Direct ISO download](https://rltv.rishabhslab.in/downloads/RL-TV-OS-1.5.0-r2-amd64.iso)

Use **Installer R2** for new installations. If you have the original 1.5 USB, rewrite it with R2. This revision changes disk confirmation only. The installed OS and signed OTA remain at 1.5.0.

## What's new

- **Home** keeps favorite apps, recent activity and provider search within reach of the remote.
- **Settings** remembers your place. Display and device checks run in the background so a slow HDMI probe can no longer block the backend's health check.
- **Quick controls** opens with a long press on OK or the Menu button. Adjust volume, output, brightness, theme and power.
- **Screensaver** offers local artwork, animated scenes, a custom clock, motion and brightness controls, an idle timer and a full-screen preview. Press a direction to wake the TV.
- **Apps** run in Chromium profiles or native Kodi. The Android subsystem has been removed.

## Upgrade an existing TV

On version 1.1.2 or later, open **Settings → Software Updates**. On older builds, look under **System**. Select **Stable**, including if you tested Beta 3. Choose **Check for Updates**, verify **1.5.0**, download, install and restart. Leave power connected. The updater verifies the signed manifest and package, preserves your profiles and creates a recovery snapshot. No USB drive or reinstall is needed.

## Install from USB

1. Download `RL-TV-OS-1.5.0-r2-amd64.iso` and its `.sha256` file. On Linux, verify them in the same directory with `sha256sum -c RL-TV-OS-1.5.0-r2-amd64.iso.sha256`.
2. Use [Rufus](https://rufus.ie/en/) on Windows (select DD Image mode if prompted), or [balenaEtcher](https://etcher.balena.io/) on Linux and macOS. This erases the USB drive. In Proxmox VE, upload the ISO to ISO storage, then attach it as a virtual CD/DVD. Choose **Try live** to check the display, remote and audio.
3. **Back up your data and use a spare target disk. Installation can erase the disk and replace its bootloader.** Reboot from USB and choose **Install**. Check the disk name and capacity. The confirmation starts on **Cancel**. Press **Right** or **Down** to highlight **Install** and **Enter / OK** to confirm. Left or Up selects Cancel. Esc returns to disk selection. Y cannot start installation.
4. When the PC restarts, remove the USB drive or eject the virtual ISO and boot from the installed disk.

The installer creates a fresh system identity and SSH host keys. It has no shared login password. This ISO excludes Google's Widevine module. Some DRM-protected streams may not play without it. The OTA leaves existing Widevine installations in place. HDMI-CEC and streaming support depend on your hardware and provider.

## Recover an OTA installation

Select **Restore** in Software Updates, confirm and restart. Recovery requires a matching local snapshot. If the launcher is unavailable, run this from an administrator terminal on the TV.

```sh
sudo /usr/local/sbin/rltv-ota-apply --rollback && sudo systemctl reboot
```

Rollback restores the previous OTA version. It cannot recover a disk erased by a USB installation.

## SHA-256

```text
871dd120e72e3a8a24e0265e75a1d70cb9bb2a0b5dc39c8107fad874074401d2  RL-TV-OS-1.5.0-r2-amd64.iso
276e45bc3f948c60e5179ec4db43cd78c961a295596d892d67311ea107d76b67  rltv-os-1.5.0-amd64.tar.gz
```
