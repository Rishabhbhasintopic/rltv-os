# Getting started with RLTV OS

RLTV runs on a 64-bit Intel or AMD PC connected to a TV by HDMI. You can try
the live USB session before installing. A spare PC, display, keyboard and a
USB drive are useful for a first try.

1. Read the [installation guide](INSTALL.md) and download the matching ISO.
2. Compare the download checksum with the value in that guide.
3. Follow the guide to make a bootable USB. **Flashing erases the USB drive.**
4. Boot from USB and choose **Try live**. Check picture, sound and navigation.
5. If you decide to install, back up the target disk first. Installation can
   erase that disk. Follow the confirmation screen in the installation guide.
6. On Home, use a keyboard or follow the [phone remote guide](PHONE-REMOTE.md).

For a virtual machine, use the Proxmox instructions in the installation guide
and attach a new virtual disk. Do not attach a physical host disk.

If something does not work, note the RLTV version, PC model, display connection,
input device and steps to reproduce. Use the [hardware test sheet](HARDWARE-TESTING.md)
to share results.
