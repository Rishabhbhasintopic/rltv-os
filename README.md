# RLTV OS · Turn a spare PC into a smart TV

Plug a 64-bit Intel or AMD PC into your TV over HDMI. Boot RLTV from USB, scan the QR code on Home and use your phone as the remote. It runs in your phone’s browser. You can even type a search instead of picking letters with the D-pad.

> **[Join the RLTV 2.0 HORIZON early test →](https://rltv.rishabhslab.in/test/?src=github)**
>
> Got a spare x86-64 PC or VM? Help test setup, mirroring, audio and the phone remote. Confirm your email to join the list. Private build invitations go out separately. Please keep email addresses out of public issues.

**[Try the interactive demo](https://rltv.rishabhslab.in/#demo)** · [Download 1.6.3 Stable](https://github.com/Rishabhbhasintopic/rltv-os/releases/tag/v1.6.3) · [Install from USB or in Proxmox](docs/INSTALL.md)

[![RLTV OS 1.6.3 Stable. A mini PC connected to a television. Open the interactive launcher demo.](docs/rltv-preview.jpg)](https://rltv.rishabhslab.in/#demo)

**Want to save this build for the weekend?** Click **Star** at the top of this page. If you try it, [share your hardware results](https://github.com/Rishabhbhasintopic/rltv-os/issues/new?template=hardware.yml) so the next person with the same PC knows what to expect.

## What you can use today

| On your TV | In 1.6.3 Stable |
| --- | --- |
| Watch | Open Jellyfin and Kodi natively, mirror your screen or launch streaming sites in Chromium. |
| Control | Use a USB remote or a [phone with a D-pad, keyboard and trackpad](docs/PHONE-REMOTE.md). Adjust sensitivity or swipe faster to cover more distance. |
| Set up | Arrange apps on Home, choose HDMI audio or built-in speakers, and manage SSH from Settings. |
| Update | Install signed updates from Settings and restore the previous snapshot if needed. |

RLTV uses Debian 13 and a React launcher. The project code is [MIT licensed](LICENSE). Streaming services may require subscriptions. The ISO excludes Widevine, so some protected content may be unavailable.

### Try it without installing

Use the [browser demo](https://rltv.rishabhslab.in/#demo) to explore the launcher with the arrow keys. The demo uses sample content. To test playback on your hardware, use a spare x86-64 PC with at least 2 GB of RAM.

1. Download the [1.6.3 amd64 ISO](https://github.com/Rishabhbhasintopic/rltv-os/releases/download/v1.6.3/RL-TV-OS-1.6.3-amd64.iso) and [verify its checksum](docs/INSTALL.md#check-your-download).
2. Follow the [USB guide](docs/INSTALL.md#make-a-bootable-usb) and boot the live session. **Flashing erases the USB drive. Back up the target disk before installing.**
3. Connect your phone to the same trusted network as the TV and scan the code on Home. [Watch the phone remote in 30 seconds](https://www.youtube.com/shorts/TavB8YGLOfo) or [read the pairing guide](https://rltv.rishabhslab.in/watch/phone-remote/).

Already on 1.5.0 or later? Open **Settings → Software Updates → Stable** and check for 1.6.3. [Read the upgrade and recovery notes](docs/RELEASE-1.6.3.md) · [Browse all versions](https://rltv.rishabhslab.in/releases/)

## New in 1.6.3

Save titles in **Search → Watchlist**, choose **English** or **हिन्दी** under
**Settings → System → Overview**, and adjust the Home clock, motion, text size,
weather and TV sleep timer in **Settings → Display**.
[See what changed and how to update](docs/RELEASE-1.6.3.md).

## Coming soon · RLTV 2.0 HORIZON

[Watch the 32-second teaser](https://youtu.be/WGQEyzuWMa8) for Continue Watching, private listening through your phone, Live TV, USB and network media, and animated Pixel Buddies. [Explore the preview](https://rltv.rishabhslab.in/#horizon). The public source and stable download are still **1.6.3**.

## Help improve RLTV

New here? Read the [beginner guide](docs/BEGINNER-GUIDE.md) or use the
[hardware and remote test sheet](docs/HARDWARE-TESTING.md) to report results.
See [community display and media controls](docs/COMMUNITY-FEATURES.md) for
weather, watchlist, display preferences and the TV sleep timer.

- **Testers** can [report a working setup or a problem](https://github.com/Rishabhbhasintopic/rltv-os/issues/new?template=hardware.yml). Keep private information and pairing codes out of screenshots.
- **Developers** can [run the launcher locally](#run-the-launcher-locally), trace a button press below and [open a pull request](CONTRIBUTING.md).
- **Homelab builders** can [share the browser demo](https://rltv.rishabhslab.in/#demo) with someone who has a spare PC.

<details>
<summary>Earlier videos · RLTV OS 1.5 Beta 2</summary>

<a href="https://youtu.be/qfGC5WWodf0"><img src="https://rltv.rishabhslab.in/videos/rltv-os-1-5.jpg" alt="Play the RLTV OS 1.5 Beta 2 tour on YouTube" width="72%"></a>
<a href="https://www.youtube.com/shorts/EuGIS0XrKm8"><img src="https://rltv.rishabhslab.in/videos/rltv-shorts.jpg" alt="Watch the vertical tour on YouTube Shorts" width="22.8%"></a>

[**Watch on YouTube**](https://youtu.be/qfGC5WWodf0) · [Watch the Short](https://www.youtube.com/shorts/EuGIS0XrKm8) · [Rishabh’s Lab channel](https://www.youtube.com/@RishabhsLab) · [Try the interactive demo](https://rltv.rishabhslab.in/)

</details>

## Support RLTV

I build and maintain RLTV on my own. It’s free and open source, with no subscription or license key. If RLTV gave an old PC a second life, you can chip in with any amount via UPI.

<p align="center">
  <a href="https://rltv.rishabhslab.in/#support"><img src="docs/rltv-upi.png" width="196" height="196" alt="Scan to support RLTV via UPI"></a><br>
  <strong>UPI ID</strong> &nbsp;<code>rishabhbhasin7777@okicici</code><br>
  <a href="https://rltv.rishabhslab.in/#support">Open on your phone or copy the UPI ID →</a>
</p>

## Follow a button press

1. The [input manager](system/input-manager) handles remote buttons. The [navigation engine](launcher/src/navigation/NavigationEngine.ts) decides where focus moves.
2. The [launcher](launcher/src/App.tsx) renders Home, app previews and settings. The [on-screen keyboard](launcher/src/keyboard/OnScreenKeyboard.tsx) handles typing with the remote.
3. The [app manager](system/app-adapter/rltv_app_manager.py) and [launch script](system/scripts/rltv-launch-app) start apps. The [TV browser extension](system/app-adapter/chromium-tv-extension) adapts web interfaces to remote input.

## Inspect an update

The [OTA client](system/ota/rltv_ota_engine.py) checks the release manifest, verifies the signature against a [public key](system/configuration/ota-signing.pub) and checks the downloaded package. The [apply helper](system/scripts/rltv-ota-apply) manages installation and rollback. The [update server](ota-server) and [recovery tests](scripts/verify-beta-ota.py) are included.

The [1.6.3 release](https://github.com/Rishabhbhasintopic/rltv-os/releases/tag/v1.6.3) includes separate SHA-256 files for the installer and OTA archive. Verify the [installer ISO](docs/INSTALL.md#check-your-download) and the [OTA archive](https://github.com/Rishabhbhasintopic/rltv-os/releases/download/v1.6.3/rltv-os-1.6.3-amd64.tar.gz.sha256) against their respective checksums.

## Automated builds

[Build RLTV Stable](https://github.com/Rishabhbhasintopic/rltv-os/actions/workflows/build.yml) runs on pull requests to `main`, pushes to `main`, version tags and manual runs. The public source targets **1.6.3 Stable for AMD64 PCs**. HORIZON 2.0 and its Raspberry Pi images are separate.

The launcher builds and runs its tests on Ubuntu, Windows and macOS with Node.js 22. Once all three pass, a Debian 13 AMD64 container uses the Linux bundle to create the ISO and unsigned OTA package. It checks both BIOS and UEFI boot entries, extracts the live filesystem and runs the system tests against the built image.

For a test build, select **Run workflow** on `main` and open the completed run’s **Artifacts** section. ISO and unsigned OTA files with SHA-256 checksums remain available for three days on non-PR runs. CI has no release signing key and does not publish releases or deploy updates. Use [official releases](https://github.com/Rishabhbhasintopic/rltv-os/releases) for regular installs.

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

On Debian 13 amd64, build the launcher and prepare the runtime with `python3 scripts/prepare-jellyfin.py`, `python3 scripts/prepare-overlay.py` and `python3 scripts/prepare-mirror.py`. Then run `python3 scripts/build-beta-ota.py` for the unsigned 1.6.3 package. Only the release server signs the manifest.

The [ISO build script](scripts/build-stable-iso.sh) requires a Linux build host, root, the checksum-pinned 1.5.0-r2 installer as a Debian base, the launcher build and the OTA archive. ISO creation embeds timestamps. Use the published SHA-256 to verify the distributed image.

## License

RLTV OS project code is available under the [MIT License](LICENSE). Third-party software, fonts, services, names and logos retain their respective licenses and ownership. The [Manrope font license](launcher/public/fonts/Manrope-OFL.txt) accompanies the font. Streaming providers control their own services, playback requirements and subscriptions.
