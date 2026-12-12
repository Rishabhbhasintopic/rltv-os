# RLTV OS · 1.5 Beta 2

RLTV OS turns a 64-bit Intel or AMD PC into a TV system. Connect the PC to a display over HDMI and use a remote to move between streaming apps, local media and settings. The system runs Debian 13, a React launcher, Chromium web apps and native Kodi.

This repository contains the open-source snapshot for version `1.5.0-beta.2`. Read the [release notes](docs/RELEASE-1.5-BETA-2.md) for the upgrade path, changes and restore procedure.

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

The released amd64 Beta 2 archive has SHA-256 `b172a5e043ebf0e27dca866cfb9f9fb05b1801436467aa28c82959633d98d443`. Install updates through **Settings → Software Updates** on a supported device. A matching recovery snapshot is required for rollback.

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

The Web Storage flag lets Vitest use jsdom storage on newer Node versions. The production build and all 22 launcher tests passed with Node 26.0.0.

## What the snapshot includes

The [installer](installer), [build scripts](scripts), [system services](system/services) and [tests](tests) accompany the runtime source. The optional uBlock Origin Lite bundle is available separately from [its upstream project](https://github.com/gorhill/uBlock). The development checkout used version `2026.1127.1828`. The launcher checks for its manifest in `system/app-adapter/ublock-origin-lite/` and works without it.

This snapshot omits private development history, lab configuration, deployment state, signing secrets, old website builds and test screenshots. It replaces machine-specific paths and network addresses with portable defaults. The development QEMU and Compose examples bind to localhost.

Running `python3 scripts/build-beta-ota.py` at the repository root after the launcher build produces an unsigned package. In our comparison, 76 of its 78 files matched the release byte for byte, including the compiled launcher. The two differences were the two installed copies of `rltv-launch-app`, where a workstation-specific fallback path was replaced with a relative path. The archive checksum therefore differs. A self-built package cannot be installed as an official signed update.

## License

RLTV OS project code is available under the [MIT License](LICENSE). Third-party software, fonts, services, names and logos retain their respective licenses and ownership. The [Manrope font license](launcher/public/fonts/Manrope-OFL.txt) accompanies the font. Streaming providers control their own services, playback requirements and subscriptions.
