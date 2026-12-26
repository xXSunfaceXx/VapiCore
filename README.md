<div align="center">

<p><strong>English</strong> · <a href="README.de.md" lang="de">Deutsch</a></p>

<p>
  <img src="docs/brand/laboratory-banner-git-wiki.svg" alt="" width="720">
</p>

<h1>
  <img src="docs/brand/vapicore-wordmark.svg" alt="VapiCore" width="40%">
</h1>

<p>
  <strong>DIY Mixing Suite for Linux, Windows and macOS</strong><br>
  Create e-liquid recipes, explore flavor pairings and track your stock and costs.
</p>

<p>
  <a href="RELEASE_NOTES.md#v025-beta"><img alt="Beta 0.2.5" src="https://img.shields.io/badge/Beta-0.2.5-2563eb?style=flat"></a>
  <a href="https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Home#languages"><img alt="Wiki in German, English, French and Spanish" src="https://img.shields.io/badge/Wiki-DE%20EN%20FR%20ES-087e77?style=flat"></a>
  <a href="https://github.com/xXSunfaceXx/VapiCore/issues"><img alt="Feedback on GitHub" src="https://img.shields.io/badge/Feedback-Issues-7c3aed?style=flat"></a>
  <a href="LICENSE"><img alt="AGPL v3 or later" src="https://img.shields.io/badge/License-AGPL%20v3%2B-b45309?style=flat"></a>
</p>

<p>
  <a href="docs/screenshots/calculator.png?raw=true" title="Open the calculator at full size"><img src="docs/screenshots/calculator.png" width="48%" alt="Calculator showing the target mix and ingredient amounts in milliliters and grams"></a>&nbsp;
  <a href="docs/screenshots/ingredients.png?raw=true" title="Open the ingredients list at full size"><img src="docs/screenshots/ingredients.png" width="48%" alt="Ingredients with ratings, stock levels and color-coded storage locations"></a><br>
  <a href="docs/screenshots/liquids.png?raw=true" title="Open the e-liquid list at full size"><img src="docs/screenshots/liquids.png" width="48%" alt="E-liquids with color-coded steeping times, prices and storage locations"></a>&nbsp;
  <a href="docs/screenshots/statistics.png?raw=true" title="Open the chart at full size"><img src="docs/screenshots/statistics.png" width="48%" alt="Chart showing ingredient usage over time"></a>
</p>

</div>

## 📥 Downloads · v0.2.5 Beta

| System     | Architecture          | Package                           | Download                                             |
| ---------- | --------------------- | --------------------------------- | ---------------------------------------------------- |
| 🐧 Linux   | x64                   | Flatpak bundle                    | [GitHub][flatpak] · [GitLab][flatpak-gitlab]         |
| 🐧 Linux   | x64                   | AppImage · no installation needed | [GitHub][appimage] · [GitLab][appimage-gitlab]       |
| 🐧 Linux   | x64                   | TAR.GZ · extract and run          | [GitHub][tar] · [GitLab][tar-gitlab]                 |
| 🐧 Linux   | x64                   | Portable ZIP · for USB drives     | [GitHub][linux-zip] · [GitLab][linux-zip-gitlab]     |
| 🪟 Windows | x64                   | Installer (EXE)                   | [GitHub][windows-exe] · [GitLab][windows-exe-gitlab] |
| 🪟 Windows | x64                   | Portable ZIP · for USB drives     | [GitHub][windows-zip] · [GitLab][windows-zip-gitlab] |
| 🍎 macOS   | Intel & Apple Silicon | Universal DMG · **experimental**  | [GitHub][mac] · [GitLab][mac-gitlab]                 |

[Release notes](RELEASE_NOTES.md#v025-beta) · [GitHub releases](https://github.com/xXSunfaceXx/VapiCore/releases) · [GitLab releases](https://gitlab.com/xXSunfaceXx/VapiCore/-/releases)

> **Using 0.2.2 or 0.2.3?** The built-in update check can fail in these versions. Install the latest version manually once. For Flatpak, you can also use the [VapiCore Flatpak Helper][flatpak-helper].

## 🛠️ Installation

[Linux](#linux) · [Windows](#windows) · [macOS](#macos)

### Linux

Choose one of the four packages. To use the commands below, open a terminal in your download folder.

#### Flatpak

Open the `.flatpak` file in Discover or another software center and select **Install**. To install or update from the terminal, run this command.

```sh
flatpak install --user --or-update --bundle ./VapiCore-0.2.5-beta-linux-x64.flatpak
```

🧰 **VapiCore Flatpak Helper** · [GitHub][flatpak-helper] · [GitLab][flatpak-helper-gitlab]

The optional helper lets you install, update, repair or remove VapiCore for your user account from a terminal menu.

#### AppImage

Right-click the file, open **Properties → Permissions** and allow it to run as a program. Double-click the file to start VapiCore.

If you prefer the terminal, make the downloaded file executable once.

```sh
chmod u+x ./VapiCore-0.2.5-beta-linux-x64.AppImage
```

Start VapiCore.

```sh
./VapiCore-0.2.5-beta-linux-x64.AppImage
```

#### TAR.GZ

Extract the archive.

```sh
tar -xzf VapiCore-0.2.5-beta-linux-x64.tar.gz
```

From the same terminal, start VapiCore.

```sh
./VapiCore-0.2.5-beta-linux-x64/VapiCore
```

#### Portable ZIP

Extract the ZIP to a writable drive. Open a terminal in the extracted `VapiCore/Linux-x64` folder and make the AppImage executable.

```sh
chmod u+x ./VapiCore.AppImage
```

Start the portable app.

```sh
./VapiCore.AppImage
```

[Linux installation guide](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Install-on-Linux)

### Windows

#### Installer

Run the downloaded `.exe`, follow the setup wizard and open **VapiCore** from the Start menu.

#### Portable ZIP

In File Explorer, right-click the ZIP and choose **Extract All**. Open the extracted folder and run `VapiCore\Windows-x64\VapiCore.exe`.

[Windows installation guide](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Install-on-Windows)

### macOS

**macOS 13 or later · Experimental**

Use the same **Universal DMG** for **Intel and Apple Silicon** Macs. macOS selects the right version automatically.

1. Quit VapiCore if it’s running. Open the downloaded DMG in Finder.
2. Drag **VapiCore** to **Applications**. If you’re updating, choose **Replace**.
3. Eject the disk image and open **VapiCore** from **Applications**.

**Updating from 0.2.4?** You can use the built-in updater. If it downloads a file ending in `-x64.dmg`, that’s the same Universal DMG under its previous name.

If macOS can’t verify the developer, check the download source and follow [Apple’s guidance](https://support.apple.com/en-us/102445). [More help with macOS](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Install-on-macOS)

We’d appreciate [feedback on FIDO2 and OpenPGP keys](https://github.com/xXSunfaceXx/VapiCore/issues). Testing on physical Macs is still limited. Include your Mac’s chip, macOS version and key model. Keep PINs, key files and personal details private.

## 🧪 From recipe to finished mix

- **Calculator** · See how much of each ingredient to use in milliliters and grams, plus the cost per batch.
- **Flavor map** · Find the flavors you pair most often in your favorite recipes.
- **Storage & shopping list** · Locate your bottles, check stock levels and see what you need for a recipe.
- **Recipe sharing** · Import recipes from All the Flavors or share your own as QR codes.

## 📖 Getting started & help

On first launch, choose an empty folder for a new database or open your existing data folder. If you use the portable ZIP, take the entire `VapiCore` folder with you, including `VapiCore_Data`.

The offline manual is available under **Settings → Manual**.

[Deutsch](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Handbuch) · [English](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/User-Manual) · [Français](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Manuel) · [Español](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Manual-de-usuario) · [Technical help](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Technical-Help)

💬 [Discord](https://discord.gg/Pq2Xt9q2NN) · [GitHub Issues](https://github.com/xXSunfaceXx/VapiCore/issues) · [GitLab Issues](https://gitlab.com/xXSunfaceXx/VapiCore/-/issues)

## 📜 Source code & license

[GitHub](https://github.com/xXSunfaceXx/VapiCore) · [GitLab](https://gitlab.com/xXSunfaceXx/VapiCore) · [Build guide (German)](BUILDING.md)

VapiCore and its original [Vapimoji](licenses/Vapimoji-AGPL-3.0-or-later.txt) are licensed under the [AGPL-3.0 or later](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for other components.

- [All The Flavors](https://alltheflavors.com/) retains all rights to its flavor catalog and logo.
- [Vapicon](https://vapicon.de/) retains all rights to its logo.

[flatpak]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.5-beta/VapiCore-0.2.5-beta-linux-x64.flatpak
[flatpak-gitlab]: https://gitlab.com/xXSunfaceXx/VapiCore/-/releases/v0.2.5-beta/downloads/VapiCore-0.2.5-beta-linux-x64.flatpak
[appimage]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.5-beta/VapiCore-0.2.5-beta-linux-x64.AppImage
[appimage-gitlab]: https://gitlab.com/xXSunfaceXx/VapiCore/-/releases/v0.2.5-beta/downloads/VapiCore-0.2.5-beta-linux-x64.AppImage
[tar]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.5-beta/VapiCore-0.2.5-beta-linux-x64.tar.gz
[tar-gitlab]: https://gitlab.com/xXSunfaceXx/VapiCore/-/releases/v0.2.5-beta/downloads/VapiCore-0.2.5-beta-linux-x64.tar.gz
[linux-zip]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.5-beta/VapiCore-0.2.5-beta-linux-x64-portable.zip
[linux-zip-gitlab]: https://gitlab.com/xXSunfaceXx/VapiCore/-/releases/v0.2.5-beta/downloads/VapiCore-0.2.5-beta-linux-x64-portable.zip
[windows-exe]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.5-beta/VapiCore-0.2.5-beta-win32-x64.exe
[windows-exe-gitlab]: https://gitlab.com/xXSunfaceXx/VapiCore/-/releases/v0.2.5-beta/downloads/VapiCore-0.2.5-beta-win32-x64.exe
[windows-zip]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.5-beta/VapiCore-0.2.5-beta-win32-x64-portable.zip
[windows-zip-gitlab]: https://gitlab.com/xXSunfaceXx/VapiCore/-/releases/v0.2.5-beta/downloads/VapiCore-0.2.5-beta-win32-x64-portable.zip
[mac]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.5-beta/VapiCore-0.2.5-beta-darwin-universal.dmg
[mac-gitlab]: https://gitlab.com/xXSunfaceXx/VapiCore/-/releases/v0.2.5-beta/downloads/VapiCore-0.2.5-beta-darwin-universal.dmg
[flatpak-helper]: https://github.com/xXSunfaceXx/VapiCore-Flatpak-Helper
[flatpak-helper-gitlab]: https://gitlab.com/xXSunfaceXx/vapicore-flatpak-helper
