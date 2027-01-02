# VapiCore

## v0.2.7 Beta

### New Features

- Plan recipes with flavours from the ATF catalog alongside your own ingredients. Save the recipe before buying, then use the purple plus or search the shopping list for missing flavours. You can mix the recipe once all planned flavours are in your ingredients.
- The calculator now highlights flavours you already own in ATF search results using the same colour and opacity as the shopping list.
- Table filters show selected flavour categories as icons. Open the list to see their names.
- A gold border makes the update bell easier to spot in the footer.
- The recipe drawer now lists missing ATF flavours. When you use stock, it also shows how many more millilitres of each flavour you need for the selected batch size.
- Look for “Make a new batch” in Recipes and “Make from stock” in Premixes. New VapiMoji icons mark the actions for making a batch, creating a label and managing bottles.
- The label editor now opens the entry picker on Recipes for a blank label. Smaller menus leave more of the label visible while you edit.
- VapiCore now reopens the main window at its last size or maximized.

### Fixes

- Fixed an issue where clicking the disabled manufacturer filter in the label editor closed the entry picker.
- Fixed an issue where closing VapiCore right after resizing a column could lose the last adjustment. The last column you resized also keeps its width for longer when space is tight.
- Fixed an issue where narrowing the window made you scroll sideways to see all your columns. The columns and rating stars now shrink to fit, and VapiCore remembers your preferred widths.
- Fixed an issue where the selected sidebar item looked too bright in dark themes. It now has a more subtle blue highlight.

### Installation notes

If you're upgrading from 0.2.5 or earlier, back up your database first. Once upgraded, it requires VapiCore 0.2.6 or later on every device.

If you use 0.2.2 or 0.2.3, install this update manually once. Flatpak users can also use the VapiCore Flatpak Helper.

The macOS build is experimental. We welcome feedback on Intel and Apple Silicon, especially on FIDO2 and OpenPGP hardware keys.

## v0.2.6 Beta

### Important database upgrade

**VapiCore 0.2.5 and earlier cannot open a database upgraded by 0.2.6.** Back up your database before updating. If you use it on several devices, update VapiCore on each one before opening it again.

The first time you open your existing database in 0.2.6, VapiCore automatically saves a backup and upgrades the database format. The new format keeps batch numbers for liquids, premixes and homemade bases even when you reset your statistics.

If an older version reports that the database is incompatible, install VapiCore 0.2.6 or later to open it. To return to 0.2.5, use the backup from before the upgrade. It won't include later changes.

### Installation notes

If you use 0.2.2 or 0.2.3, install this update manually once. Flatpak users can also use the VapiCore Flatpak Helper.

The macOS build is experimental. We welcome feedback on Intel and Apple Silicon, especially on FIDO2 and OpenPGP hardware keys.

### New Features

- Starting with 0.2.6, if a database requires a newer version of VapiCore, select “Update app” in the footer to see the official download options. Flatpak users can also open the VapiCore Flatpak Helper page.
- Create and print bottle labels for ingredients, recipes, premixes and liquids. Choose a bottle format or edit the width and height in millimetres.
- Save labels directly as a PDF with one page per copy at the exact label size.
- Move and resize text, category icons and QR codes on the label. Preview the result in colour, greyscale or black and white.
- Save reusable label templates in your database, update them or delete them from the format menu.
- New liquids, premixes and homemade bases receive batch numbers. VapiCore also assigns numbers to earlier liquids and premixes with recorded production details.
- Network & Updates now shows the installed version, even when you are offline. You can cancel a catalog update from the status bar.

### Fixes

- Fixed an issue where printing labels on Linux could fail before the dialog opened or use A4 instead of the selected label size.
- Fixed an issue where a missing nicotine base in a saved recipe stayed highlighted and prevented saving or mixing after the target was set to 0 mg/ml.
- Fixed an issue where hovering over a sidebar item could obscure the current selection. The active page now keeps its accent colour and outline in light and dark themes.
- Fixed an issue where some table filters lost their focus outline when opened, making it hard to see which filter was active.
- Fixed an issue where moving the pointer over the Columns button opened the menu unintentionally. Click the button to open or close it.
- Fixed an issue where the file picker for category icons displayed a generic file type. It now lists PNG, JPG, JPEG, WebP and SVG.
- Fixed an issue where resizing a column could squeeze its neighbour or leave a gap on the right. The main lists remember your widths and fill the available space. You can also resize the star rating column.

## v0.2.5 Beta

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
