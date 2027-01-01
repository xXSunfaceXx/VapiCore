# Third party notices

VapiCore source is licensed under [AGPL-3.0-or-later](LICENSE). The `licenses/` directory is next to this file in both the source tree and the packaged application archive (`app.asar`). Public artwork under `src/renderer/public/` in the source tree appears under `dist/renderer/` in the application archive.

## Vapimoji

Vapimoji is VapiCore’s collection of original artwork, including its aroma category icons, menu tabs, action icons and aroma map nodes. The artwork is licensed under AGPL-3.0-or-later. See the [Vapimoji copyright and license notice](licenses/Vapimoji-AGPL-3.0-or-later.txt) for the covered assets and author.

The 207 original aroma illustrations are in `category-icons/vapimoji/`. Their SVG descriptions reference Noto Emoji as a visual style. Third-party designs and trademarks remain subject to their respective owners’ rights.

## Flavor catalog and logos

- [All The Flavors](https://alltheflavors.com/) retains all rights to its flavor catalog and both the light and dark versions of its logo.
- [Vapicon](https://vapicon.de/) retains all rights to its logo.

VapiCore’s AGPL license does not cover the ATF catalog or either logo.

The ATF catalog includes flavors, manufacturer information and available usage statistics. VapiCore bundles an offline snapshot in `resources/atf-catalog-seed.ndjson`, copied to `dist/core/atf-catalog-seed.ndjson` in the packaged application.

## Third-party category icons

VapiCore groups selected color graphics from these collections into category packs.

- **Noto Emoji** — Google and contributors, Apache-2.0. [Upstream](https://github.com/googlefonts/noto-emoji). License in `licenses/Apache-2.0.txt`.
- **Blobmoji** — C1710 and contributors, Apache-2.0. [Upstream](https://github.com/C1710/blobmoji). License in `licenses/Apache-2.0.txt`.
- **Twemoji graphics** — Twitter and contributors, CC-BY-4.0. [Upstream](https://github.com/twitter/twemoji). Notice in `licenses/Twemoji-Graphics-CC-BY-4.0.txt`.
- **OpenMoji** — OpenMoji contributors, CC-BY-SA-4.0. [Upstream](https://openmoji.org/). License in `openmoji/LICENSE-OPENMOJI.txt` under the public artwork directory.

`category-icons/notomoji/natur/1F4A7-nikotin.svg` is a yellow recoloring of the Noto Emoji droplet. The original blue droplet remains unchanged. This modified variant retains the Noto Emoji attribution and Apache-2.0 license above.

Localized names for the retained category icons use selected **Unicode CLDR** annotations, with VapiCore-specific wording and additional labels. Copyright © 2015-2024 Unicode, Inc., licensed under Unicode-3.0. The full notice is in `licenses/Unicode-3.0.txt`. [Upstream](https://github.com/unicode-org/cldr-json).

## Interface icons

The `ui-icons/fluent/` subset, including the update bell, is **Fluent Emoji, High Contrast** by Microsoft Corporation, MIT licensed. The full upstream notice is in `licenses/Fluent-Emoji-MIT.txt`. [Upstream repository and license](https://github.com/microsoft/fluentui-emoji/blob/main/LICENSE).

The column settings icon `ui-icons/original/overview.svg` and row height icon `ui-icons/original/sort.svg` are **OpenMoji** graphics by OpenMoji contributors, licensed under CC-BY-SA-4.0. See `openmoji/LICENSE-OPENMOJI.txt` and [OpenMoji](https://openmoji.org/). VapiCore uses these two icons and the Fluent icons as CSS masks. The display color comes from the interface theme. The SVG files are unmodified.

The offline language menus use unmodified Twemoji 17.0.2 flags and the globe of the Americas from the [Twemoji graphics collection](https://github.com/jdecked/twemoji). Copyright Twitter, Inc. and other contributors, CC BY 4.0. See [the graphics license notice](licenses/Twemoji-Graphics-CC-BY-4.0.txt).

## macOS update framework

**Sparkle 2.10.1** — Sparkle Project and contributors, including its bundled third-party notices: `licenses/Sparkle.txt`. Official distribution: https://github.com/sparkle-project/Sparkle/releases/tag/2.10.1. The macOS build alone embeds the verified native framework. Its Ed25519 verification subset under `resources/macos-updater/ed25519/` is retained byte-for-byte from that release, with the accompanying license, README and alteration history. The application runtime does not download framework code.

## Optional database hardware-key runtime

The local FIDO2 helper uses [libfido2](https://github.com/Yubico/libfido2) (BSD-2-Clause), [libcbor](https://github.com/PJK/libcbor) (MIT) and [OpenSSL](https://github.com/openssl/openssl) (Apache-2.0). Linux builds may also include [systemd/libudev](https://github.com/systemd/systemd) (LGPL-2.1-or-later) and [zlib-ng](https://github.com/zlib-ng/zlib-ng) in zlib compatibility mode (zlib license). Local notices are in `licenses/database-fido/`. Each distribution must retain applicable notices and provide the corresponding sources or other required materials for the binaries it ships.

OpenPGP smartcards use the user’s GnuPG setup. The Linux Flatpak uses the GnuPG client from its runtime and the host GPG agent.

The native PIN dialog uses **GNU Pinentry** (GPL-2.0-or-later) and **FLTK** (FLTK library license with exceptions). VapiCore supplies a patch for the FLTK frontend. Desktop packages with the native dialog include the corresponding Pinentry, FLTK, libassuan and libgpg-error sources, license texts, patch and build recipe under `dist/security/pinentry-sources`. Flatpak builds the frontend as a separate module with notices under `/app/share/licenses/pinentry/COPYING` and `/app/share/licenses/fltk/COPYING`. [GnuPG sources](https://gnupg.org/ftp/gcrypt/) · [FLTK releases](https://github.com/fltk/fltk/releases).

## Database backup ZIP files

Database backup ZIP export uses **yazl 3.3.1** and **buffer-crc32**. Their MIT copyright and license notices are included with the app. [yazl license](licenses/yazl-MIT.txt) · [buffer-crc32 license](licenses/buffer-crc32-MIT.txt)

## Database driver

The native core uses **better-sqlite3-multiple-ciphers** 13.2.0, MIT licensed by Mahesh Bandara Wijerathna, Joshua Wise and Ulrich Telle. Its unchanged license is retained in `licenses/Better-SQLite3-Multiple-Ciphers-MIT.txt`. The installed package also contains its SQLite and encryption source notices.

Node dependency licenses remain included with the installed packages. Production packaging must preserve their applicable notices.

## QR recipe cards

**pngjs 5.0.0** is used for the VapiCore QR recipe image. Its MIT license is included with the app. [License and copyright notices](licenses/pngjs-MIT.txt)

## PDF labels

VapiCore uses **pdf-lib 1.17.1** to match the PDF page size to the label dimensions. [Licenses and copyright notices for pdf-lib and its dependencies](licenses/pdf-lib.txt)

## Aroma map

**Cytoscape.js 3.35.0**, MIT licensed by The Cytoscape Consortium. [Upstream](https://github.com/cytoscape/cytoscape.js). The unchanged license is in `licenses/Cytoscape-MIT.txt`. This pinned dependency is bundled locally and loaded only with the Aroma map page. It does not contact a remote graph or layout service.
