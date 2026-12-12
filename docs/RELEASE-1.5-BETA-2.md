# RL TV OS 1.5 Beta 2

This optional amd64 update removes the Android subsystem from RL TV OS. It supports upgrades from version 1.1.2 onward, including Beta 1.

- YouTube opens directly in the TV web interface. Kodi remains native. All ten built-in apps are available without a container or APK.
- The launcher no longer waits for a separate runtime. Package upload, installation, provisioning, background sessions, Android APIs and runtime controls have been removed.
- In **Settings → Applications**, press Down to browse the Open buttons. Use Right for web app restart and cache controls.
- On upgrade the OS blocks the two old services from starting. It backs up and retires the old RL TV integration files on restart when the recovery snapshot is available. It leaves personal files, installed package data, container images and browser profiles alone. It does not purge separately installed Debian packages.

## Install and recover

Open **Settings → Software Updates → Beta**. Check for updates, download, install and restart. Older versions may put Software Updates under System.

To reverse this update, select **Restore** for the prior version, press OK twice and restart. **Restoring Beta 1 also restores its old Android integration.** Recovery requires a matching local snapshot.

If the launcher is unavailable, use an administrator terminal on the updated TV.

```sh
sudo /usr/local/sbin/rltv-ota-apply --rollback && sudo systemctl reboot
```

## Checks

The release was tested with isolated copies of Beta 1, stable 1.3.5 and beta 1.1.2. The recovery checks compare original files and permissions. Remote simulation covers Home and Applications at 720p, 1080p and 4K. Physical TV hardware, provider authentication and streaming playback still require device testing.

The archive is an OTA payload. Use Software Updates to verify the signed manifest and maintain a recovery snapshot.
