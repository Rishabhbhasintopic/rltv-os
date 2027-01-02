# RLTV OS phone remote

The Dynamic Remote Capsule is available in **1.6.4 Stable**. In **Settings → Software Updates**, select **Stable**, check for updates, install 1.6.4 and restart. Refresh the remote page on your phone. To undo the update, select **Restore** for the previous snapshot and restart.

## Pair a phone

1. Connect the phone and TV to the same trusted home network. The TV can use Ethernet.
2. Scan the QR code beside the day/night button on Home. It works without a USB remote. Select the code for a larger view. When a phone is connected, select the phone icon and choose **Add another device**.
3. Open the page in your phone browser. Bookmark the page after it connects. Each invitation expires after two minutes or one pairing. Scan the new code if the old one expires.

The TV serves the remote locally over HTTP. Use it only on a trusted LAN. Anyone with network access who can see the current QR code can pair. Keep the code out of screenshots and avoid guest Wi-Fi with client isolation. Never forward the TV port to the internet.

## Remote & Accessories

In **Settings → Remote & Accessories → Phone Remote**, use Up and Down to move, OK to cycle a preference, and Back to return. Changes save in the existing Home settings.

- **Automatic** shows the code until a phone connects. **Always Visible** keeps it available for another phone. Both keep pairing accessible without another remote.
- **Titanium** uses a dark pattern on silver. **Graphite** uses a light pattern on dark gray and needs a camera that reads inverted codes. **High Contrast** uses black on white. Test the camera before relying on Graphite as your sole input method.
- **QR Size** adjusts Home and the enlarged pairing view. Other header views stay at the standard size to leave room for their content.
- **Connection Notifications** controls the brief confirmation. A mint dot marks one live phone, and a badge counts multiple phones. Numbered labels represent active credentials. Tabs sharing the same saved key count once.
- Choose **Disconnect** twice to revoke one phone. On the phone, choose **Disconnect this phone**. Leaving the tab temporarily allows a six-second reconnection window after loss is detected. After a longer absence, reopening the saved remote can reconnect without scanning.

The service accepts an optional `RLTV_PHONE_GRACE_SECONDS` value from 5 to 8. Only saved pairing keys (hashed) and preferences persist. Presence and numbered device labels reset on service restart.

## Controls

Tap arrows, hold to repeat, or choose **Swipe** and tap the pad to select. Use Home to exit an app. The sliders open Quick Controls. Hold either end of the volume rocker to repeat. The pointer toggles web pointer mode in supported web apps. Media controls depend on the player.

In apps, the D-pad, OK, Back and media buttons use the TV’s virtual keyboard. This lets app menus and players respond to the same key presses as a physical keyboard. If a web page has no keyboard navigation, switch to **Trackpad** and tap the control.

**Commands** accepts text such as “Open Netflix”. **Send link** opens a website or a YouTube video on the TV.

## Trackpad and phone keyboard

Reload the phone page after updating. **Trackpad** moves the TV mouse. Tap for a left click, use two fingers to scroll or tap with two fingers to right-click. There are separate left and right click buttons too. **Swipe** still moves D-pad focus. The separate pointer shortcut still toggles web navigation mode.

Select a text field on the TV or open the TV keyboard. On your phone, tap **Keyboard**, type or paste a single line and press **Send**. **Enter** submits where supported. **Backspace** edits the phone draft first, then the TV field once the draft is empty. Each send is limited to 512 characters.

The launcher and supported Chromium forms accept Unicode. Native player input uses a virtual US keyboard. Check that the player’s text field is active before sending. Embedded frames, protected fields and apps with their own keyboard controls may restrict typing. The remote cannot type into a device being mirrored.

Use only a trusted LAN. The phone page uses local HTTP. Avoid sending passwords or other sensitive information. Web and launcher text is handed to the foreground receiver on the TV through a single-use local request. The WebSocket notification contains no typed text.

## Enter an SSH password

In **Settings → System → Remote Access**, select the password control. Phone typing pauses while the TV asks for your SSH password. Use the phone’s D-pad or a physical remote to highlight each character on the TV keyboard and press **OK**. When changing a password, enter the current one first. Enter the new password twice to confirm it.

Phone typing resumes when you leave password entry. If you still see the old phone keyboard after updating, refresh the remote page.

## Pairing and recovery

The phone saves its own key in browser storage. The TV remembers up to 16 phones. If the TV address changes or the browser clears site data, scan again. A phone that already has the remote open can also use the manual PIN from Connectivity.

To revoke saved phones and change the PIN, choose **Settings → Connectivity → Disconnect all phones & change PIN** and press OK again within six seconds. This also disconnects the current remote. Scan the new code on Home to reconnect.

## Trackpad speed and search in 1.6.2

Refresh the paired remote in your phone browser. In Trackpad, tap the speed badge in the top-right corner to adjust sensitivity from 0.4× to 2.0×. Reset returns to 1.0×. Each browser remembers its own preference. The slider affects pointer movement only. Slow movement is for precision and quick swipes cross more of the display.

Select a search box on the TV before pressing Send. The launcher and Chromium extension acknowledge delivery after applying the edit. If focus changes during delivery, check the TV before retrying. Close the keyboard, refocus with the trackpad and reopen Keyboard. Unsent text stays in memory until you send it, reload, or disconnect. A lost network reply can leave a draft even when the TV received the text. Native Kodi and Jellyfin use virtual keyboard events and cannot confirm the contents of a field.
