# VapiCore selbst bauen

Du kannst aus dem Quellcode ein eigenes Paket für deinen Rechner erstellen. Dafür brauchst du Internet, Schreibrechte im entpackten Projektordner und Platz für die Werkzeuge und Zwischendateien. Du brauchst weder ein Konto für die Veröffentlichung noch einen Signierschlüssel.

1. Lade den Quellcode der gewünschten Version aus dem [GitHub-Projekt](https://github.com/xXSunfaceXx/VapiCore) oder dem [GitLab-Projekt](https://gitlab.com/xXSunfaceXx/VapiCore) herunter. Entpacke das Archiv vollständig in einen **eigenen, leeren Ordner**. Auch eine Arbeitskopie mit eigenen Änderungen funktioniert.
2. Öffne in diesem Ordner ein Terminal. Du solltest dort diese Datei und `package.json` sehen. Verwende dein normales Benutzerkonto. Prüfe bei fremden Quellkopien zuerst die Skripte.
3. Wähle unten dein Betriebssystem. Der erste Befehl überprüft die Werkzeuge. Der zweite richtet fehlende Abhängigkeiten nach Rückfrage ein und baut das Paket. Du kannst direkt mit dem zweiten Befehl beginnen.
4. Öffne **`out/`**. Jeder erfolgreiche Lauf legt einen neuen Unterordner mit dem Paket und seiner SHA-256-Prüfsumme an. Den genauen Pfad siehst du am Ende im Terminal. Die App wird weder installiert noch gestartet.

| Ziel auf dem eigenen Rechner       | Format im Befehl | Ergebnis                         |
| ---------------------------------- | ---------------- | -------------------------------- |
| Linux x64 oder ARM64               | `appimage`       | AppImage                         |
| Linux x64 oder ARM64               | `flatpak`        | Flatpak-Einzeldatei              |
| Linux x64 oder ARM64               | `tar`            | TAR.GZ                           |
| Linux x64 oder ARM64               | `portable`       | ZIP mit AppImage                 |
| Windows x64                        | `nsis`           | EXE-Installer                    |
| Windows x64                        | `portable`       | ZIP zum Entpacken                |
| macOS auf Intel oder Apple Silicon | `dmg`            | DMG für den jeweiligen Prozessor |

## Linux

```bash
bash build-linux.sh appimage --check
bash build-linux.sh appimage --install
```

Ersetze `appimage` im Befehl bei Bedarf durch `portable`, `tar` oder `flatpak`. Das Skript unterstützt die Paketmanager APT unter Debian und Ubuntu, DNF unter Fedora und Nobara sowie Pacman unter Arch Linux. Für eine Systeminstallation zeigt es den Befehl vorab. Erst nach deiner Zustimmung kann der Paketmanager das Systempasswort anfordern. Bei anderen Distributionen installierst du die angezeigten Pakete über deine Paketverwaltung. Verwende ein System mit glibc.

- Für alle Formate brauchst du Bash, einen C-Compiler, `ldd`, `pkg-config` und die Entwicklungspakete von libfido2, OpenSSL, GLib und GTK 3 mit `gtk+-unix-print-3.0` für den Druckdialog.
- Für AppImage, TAR.GZ und Portable kommen ein C++-Compiler, Binutils, Make, Patch, curl, file, tar, gzip, bzip2, CMake und Ninja hinzu. Der PIN-Dialog benötigt Wayland einschließlich Scanner und Protokollen, xkbcommon, Cairo, Pango sowie X11, Xext, Xrender, Xft, Xinerama, Xcursor und Xfixes samt Headern.
- Für Flatpak brauchst du Flatpak und entweder `flatpak-builder` oder `org.flatpak.Builder`. Der Build verwendet `org.freedesktop.Platform`, `org.freedesktop.Sdk` und `org.electronjs.Electron2.BaseApp` im Zweig `25.08`. Fehlen Komponenten, kann das Skript sie über ein bereits für deinen Benutzer eingerichtetes [Flathub](https://flathub.org/setup) installieren. Du kannst die Komponenten auch selbst bereitstellen.

## Windows

Öffne im Projektordner die 64-Bit-Version von PowerShell oder der Eingabeaufforderung. Für das portable ZIP führe beide Befehle nacheinander aus.

```powershell
.\build-windows.cmd portable -Check
.\build-windows.cmd portable -Install
```

Für den Installer ersetze `portable` durch `nsis`. Du kannst die PowerShell-Ausführungsrichtlinie unverändert lassen. Der Build benötigt das .NET Framework 4.x mit `csc.exe`. Für den vorübergehenden Download von Node.js nutzt der Starter Windows PowerShell 5.1, `curl.exe` und `tar.exe` aus Windows.

- Das Skript kann [MSYS2](https://www.msys2.org/) über WinGet anfordern. Standardordner ist `C:\msys64`. Bei einem anderen Installationsort setze vorab in PowerShell z. B. `$env:MSYS2_ROOT = 'D:\msys64'`. Der Pfad zu MSYS2 darf keine Leerzeichen enthalten.
- Falls MSYS2 beim Aktualisieren zum Schließen der Terminals auffordert, öffne danach ein neues MSYS2-Terminal und führe dort noch einmal `pacman -Syu` aus. Wiederhole anschließend den Build im Projektordner.
- Die UCRT64-Werkzeuge umfassen GCC mit C++, Binutils, pkgconf, CMake, Ninja, libfido2, OpenSSL und libcbor. Der PIN-Dialog verwendet außerdem die MSYS2-Werkzeuge Bash, Make, Patch, diff, which, file, tar, gzip, bzip2 und curl.

## macOS

```bash
bash build-macos.sh dmg --check
bash build-macos.sh dmg --install
```

Starte auf einem Apple-Chip ein natives Terminal. Auf Intel wird die x64-Ausgabe gebaut. Die App setzt mindestens macOS 13 voraus.

- Wenn die Apple-Entwicklerwerkzeuge fehlen, kann das Skript den Installationsdialog für die Xcode Command Line Tools öffnen. Schließe die Installation ab und wiederhole den Befehl.
- Mit [Homebrew](https://brew.sh/) am Standardort kann das Skript CMake, Ninja, pkgconf, libfido2, OpenSSL und libcbor installieren. Fehlt Homebrew, richte es selbst ein oder stelle die genannten Werkzeuge und Bibliotheken manuell bereit.
- Der gemeinsame Build lädt bei Bedarf das festgelegte Sparkle-Archiv und prüft Größe und SHA-256 vor der Verwendung. Die lokale App erhält eine Ad-hoc-Signatur. Das DMG enthält keinen offiziellen Updatezugang und wird weder signiert noch notarisiert.

## Was wird installiert?

**Nur prüfen** mit `--check` oder `-Check` kontrolliert Node.js, npm und die erkennbaren Systemwerkzeuge. Es startet keine Paketinstallation. Wenn Node.js fehlt, endet die Prüfung mit einem Hinweis. Ein erfolgreicher Check kann beispielsweise die Erreichbarkeit aller Downloads und das spätere Kompilieren nicht garantieren.

**Einrichten und bauen** mit `--install` oder `-Install` fragt vor jedem vorgeschlagenen Systembefehl nach. Du kannst mit `j` oder `y` zustimmen. Eingabe ohne Antwort bricht ab. Ein Systempaket bleibt nach dem Build installiert. Für Betriebssystemdialoge gelten die dort angezeigten Optionen.

**Nur bauen** ohne Zusatzoption setzt die Systemwerkzeuge voraus. Die Skripte installieren bei jedem Build die Projektabhängigkeiten aus `package-lock.json` mit `npm ci`. Dabei wird der bisherige Inhalt von `node_modules/` ersetzt. Auch `dist/` ist ein Arbeitsordner. Eigene Dateien gehören in keinen der beiden Ordner.

Empfohlen ist Node.js 24 LTS mit npm. Unterstützt sind Node.js 22 ab 22.13 sowie Versionen ab 24 in der Architektur des Rechners. Fehlt eine passende Installation, bietet der Einrichtungsmodus [Node.js 24.24.0](https://nodejs.org/dist/v24.24.0/) für diesen Lauf an. Das Skript prüft das Archiv mit den [hinterlegten Prüfsummen](scripts/build-node.sha256), entpackt es vorübergehend und stellt die bisherige Umgebung wieder her. Auf Linux und macOS müssen dazu curl, tar, gzip und sha256sum oder shasum bereits vorhanden sein.

## Tests im Quellarchiv

Mit Node.js 24 und npm kannst du die Berechnungen, die Erkennung fehlender Zutaten, Preise, Bestandsprüfungen und den Rezeptimport ohne App-Fenster prüfen. Öffne ein Terminal im entpackten Quellarchiv. Der erste Befehl lädt die Abhängigkeiten und ersetzt einen vorhandenen Ordner `node_modules`. Nach der Einrichtung reicht `npm test`.

```sh
npm ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund
npm test
```

Für die Datenbanktests brauchst du zusätzlich eine von Electron unterstützte Umgebung. Beim ersten Lauf kann Electron seine Laufzeit herunterladen.

```sh
npm run test:native
```

Die Datenbanktests legen temporäre Profile mit Beispieldaten an. Sie prüfen unter anderem Bestandsabzüge, wiederholte Buchungsaufträge und die Wiederherstellung aus einer Sicherung. Deine eigenen Daten brauchst du dafür nicht. Unter Windows kannst du in PowerShell `npm.cmd` statt `npm` verwenden.

## Direkt mit npm

Bei vorhandenem Node.js und eingerichteten Systemwerkzeugen kannst du nach einmaliger Einrichtung mehrere Formate bauen. Hier ist ein Beispiel für Linux.

```sh
npm run build:check -- appimage
npm ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund
npm run build:appimage
npm run build:portable
```

Für Windows kannst du in PowerShell `npm.cmd run build:check -- portable`, danach denselben Installationsbefehl mit `npm.cmd ci` und dann `npm.cmd run build:portable` nutzen. Für macOS wähle `dmg`. Mit `node scripts/build-prerequisites.mjs portable --install` kannst du die Installation der Systemwerkzeuge separat aufrufen. Ersetze `portable` durch das gewünschte Format aus der Tabelle.

Die Befehle `build:appimage`, `build:tar`, `build:flatpak`, `build:portable`, `build:nsis` und `build:dmg` rufen denselben Ablauf auf wie `npm run build:local -- <format>`. Wiederhole `npm ci` nach einem Wechsel der Abhängigkeiten. Kopiere `node_modules` nie zwischen Betriebssystemen.

## Prüfen und aktualisieren

Für eine Prüfung der fertigen Datei öffne im Unterordner von `out/` ein Terminal. Unter Linux prüft `sha256sum -c *.sha256` die Datei. Unter macOS verwende `shasum -a 256 -c *.sha256`. Unter Windows vergleiche in PowerShell etwa `Get-FileHash *.zip -Algorithm SHA256` mit dem Inhalt der passenden Datei mit der Endung `.sha256`.

Die Prüfsumme gilt für deinen lokalen Build. Sie dient zur Kontrolle nach dem Kopieren. Das Ergebnis kann sich vom offiziellen Paket unterscheiden. Eigene Builds verwenden keine offiziellen App-Updates. Lade für eine neue Version wieder den gewünschten Quellstand herunter und baue ihn erneut. Für einen ersten Test empfiehlt sich eine separate Testdatenbank, da die gebaute App vorhandene VapiCore-Profile erkennen kann.
