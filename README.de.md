<div align="center">

<p><a href="README.md" lang="en">English</a> · <strong>Deutsch</strong></p>

<p>
  <img src="docs/brand/laboratory-banner-git-wiki.svg" alt="" width="720">
</p>

<h1>
  <img src="docs/brand/vapicore-wordmark.svg" alt="VapiCore" width="40%">
</h1>

<p>
  <strong>DIY Mixing Suite für Linux, Windows und macOS</strong><br>
  Entwickle Liquidrezepte, vergleiche Aromakombinationen und behalte Bestand und Kosten im Blick.
</p>

<p>
  <a href="RELEASE_NOTES.md#v025-beta"><img alt="Beta 0.2.5" src="https://img.shields.io/badge/Beta-0.2.5-2563eb?style=flat"></a>
  <a href="https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Home#languages"><img alt="Wiki auf Deutsch, Englisch, Französisch und Spanisch" src="https://img.shields.io/badge/Wiki-DE%20EN%20FR%20ES-087e77?style=flat"></a>
  <a href="https://github.com/xXSunfaceXx/VapiCore/issues"><img alt="Feedback auf GitHub" src="https://img.shields.io/badge/Feedback-Issues-7c3aed?style=flat"></a>
  <a href="LICENSE"><img alt="Lizenz AGPL v3 oder neuer" src="https://img.shields.io/badge/Lizenz-AGPL%20v3%2B-b45309?style=flat"></a>
</p>

<p>
  <a href="docs/screenshots/calculator.png?raw=true" title="Rechner in Originalgröße öffnen"><img src="docs/screenshots/calculator.png" width="48%" alt="Rechner mit Zielmix und Mengenangaben in Millilitern und Gramm"></a>&nbsp;
  <a href="docs/screenshots/ingredients.png?raw=true" title="Zutaten in Originalgröße öffnen"><img src="docs/screenshots/ingredients.png" width="48%" alt="Zutaten mit Bewertungen, Beständen und farbigen Lagerplätzen"></a><br>
  <a href="docs/screenshots/liquids.png?raw=true" title="Liquids in Originalgröße öffnen"><img src="docs/screenshots/liquids.png" width="48%" alt="Liquids mit farbig markierter Reifezeit, Preisen und Lagerplätzen"></a>&nbsp;
  <a href="docs/screenshots/statistics.png?raw=true" title="Statistik in Originalgröße öffnen"><img src="docs/screenshots/statistics.png" width="48%" alt="Statistik zum Verbrauch der Zutaten im Zeitverlauf"></a>
</p>

</div>

## 📥 Downloads · v0.2.5 Beta

| System     | Architektur           | Paket                             | Download                                             |
| ---------- | --------------------- | --------------------------------- | ---------------------------------------------------- |
| 🐧 Linux   | x64                   | Flatpak-Installation              | [GitHub][flatpak] · [GitLab][flatpak-gitlab]         |
| 🐧 Linux   | x64                   | AppImage · ohne Installation      | [GitHub][appimage] · [GitLab][appimage-gitlab]       |
| 🐧 Linux   | x64                   | TAR.GZ · zum Entpacken            | [GitHub][tar] · [GitLab][tar-gitlab]                 |
| 🐧 Linux   | x64                   | Portable ZIP · für USB-Sticks     | [GitHub][linux-zip] · [GitLab][linux-zip-gitlab]     |
| 🪟 Windows | x64                   | Installer (EXE)                   | [GitHub][windows-exe] · [GitLab][windows-exe-gitlab] |
| 🪟 Windows | x64                   | Portable ZIP · für USB-Sticks     | [GitHub][windows-zip] · [GitLab][windows-zip-gitlab] |
| 🍎 macOS   | Intel & Apple Silicon | Universal-DMG · **experimentell** | [GitHub][mac] · [GitLab][mac-gitlab]                 |

[Änderungen in dieser Version](RELEASE_NOTES.md#v025-beta) · [GitHub-Releases](https://github.com/xXSunfaceXx/VapiCore/releases) · [GitLab-Releases](https://gitlab.com/xXSunfaceXx/VapiCore/-/releases)

> **Du nutzt noch 0.2.2 oder 0.2.3?** In diesen Versionen kann die Updatesuche fehlschlagen. Installiere die aktuelle Version einmal manuell. Für Flatpak kannst du auch den [VapiCore Flatpak Helper][flatpak-helper] verwenden.

## 🛠️ Installation

[Linux](#linux) · [Windows](#windows) · [macOS](#macos)

### Linux

Wähle eines der vier Pakete. Öffne für die Befehle ein Terminal im Ordner mit der heruntergeladenen Datei.

#### Flatpak

Öffne die `.flatpak`-Datei in Discover oder einem anderen Softwarecenter und wähle **Installieren**. Im Terminal kannst du VapiCore mit diesem Befehl installieren oder aktualisieren.

```sh
flatpak install --user --or-update --bundle ./VapiCore-0.2.5-beta-linux-x64.flatpak
```

🧰 **VapiCore Flatpak Helper** · [GitHub][flatpak-helper] · [GitLab][flatpak-helper-gitlab]

Mit dem optionalen Helper kannst du VapiCore über ein Terminalmenü für dein Benutzerkonto installieren, aktualisieren, reparieren oder entfernen.

#### AppImage

Klicke mit der rechten Maustaste auf die Datei und erlaube unter **Eigenschaften → Berechtigungen** das Ausführen als Programm. Starte VapiCore per Doppelklick.

Wenn du das Terminal bevorzugst, mache die heruntergeladene Datei einmalig ausführbar.

```sh
chmod u+x ./VapiCore-0.2.5-beta-linux-x64.AppImage
```

Starte VapiCore.

```sh
./VapiCore-0.2.5-beta-linux-x64.AppImage
```

#### TAR.GZ

Entpacke das Archiv.

```sh
tar -xzf VapiCore-0.2.5-beta-linux-x64.tar.gz
```

Starte VapiCore im selben Terminal.

```sh
./VapiCore-0.2.5-beta-linux-x64/VapiCore
```

#### Portable ZIP

Entpacke die ZIP-Datei auf ein beschreibbares Laufwerk. Öffne im entpackten Ordner `VapiCore/Linux-x64` ein Terminal und mache das AppImage ausführbar.

```sh
chmod u+x ./VapiCore.AppImage
```

Starte die portable App.

```sh
./VapiCore.AppImage
```

[Installationshilfe für Linux](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Linux-installieren)

### Windows

#### Installer

Öffne die heruntergeladene `.exe`-Datei, folge dem Installationsassistenten und starte **VapiCore** über das Startmenü.

#### Portable ZIP

Klicke im Explorer mit der rechten Maustaste auf die ZIP-Datei und wähle **Alle extrahieren**. Starte im entpackten Ordner `VapiCore\Windows-x64\VapiCore.exe`.

[Installationshilfe für Windows](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Windows-installieren)

### macOS

**Ab macOS 13 · Experimentell**

Für Macs mit **Intel-Prozessor oder Apple Silicon** gibt es eine gemeinsame **Universal-DMG**. macOS wählt beim Start automatisch die passende Version.

1. Beende VapiCore, falls die App läuft. Öffne die heruntergeladene DMG-Datei im Finder.
2. Ziehe **VapiCore** in den Ordner **Programme**. Wähle bei einem Update **Ersetzen**.
3. Wirf das geöffnete Laufwerk im Finder aus und starte **VapiCore** aus dem Ordner **Programme**.

**Update von 0.2.4?** Du kannst die Updatesuche in VapiCore nutzen. Auch wenn der Dateiname auf `-x64.dmg` endet, erhältst du dieselbe Universal-DMG.

Falls macOS den Entwickler nicht verifizieren kann, prüfe die Downloadquelle und beachte [Apples Hinweise](https://support.apple.com/de-de/102445). [Weitere Hilfe zu macOS](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/macOS-installieren)

Wir freuen uns über [Rückmeldungen zu FIDO2 und OpenPGP](https://github.com/xXSunfaceXx/VapiCore/issues). Auf echten Macs konnten wir diese Schlüssel bisher nur eingeschränkt testen. Nenne uns bitte den Chip deines Macs, die macOS-Version und das Schlüsselmodell. Behalte PINs, Schlüsseldateien und persönliche Daten für dich.

## 🧪 Vom Rezept zur fertigen Mischung

- **Rechner** · Berechne die Mengen in Millilitern und Gramm sowie den Preis deiner Mischung.
- **Aromakarte** · Finde heraus, welche Aromen du in deinen Lieblingsrezepten am häufigsten kombinierst.
- **Lager & Kaufliste** · Finde deine Gebinde, prüfe den Bestand und sieh nach, was dir für ein Rezept fehlt.
- **Rezeptaustausch** · Importiere Rezepte von All the Flavors oder teile eigene Rezepte als QR-Bild.

## 📖 Erste Schritte & Hilfe

Wähle beim ersten Start einen leeren Ordner für eine neue Datenbank oder öffne deinen bisherigen Datenordner. Bei der portablen ZIP nimmst du den gesamten Ordner `VapiCore` einschließlich `VapiCore_Data` mit.

Das Handbuch findest du auch offline unter **Einstellungen → Handbuch**.

[Deutsch](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Handbuch) · [English](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/User-Manual) · [Français](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Manuel) · [Español](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Manual-de-usuario) · [Technische Hilfe](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Technische-Hilfe)

💬 [Discord](https://discord.gg/Pq2Xt9q2NN) · [GitHub Issues](https://github.com/xXSunfaceXx/VapiCore/issues) · [GitLab Issues](https://gitlab.com/xXSunfaceXx/VapiCore/-/issues)

## 📜 Quellcode & Lizenz

[GitHub](https://github.com/xXSunfaceXx/VapiCore) · [GitLab](https://gitlab.com/xXSunfaceXx/VapiCore) · [Anleitung zum Eigenbau](BUILDING.md)

VapiCore und die eigenen [Vapimoji](licenses/Vapimoji-AGPL-3.0-or-later.txt) stehen unter der [AGPL-3.0 oder neuer](LICENSE). Für weitere Bestandteile gelten die [Drittanbieterhinweise](THIRD_PARTY_NOTICES.md).

- [All The Flavors](https://alltheflavors.com/) behält alle Rechte am Aromakatalog und am ATF-Logo.
- [Vapicon](https://vapicon.de/) behält alle Rechte am Vapicon-Logo.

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
