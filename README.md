# RLTV OS · 1.6.2 Stable

RLTV OS turns a 64-bit Intel or AMD PC into a TV system. Connect the PC to a display over HDMI and use a remote to move between streaming apps, local media and settings. The system runs Debian 13, a React launcher, Chromium web apps and native Kodi and Jellyfin clients.

**[Download RLTV OS 1.6.2 Stable](https://github.com/Rishabhbhasintopic/rltv-os/releases/tag/v1.6.2)** · [the 1.6.2 installer ISO](https://github.com/Rishabhbhasintopic/rltv-os/releases/download/v1.6.2/RL-TV-OS-1.6.2-amd64.iso) · [USB and Proxmox guide](docs/INSTALL.md) · [Release and recovery](docs/RELEASE-1.6.2.md)

**New in 1.6.2** · Choose HDMI or speakers in Settings, tune phone trackpad sensitivity and change your SSH password on the TV. Faster swipes now move farther, and phone typing handles delayed search fields. [Phone Remote guide](docs/PHONE-REMOTE.md) · [All versions](https://rltv.rishabhslab.in/releases/)

Running 1.5.0 or later? Choose **Settings → Software Updates → Stable** and check for **1.6.2**. Install the signed update and restart. **Restore** lets you return to your previous snapshot.

For a new installation, use the 1.6.2 installer and try the live USB session first. On the disk confirmation screen, press Right or Down to select Install, then Enter or OK. The Y shortcut is disabled. **Back up the target disk before installing. The installer can erase it.** The ISO excludes Widevine, so some services with protected content may be unavailable.

Version 1.6 adds Screen Mirroring, native Jellyfin playback, Home app ordering, fullscreen controls, improved remote navigation, optional menu sounds, a new pointer, Google Search and release notes in Settings.

## Watch the 1.6.1 phone remote in 30 seconds

[![Watch RLTV OS 1.6.1 on YouTube Shorts. A phone controls a TV with the D-pad, keyboard and trackpad.](https://rltv.rishabhslab.in/videos/share-161.jpg)](https://www.youtube.com/shorts/TavB8YGLOfo)

[**Watch on YouTube Shorts**](https://www.youtube.com/shorts/TavB8YGLOfo) · [Captioned demo and pairing help](https://rltv.rishabhslab.in/watch/phone-remote/) · [Try the live USB or Proxmox VM](https://rltv.rishabhslab.in/install/)

Want to help? Try the live USB on a spare PC and [tell us what worked](https://github.com/Rishabhbhasintopic/rltv-os/issues/new). Include the PC model, graphics hardware and remote. Leave pairing codes and private details out of screenshots. For code changes, [read the contribution guide](CONTRIBUTING.md), fork the repo and open a pull request.

<details>
<summary>Earlier videos · RLTV OS 1.5 Beta 2</summary>

<a href="https://youtu.be/qfGC5WWodf0"><img src="https://rltv.rishabhslab.in/videos/rltv-os-1-5.jpg" alt="Play the RLTV OS 1.5 Beta 2 tour on YouTube" width="72%"></a>
<a href="https://www.youtube.com/shorts/EuGIS0XrKm8"><img src="https://rltv.rishabhslab.in/videos/rltv-shorts.jpg" alt="Watch the vertical tour on YouTube Shorts" width="22.8%"></a>

[**Watch on YouTube**](https://youtu.be/qfGC5WWodf0) · [Watch the Short](https://www.youtube.com/shorts/EuGIS0XrKm8) · [Rishabh’s Lab channel](https://www.youtube.com/@RishabhsLab) · [Try the interactive demo](https://rltv.rishabhslab.in/)

</details>

## Follow a button press

1. The [input manager](system/input-manager) handles remote buttons. The [navigation engine](launcher/src/navigation/NavigationEngine.ts) decides where focus moves.
2. The [launcher](launcher/src/App.tsx) renders Home, app previews and settings. The [on-screen keyboard](launcher/src/keyboard/OnScreenKeyboard.tsx) handles typing with the remote.
3. The [app manager](system/app-adapter/rltv_app_manager.py) and [launch script](system/scripts/rltv-launch-app) start apps. The [TV browser extension](system/app-adapter/chromium-tv-extension) adapts web interfaces to remote input.

## Inspect an update

The [OTA client](system/ota/rltv_ota_engine.py) checks the release manifest, verifies the signature against a [public key](system/configuration/ota-signing.pub) and checks the downloaded package. The [apply helper](system/scripts/rltv-ota-apply) manages installation and rollback. The [update server](ota-server) and [recovery tests](scripts/verify-beta-ota.py) are included.

The released amd64 OTA archive has SHA-256 `d0f09d900cb6beba69144e0e493728dcb03f63840413b571e1e9f541bc1b5603`. You can compare both release files with the [published checksums](docs/RELEASE-1.6.1.md#sha-256).

## Run the launcher locally

Use a current Node.js installation and npm. From the repository root, run the following commands.

```sh
cd launcher
npm ci
npm run dev
```

Open [localhost on port 5173](http://127.0.0.1:5173). The browser preview uses sample data when the TV services are unavailable. Hardware integration requires the Debian environment.

To build and run the launcher tests from the same directory, use the following commands.

```sh
npm run build
NODE_OPTIONS=--no-experimental-webstorage npm test
```

The Web Storage flag lets Vitest use jsdom storage on newer Node versions.

## What the snapshot includes

The [installer](installer), [build scripts](scripts), [system services](system/services) and [tests](tests) accompany the runtime source. The optional uBlock Origin Lite bundle is available separately from [its upstream project](https://github.com/gorhill/uBlock). The development checkout used version `2026.1127.1828`. The launcher checks for its manifest in `system/app-adapter/ublock-origin-lite/` and works without it.

This snapshot omits private development history, lab configuration, deployment state, signing secrets, old website builds and test screenshots. It replaces machine-specific paths and network addresses with portable defaults. The development QEMU and Compose examples bind to localhost.

On Debian 13 amd64, build the launcher and prepare the runtime with `python3 scripts/prepare-jellyfin.py`, `python3 scripts/prepare-overlay.py` and `python3 scripts/prepare-mirror.py`. Then run `python3 scripts/build-beta-ota.py` for the unsigned 1.6.1 package. Only the release server signs the manifest.

The [ISO build script](scripts/build-stable-iso.sh) requires a Linux build host, root, the checksum-pinned 1.5.0-r2 installer as a Debian base, the launcher build and the OTA archive. ISO creation embeds timestamps. Use the published SHA-256 to verify the distributed image.

## License

RLTV OS project code is available under the [MIT License](LICENSE). Third-party software, fonts, services, names and logos retain their respective licenses and ownership. The [Manrope font license](launcher/public/fonts/Manrope-OFL.txt) accompanies the font. Streaming providers control their own services, playback requirements and subscriptions.
