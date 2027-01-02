# RLTV OS 1.6.4 Stable

## Personalise Home with your remote

Open **Settings → Display** and scroll past the temperature units.

- Choose **Greeting Name** and enter your name. Leave it blank to hide your name.
- Choose **Weather City**, enter a city and press **Done**. Use **Down** to browse the results and **OK** to select the right region. City searches use Open-Meteo and require internet access.
- If you changed the city in an earlier version, **select it again once** so the forecast uses the correct coordinates.

This addresses [issue #6](https://github.com/Rishabhbhasintopic/rltv-os/issues/6).

## Set or change an SSH password

In **Settings → System → Remote Access**, use the arrows and **OK** to enter your password on the TV keyboard. Your phone’s D-pad still works. The phone remote explains why typing pauses during password entry and restores typing when you leave the form. This addresses [issue #7](https://github.com/Rishabhbhasintopic/rltv-os/issues/7).

## Update and recovery

On RLTV OS 1.5.0 or later, open **Settings → Software Updates**, select **Stable** and check for updates. Choose 1.6.4 to install, restart the TV and refresh any open phone remote page. To roll back, select **Restore** for the previous snapshot and restart.

For a fresh installation, [follow the USB and Proxmox guide](https://github.com/Rishabhbhasintopic/rltv-os/blob/v1.6.4/docs/INSTALL.md). Verify the ISO checksum and back up the target disk before installing. Installation can erase the disk.

## Known limitation

The Jellyfin client is unchanged. [Subtitle selection can still lose focus](https://github.com/Rishabhbhasintopic/rltv-os/issues/8) on the 1.6.x client. The Jellyfin Android TV app is planned for RLTV OS 2.0 HORIZON.
