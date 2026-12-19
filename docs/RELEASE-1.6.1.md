# RLTV OS 1.6.1 Stable

Turn your phone into a TV remote. Connect the phone and TV to the same trusted network and scan the code on Home. The remote opens in your browser, with no app to install.

- Use the D-pad, swipe or tap to navigate. The phone sends keyboard events to supported apps and native players.
- Choose **Trackpad** to move the pointer. Tap to click, scroll with two fingers or use the right-click button.
- Select a search field on the TV, open **Keyboard** on the phone, type and tap **Send**. Native players use a US keyboard layout. Individual apps may restrict input.
- The QR capsule becomes a phone icon once you connect. Select it to pair another phone or disconnect a device. The code returns after the last phone leaves.
- Customize visibility, size, appearance and notifications in **Settings → Remote & Accessories → Phone Remote**. Titanium is the default. Graphite needs a camera that can read inverted codes.

## Update or restore

On 1.5.0 or later, open **Settings → Software Updates → Stable** and check for 1.6.1. This includes TVs running the 1.6.1 betas. Download the signed update, install and restart. Refresh the remote page on your phone. Use **Restore** to return to your previous snapshot and restart. A fresh installation has no previous snapshot.

## Install on a PC or Proxmox

[Download the 64-bit ISO](https://rltvota.rishabhslab.in/api/v1/iso/RL-TV-OS-1.6.1-amd64.iso) · [USB and Proxmox guide](https://github.com/Rishabhbhasintopic/rltv-os/blob/v1.6.1/docs/INSTALL.md) · [Phone remote guide](https://github.com/Rishabhbhasintopic/rltv-os/blob/v1.6.1/docs/PHONE-REMOTE.md)

Try the live session first. Installing erases the selected disk. Widevine is not bundled. The phone remote uses local HTTP. Avoid sending passwords or other sensitive information.

## SHA-256

- ISO (1,163,790,336 bytes) `25ddf2573f55fd9b9302ea09261d475f6f87d0cb81b8263cb75241a1203a0959`
- Signed OTA payload (109,558,481 bytes) `d0f09d900cb6beba69144e0e493728dcb03f63840413b571e1e9f541bc1b5603`

[All releases](https://rltv.rishabhslab.in/releases/) · [Website](https://rltv.rishabhslab.in/)
