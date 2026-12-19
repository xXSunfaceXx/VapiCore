# VapiCore

## v0.2.4 Beta (in Entwicklung)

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
