# VapiCore

## v0.2.5 Beta (in development)

If you use 0.2.2 or 0.2.3, install this update manually once. Flatpak users can also use the VapiCore Flatpak Helper.

The macOS build is experimental. We welcome feedback on Intel and Apple Silicon, especially on FIDO2 and OpenPGP hardware keys.

### New Features

- One Universal DMG now runs on Intel and Apple Silicon Macs. The x64 download is an identical copy for older updaters.
- The “My curves” tab is now always available in Ingredient statistics. You no longer need to enable it for each ingredient.
- Empty fields now show examples such as A1 for a storage position or 0 for a number.
- You can now choose bar and line colors in Settings → Colors → Statistics.
- The reset buttons in Settings → Colors now use a circular arrow and show a tooltip on hover.
- The default ingredient table now shows nicotine strength, personal percentages, ATF averages and recommendations, and price. Your saved column settings stay in place.

### Fixes

- Fixed an issue where a missing ingredient hid the calculator totals. The preview now shows amounts, totals and available costs without the missing ingredient.
- Fixed an issue where the disabled nicotine field looked active in premix mode.
- Fixed an issue where an unsaved recipe or form could prevent you from changing the database or profile folder, restoring a backup, locking VapiCore, or installing an update.
- Fixed an issue where the calculator could still show 0 steep days for a new recipe after you saved a different default.
- Fixed an issue where interrupting a restore could leave a readable temporary copy of a backup made before you enabled encryption.
- Fixed an issue where restoring a backup after the current database’s .access.json file was lost or replaced could leave you unable to unlock the database.
- Fixed an issue where a failed backup could leave a stray .access.json file.
- Fixed an issue where mixing from a recipe or premix could show impossible quantities and costs for an unsuitable nicotine base.
- Fixed an issue where mixing from a recipe after deleting an ingredient could show an incorrect weight. If the weight is unknown, you can still mix by volume.
- Fixed an issue where an empty ATF statistics update could change the last update date.
- Fixed an issue where a rejected ATF update could populate an empty local catalog.

### Documentation

- Added [credits](THIRD_PARTY_NOTICES.md#flavor-catalog-and-logos) for the ATF flavor catalog and the All The Flavors and Vapicon logos.

## v0.2.4 Beta

Wer 0.2.2 oder 0.2.3 nutzt, muss dieses Update einmal manuell installieren. Für Flatpak kannst du auch den VapiCore Flatpak Helper verwenden.

### Fixes

- Die Updatesuche kann den Weiterleitungen von GitHub und GitLab wieder folgen und die signierten Updateinformationen prüfen.

## v0.2.3 Beta

### Neuerungen

- Im Quellcodepaket kannst du Berechnungen, Importe und Datenbankfunktionen selbst testen.

### Fixes

- Bei zu vielen Anfragen zeigt die Updatesuche an, wann du die betroffene Quelle wieder nutzen kannst.
- Fehlt bei einem eingetragenen Anteil eine Zutat, zeigt der Rechner die betroffene Zeile und blendet unvollständige Ergebnisse aus.
- Du kannst Einstellungen ändern und Sicherungen erstellen, während im Rechner oder Basenrechner Entwürfe offen sind. Das gilt auch für abgedockte Fenster. Neue Entwürfe bleiben bis zum Speichern im Arbeitsspeicher.

## v0.2.2 Beta

### Korrekturen

- Verschlüsselte Datenbanken lassen sich auch dann wieder öffnen, wenn eine früher verwendete Passwortdatei fehlt.
- Gleichzeitige ATF-Exporte erhalten getrennte Dateinamen. Vorhandene JSON- und CSV-Dateien bleiben erhalten.

### macOS

**Beide macOS-Ausgaben sind experimentell.** Das Einrichten und Entsperren mit echten FIDO2- und OpenPGP-Schlüsseln konnten wir auf Intel und Apple Silicon bisher nur eingeschränkt testen. Wir freuen uns über Erfahrungen mit deinem Mac, besonders zum ersten Start, zu Updates und zur Nutzung von Hardware-Schlüsseln.

Unter **Apple-Menü → Über diesen Mac** findest du die passende Ausgabe.

| Angabe auf deinem Mac       | Datei                                                  |
| --------------------------- | ------------------------------------------------------ |
| Apple-Chip, etwa M1 oder M2 | `VapiCore-0.2.2-beta-darwin-arm64.dmg` (experimentell) |
| Intel-Prozessor             | `VapiCore-0.2.2-beta-darwin-x64.dmg` (experimentell)   |

Wenn etwas nicht funktioniert, erstelle bitte einen [Fehlerbericht auf GitHub](https://github.com/xXSunfaceXx/VapiCore/issues). Nenne die macOS-Version, den Chip, die VapiCore-Version und die Schritte bis zum Fehler. Prüfe Diagnoseberichte vor dem Teilen. Passwörter, PINs, Schlüsseldateien und Datenbanken gehören nicht in einen Fehlerbericht.

### Linux

Wer VapiCore als TAR.GZ verwendet, kann ein geprüftes Update über **Archiv speichern unter …** ablegen. Beende die App, entpacke das neue Archiv in einen eigenen Ordner und starte VapiCore von dort.

Bei Flatpak öffnest du die neue `.flatpak`-Datei mit der Softwareverwaltung. Die bisherige Installation kann bestehen bleiben. Für eine Installation im eigenen Benutzerkonto kannst du auch im Downloadordner diesen Befehl ausführen.

```sh
flatpak install --user --or-update --bundle ./VapiCore-0.2.2-beta-linux-x64.flatpak
```

Nach dem Neustart findest du die Versionsnummer unter **Einstellungen → Info**.
