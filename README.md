# RLTV OS · 1.5 Stable

RLTV OS turns a 64-bit Intel or AMD PC into a TV system. Connect the PC to a display over HDMI and use a remote to move between streaming apps, local media and settings. The system runs Debian 13, a React launcher, Chromium web apps and native Kodi.

**[Download RLTV OS 1.5 Stable](https://github.com/Rishabhbhasintopic/rltv-os/releases/tag/v1.5.0)** · [Installer R2 ISO](https://github.com/Rishabhbhasintopic/rltv-os/releases/download/v1.5.0/RL-TV-OS-1.5.0-r2-amd64.iso) · [USB and Proxmox guide](docs/INSTALL.md) · [Release and recovery](docs/RELEASE-1.5.md)

Already running 1.1.2 or later? Open **Settings → Software Updates**, select **Stable** and check for **1.5.0**. Beta 3 testers can use the same steps. The signed update keeps profiles and settings. Use **Restore** with your recovery snapshot to go back.

For a new installation, use Installer R2 and try the live USB session first. On the disk confirmation screen, press Right or Down to select Install, then Enter or OK. The Y shortcut is disabled. **Back up the target disk before installing. The installer can erase it.** The ISO excludes Widevine, so some services with protected content may be unavailable.

This open-source snapshot covers version `1.5.0`, including the redesigned Settings and Quick controls, customizable screensaver and the fix for slow display probes.

## See RLTV OS in 30 seconds

<a href="https://youtu.be/qfGC5WWodf0"><img src="https://rltv.rishabhslab.in/videos/rltv-os-1-5.jpg" alt="Play the RLTV OS 1.5 Beta 2 tour on YouTube" width="72%"></a>
<a href="https://www.youtube.com/shorts/EuGIS0XrKm8"><img src="https://rltv.rishabhslab.in/videos/rltv-shorts.jpg" alt="Watch the vertical tour on YouTube Shorts" width="22.8%"></a>

[**Watch on YouTube**](https://youtu.be/qfGC5WWodf0) · [Watch the Short](https://www.youtube.com/shorts/EuGIS0XrKm8) · [Rishabh’s Lab channel](https://www.youtube.com/@RishabhsLab) · [Try the interactive demo](https://rltv.rishabhslab.in/)

Which remote or mini PC would you like us to test next? Tell us in the video comments, or [open an issue](https://github.com/Rishabhbhasintopic/rltv-os/issues) with your hardware and the steps to reproduce a problem.

## Follow a button press

1. The [input manager](system/input-manager) handles remote buttons. The [navigation engine](launcher/src/navigation/NavigationEngine.ts) decides where focus moves.
2. The [launcher](launcher/src/App.tsx) renders Home, app previews and settings. The [on-screen keyboard](launcher/src/keyboard/OnScreenKeyboard.tsx) handles typing with the remote.
3. The [app manager](system/app-adapter/rltv_app_manager.py) and [launch script](system/scripts/rltv-launch-app) start apps. The [TV browser extension](system/app-adapter/chromium-tv-extension) adapts web interfaces to remote input.

## Inspect an update

The [OTA client](system/ota/rltv_ota_engine.py) checks the release manifest, verifies the signature against a [public key](system/configuration/ota-signing.pub) and checks the downloaded package. The [apply helper](system/scripts/rltv-ota-apply) manages installation and rollback. The [update server](ota-server) and [recovery tests](scripts/verify-beta-ota.py) are included.

The released amd64 OTA archive has SHA-256 `276e45bc3f948c60e5179ec4db43cd78c961a295596d892d67311ea107d76b67`. You can compare both release files with the [published checksums](docs/RELEASE-1.5.md#sha-256).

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

The Web Storage flag lets Vitest use jsdom storage on newer Node versions. The production build and all 25 launcher tests passed with Node 26.0.0.

## What the snapshot includes

The [installer](installer), [build scripts](scripts), [system services](system/services) and [tests](tests) accompany the runtime source. The optional uBlock Origin Lite bundle is available separately from [its upstream project](https://github.com/gorhill/uBlock). The development checkout used version `2026.1127.1828`. The launcher checks for its manifest in `system/app-adapter/ublock-origin-lite/` and works without it.

This snapshot omits private development history, lab configuration, deployment state, signing secrets, old website builds and test screenshots. It replaces machine-specific paths and network addresses with portable defaults. The development QEMU and Compose examples bind to localhost.

Running `python3 scripts/build-beta-ota.py` from the repository root after the launcher build produces the 1.5.0 package. The archive built from this public snapshot matched the official OTA byte for byte. Only the release server signs the manifest.

The [ISO build script](scripts/build-stable-iso.sh) requires a Linux build host, root, the checksum-pinned 1.3.0 installer as a Debian base, the launcher build and the OTA archive. ISO creation embeds timestamps. Use the published SHA-256 to verify the distributed image.

## License

RLTV OS project code is available under the [MIT License](LICENSE). Third-party software, fonts, services, names and logos retain their respective licenses and ownership. The [Manrope font license](launcher/public/fonts/Manrope-OFL.txt) accompanies the font. Streaming providers control their own services, playback requirements and subscriptions.
