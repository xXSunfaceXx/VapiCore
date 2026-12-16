<h1 align="center">
  <img src="resources/vapicore.png" alt="" width="68" height="68"><br>
  VapiCore
</h1>

<p align="center">
  <strong>DIY Mixing Suite für Linux, Windows und macOS</strong><br>
  Entwickle Liquidrezepte, vergleiche Aromakombinationen und behalte Bestand und Kosten im Blick.
</p>

<p align="center">
  <a href="RELEASE_NOTES.md"><img alt="Beta 0.2.1" src="https://img.shields.io/badge/Beta-0.2.1-2563eb?style=flat"></a>
  <a href="https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Home#languages"><img alt="Wiki auf Deutsch, Englisch, Französisch und Spanisch" src="https://img.shields.io/badge/Wiki-DE%20EN%20FR%20ES-087e77?style=flat"></a>
  <a href="https://github.com/xXSunfaceXx/VapiCore/issues"><img alt="Feedback auf GitHub" src="https://img.shields.io/badge/Feedback-Issues-7c3aed?style=flat"></a>
  <a href="LICENSE"><img alt="Lizenz AGPL v3 oder neuer" src="https://img.shields.io/badge/Lizenz-AGPL%20v3%2B-b45309?style=flat"></a>
</p>

<p align="center">
  <a href="docs/screenshots/calculator.png?raw=true" title="Rechner in Originalgröße öffnen"><img src="docs/screenshots/calculator.png" width="48%" alt="Rechner mit Zielmix und Mengenangaben in Millilitern und Gramm"></a>&nbsp;
  <a href="docs/screenshots/ingredients.png?raw=true" title="Zutaten in Originalgröße öffnen"><img src="docs/screenshots/ingredients.png" width="48%" alt="Zutaten mit Bewertungen, Beständen und farbigen Lagerplätzen"></a><br>
  <a href="docs/screenshots/liquids.png?raw=true" title="Liquids in Originalgröße öffnen"><img src="docs/screenshots/liquids.png" width="48%" alt="Liquids mit farbig markierter Reifezeit, Preisen und Lagerplätzen"></a>&nbsp;
  <a href="docs/screenshots/statistics.png?raw=true" title="Statistik in Originalgröße öffnen"><img src="docs/screenshots/statistics.png" width="48%" alt="Statistik zum Verbrauch der Zutaten im Zeitverlauf"></a>
</p>

## 📥 Downloads · v0.2.1 Beta

| System                   | Paket                                     | Download                     |
| ------------------------ | ----------------------------------------- | ---------------------------- |
| 🐧 Linux · x64           | Über die Softwareverwaltung installieren  | [Flatpak][flatpak]           |
| 🐧 Linux · x64           | Eine einzelne Datei direkt starten        | [AppImage][appimage]         |
| 🐧 Linux · x64           | In einen eigenen Programmordner entpacken | [TAR.GZ][tar]                |
| 🐧 Linux · x64           | App und Daten auf dem USB-Stick mitnehmen | [Portable ZIP][linux-zip]    |
| 🪟 Windows · x64         | Mit Eintrag im Startmenü installieren     | [Installer EXE][windows-exe] |
| 🪟 Windows · x64         | App und Daten auf dem USB-Stick mitnehmen | [Portable ZIP][windows-zip]  |
| 🍎 macOS · Apple Silicon | M-Serie · **experimentell**               | [DMG für ARM64][mac-arm]     |
| 🍎 macOS · Intel         | Intel-Prozessor · **experimentell**       | [DMG für x64][mac-intel]     |

[flatpak]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.1-beta/VapiCore-0.2.1-beta-linux-x64.flatpak
[appimage]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.1-beta/VapiCore-0.2.1-beta-linux-x64.AppImage
[tar]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.1-beta/VapiCore-0.2.1-beta-linux-x64.tar.gz
[linux-zip]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.1-beta/VapiCore-0.2.1-beta-linux-x64-portable.zip
[windows-exe]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.1-beta/VapiCore-0.2.1-beta-win32-x64.exe
[windows-zip]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.1-beta/VapiCore-0.2.1-beta-win32-x64-portable.zip
[mac-arm]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.1-beta/VapiCore-0.2.1-beta-darwin-arm64.dmg
[mac-intel]: https://github.com/xXSunfaceXx/VapiCore/releases/download/v0.2.1-beta/VapiCore-0.2.1-beta-darwin-x64.dmg

[Alle Versionen](https://github.com/xXSunfaceXx/VapiCore/releases) · [Versionshinweise](RELEASE_NOTES.md) · [Selbst bauen](BUILDING.md)

> **Nutzt du einen Mac?** Auf Intel und Apple Silicon konnten wir das Einrichten und Entsperren mit echten FIDO2- und OpenPGP-Schlüsseln bisher nur eingeschränkt testen. Wir freuen uns über [Rückmeldungen und Fehlerberichte](https://github.com/xXSunfaceXx/VapiCore/issues). Hilfreich sind dein Mac-Chip, die macOS-Version, das Schlüsselmodell und der Schritt, bei dem etwas auffällt. Bitte behalte PINs, Schlüsseldateien und persönliche Daten für dich.

## 🧪 Vom Rezept zur fertigen Mischung

- **Rechner** · Gib deine Zielmenge ein und lies für jede Zutat Volumen und Gewicht ab. Aus deinen Preisen berechnet VapiCore die Kosten der Mischung.
- **Aromakarte** · Wähle ein oder mehrere Aromen und entdecke, welche Kombinationen in deinen Lieblingsrezepten vorkommen.
- **Lager & Kaufliste** · Sieh nach, wie viel in den einzelnen Gebinden steckt, wo sie liegen und welche Aromen für ein Rezept fehlen.
- **Rezeptaustausch** · Importiere Rezepte von All the Flavors oder teile ein eigenes Rezept als QR-Bild.

## 🛠️ Installation

### 🐧 [Linux](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Linux-installieren)

**Flatpak** · Öffne die Datei mit deiner Softwareverwaltung und wähle **Installieren**. Wenn Flatpak eingerichtet ist, kannst du im Downloadordner auch diesen Befehl für die Installation oder ein Update verwenden.

```sh
flatpak install --user --or-update --bundle ./VapiCore-0.2.1-beta-linux-x64.flatpak
```

🧰 Der [VapiCore Flatpak Helper](https://github.com/xXSunfaceXx/VapiCore-Flatpak-Helper) ist als optionales Terminalmenü für Installation, Updates und Deinstallation geplant. Er folgt nach dem Beta-Start.

**AppImage** · Erlaube in den Dateieigenschaften das Ausführen als Programm und öffne die Datei per Doppelklick.

**TAR.GZ** · Entpacke das Archiv im Downloadordner und starte im entpackten Programmordner `VapiCore`. Zum Entpacken im Terminal genügt dieser Befehl.

```sh
tar -xzf VapiCore-0.2.1-beta-linux-x64.tar.gz
```

**Portable ZIP** · Entpacke das gesamte Archiv auf ein beschreibbares Laufwerk. Mache `VapiCore/Linux-x64/VapiCore.AppImage` ausführbar und starte die Datei.

### 🪟 [Windows](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Windows-installieren)

**Installer** · Öffne die EXE, folge dem Assistenten und starte VapiCore über das Startmenü.

**Portable ZIP** · Wähle im Explorer **Alle extrahieren** und starte im entpackten Ordner `VapiCore\Windows-x64\VapiCore.exe`.

### 🍎 [macOS ab Version 13](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/macOS-installieren)

Öffne ** → Über diesen Mac**. Wähle für einen Apple-Chip **ARM64**, für einen Intel-Prozessor **x64**. Öffne das DMG, ziehe **VapiCore** nach **Programme** und starte die App von dort.

## 📖 Erste Schritte & Hilfe

Wähle beim ersten Start einen leeren Ordner für eine neue Datenbank oder öffne deinen bisherigen Datenordner. Bei der portablen Ausgabe entsteht `VapiCore_Data` neben dem Programmordner. Nimm den gesamten Ordner `VapiCore` mit.

Das Handbuch findest du auch offline unter **Einstellungen → Handbuch**.

[Deutsch](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Handbuch) · [English](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/User-Manual) · [Français](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Manuel) · [Español](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Manual-de-usuario) · [Technische Hilfe](https://github.com/xXSunfaceXx/VapiCore-Wiki/wiki/Technische-Hilfe)

💬 [Discord](https://discord.gg/Pq2Xt9q2NN) · [GitHub Issues](https://github.com/xXSunfaceXx/VapiCore/issues) · [GitLab Issues](https://gitlab.com/xXSunfaceXx/VapiCore/-/issues)

## 📜 Quellcode & Lizenz

[GitHub](https://github.com/xXSunfaceXx/VapiCore) · [GitLab](https://gitlab.com/xXSunfaceXx/VapiCore) · [Anleitung zum Eigenbau](BUILDING.md)

VapiCore und die projekteigenen [Vapimoji](licenses/Vapimoji-AGPL-3.0-or-later.txt) stehen unter der [AGPL-3.0 oder neuer](LICENSE). Für weitere Bestandteile gelten die [Drittanbieterhinweise](THIRD_PARTY_NOTICES.md).
