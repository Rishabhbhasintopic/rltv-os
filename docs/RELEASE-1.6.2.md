# RLTV OS 1.6.2 Stable

## Choose where sound plays

In **Settings → Audio → Audio Output Source**, choose your TV’s HDMI / DisplayPort connection or the built-in speakers. If you just connected the cable, turn on the TV and refresh the list. If the new output fails to appear after a profile switch, RLTV tries to restore the previous profile.

## Fine-tune your phone remote

Refresh the remote in your phone browser after updating. Slow swipes give you precise control over small buttons. Faster swipes move the pointer farther. Tap the speed badge in **Trackpad** to set sensitivity from 0.4× to 2.0×. Each browser remembers its own setting.

Highlight Search in a supported app and use **Keyboard → Send**. The phone remote now waits for delayed search fields and keeps your draft if delivery fails. On YouTube TV, open Search before sending.

## Manage SSH from the TV

New installations start with SSH off and the initial password locked. Open **Settings → System → Remote Access → Set SSH password** on the TV. Enter a personal password twice using the TV keyboard. Use 10–128 characters and avoid colons. Choose **Enable SSH** separately if you need remote access.

Updating preserves existing passwords. Use **Change SSH password** and enter your current password to replace it.

## Update and recovery

On RLTV OS 1.5.0 or later, open **Settings → Software Updates**, select **Stable**, check for updates, install 1.6.2 and restart. To go back, choose **Restore** for the previous snapshot and restart. Restoring the software keeps your current password.

For a fresh installation, follow the [USB and Proxmox guide](https://github.com/Rishabhbhasintopic/rltv-os/blob/v1.6.2/docs/INSTALL.md). Back up the target disk first. The installer can erase it. The ISO excludes Widevine, so some protected content may be unavailable.
