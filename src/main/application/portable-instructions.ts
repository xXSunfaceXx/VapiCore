import { PORTABLE_DATA_DIRECTORY, type PortableTarget } from "../../shared/portable-layout";

export function portableInstructions(target: PortableTarget) {
  const linux = target.startsWith("linux-");
  const executable = linux ? "VapiCore.AppImage" : "VapiCore.exe";
  return `VapiCore — Portable

DEUTSCH
Entpacke das gesamte ZIP in einen beschreibbaren Ordner oder auf einen USB-Stick.
Starte ${executable} im zu deinem System passenden Unterordner.
${linux ? "Falls nötig, erlaube das Ausführen der AppImage-Datei in den Dateieigenschaften.\nDer Datenträger muss das Ausführen von Programmen erlauben." : "Belasse die EXE und alle mitgelieferten Dateien zusammen in diesem Unterordner."}
Der vollständige Datenordner ${PORTABLE_DATA_DIRECTORY} entsteht beim ersten Start
neben den Programmordnern. Lege dort nicht nur eine einzelne Datenbankdatei ab.
Linux- und Windows-ZIP können denselben äußeren VapiCore-Ordner verwenden.
Nutze das gemeinsame Profil immer nur mit einer App gleichzeitig und beende
VapiCore vollständig, bevor du den Stick entfernst oder Daten kopierst.
Sichere den vollständigen Datenordner separat. Entpacken ersetzt keine Sicherung.
exFAT eignet sich für gemeinsam genutzte Datenträger; es ist keine Pflicht.
FAT32 begrenzt jede einzelne Datei auf knapp 4 GiB. Lesen, Schreiben und Ausführen
müssen vom Betriebssystem unterstützt werden. Bei Schreibproblemen prüfe
Schreibschutz, Zugriffsrechte und freien Speicher, statt das Profil zu löschen.
Die optionale Verschlüsselung schützt die Datenbank, nicht alle Begleitdateien.
FAT32/exFAT speichern keine individuellen Benutzerrechte. Andere Personen mit
Zugriff auf den Stick können unverschlüsselte Dateien lesen. VapiCore benötigt
keine Administratorrechte und formatiert den Datenträger nicht um.

ENGLISH
Extract the complete ZIP into a writable folder or onto a USB drive.
Start ${executable} in the subfolder matching your operating system.
${linux ? "If needed, allow the AppImage file to run in its file properties.\nThe drive must permit running programs." : "Keep the EXE and all supplied files together in this subfolder."}
The complete ${PORTABLE_DATA_DIRECTORY} folder is created next to the program
folders on first launch. Do not put just a single database file there.
The Linux and Windows ZIPs can share the same outer VapiCore folder.
Open the shared profile in only one app at a time. Quit VapiCore completely
before removing the drive or copying data. Back up the complete data folder
separately. Extracting a ZIP does not replace a backup.
exFAT is suitable for shared drives, but is not required. FAT32 limits each
individual file to just under 4 GiB. Your operating system must support reading,
writing and execution. For write errors, check write protection, permissions
and free space instead of deleting the profile.
Optional encryption protects the database, not all supporting files.
FAT32/exFAT do not store individual user permissions. Other people with access
to the drive may read unencrypted files. VapiCore does not require administrator
rights or reformat your drive.

FRANÇAIS
Extrayez tout le ZIP dans un dossier accessible en écriture ou sur une clé USB.
Lancez ${executable} dans le sous-dossier correspondant à votre système.
${linux ? "Si nécessaire, autorisez l'exécution du fichier AppImage dans ses propriétés.\nLe support doit permettre l'exécution de programmes." : "Conservez l'EXE et tous les fichiers fournis ensemble dans ce sous-dossier."}
Le dossier complet ${PORTABLE_DATA_DIRECTORY} est créé à côté des dossiers
des programmes au premier lancement. N'y placez pas un fichier de base de données seul.
Les ZIP Linux et Windows peuvent partager le même dossier VapiCore extérieur.
N'ouvrez le profil partagé que dans une seule application à la fois. Quittez
complètement VapiCore avant de retirer le support ou de copier les données.
Sauvegardez séparément le dossier de données complet. Extraire un ZIP ne remplace
pas une sauvegarde. exFAT convient aux supports partagés, mais n'est pas obligatoire.
FAT32 limite chaque fichier à un peu moins de 4 Gio. Le système doit permettre
la lecture, l'écriture et l'exécution. En cas d'erreur d'écriture, vérifiez la
protection en écriture, les droits d'accès et l'espace libre au lieu de supprimer le profil.
Le chiffrement facultatif protège la base de données, mais pas tous les fichiers annexes.
FAT32/exFAT ne stockent pas de droits individuels par utilisateur. Toute personne
ayant accès au support peut lire les fichiers non chiffrés. VapiCore n'exige pas
de droits d'administrateur et ne reformate pas le support.
`;
}
