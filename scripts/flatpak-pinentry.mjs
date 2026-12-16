import { readFileSync } from "node:fs";

export const flatpakPinentryModules = [
  {
    name: "fltk",
    buildsystem: "cmake-ninja",
    "config-opts": [
      "-DFLTK_BACKEND_WAYLAND=ON",
      "-DFLTK_BACKEND_X11=ON",
      "-DFLTK_BUILD_TEST=OFF",
      "-DFLTK_BUILD_FLUID=OFF",
      "-DFLTK_BUILD_FLTK_OPTIONS=OFF",
      "-DFLTK_BUILD_FORMS=OFF",
      "-DFLTK_BUILD_GL=OFF"
    ],
    sources: [
      {
        type: "archive",
        url: "https://github.com/fltk/fltk/releases/download/release-1.4.5/fltk-1.4.5-source.tar.gz",
        sha256: "eede1fb2b8e9c2e581e77082e15252145855c79aad30070ee3b24aabe2f926f1"
      }
    ],
    "post-install": ["install -Dm644 COPYING /app/share/licenses/fltk/COPYING"],
    cleanup: ["/bin/fltk-config", "/include", "/lib", "/share/man", "/share/doc"]
  },
  {
    name: "pinentry",
    "config-opts": [
      "--enable-pinentry-fltk",
      "--disable-fallback-curses",
      "--disable-pinentry-curses",
      "--disable-pinentry-tty",
      "--disable-pinentry-emacs",
      "--disable-pinentry-efl",
      "--disable-pinentry-gtk2",
      "--disable-pinentry-gnome3",
      "--disable-pinentry-qt5",
      "--disable-pinentry-qt",
      "--disable-libsecret"
    ],
    sources: [
      {
        type: "archive",
        url: "https://gnupg.org/ftp/gcrypt/pinentry/pinentry-1.3.3.tar.bz2",
        sha256: "c2970f16d6afb66ecddfca767d743936c86239bff936eed7fd7597a678414b63"
      },
      {
        type: "inline",
        "dest-filename": "vapicore-fido.patch",
        contents: readFileSync(
          new URL("../desktop/native/pinentry-fltk-vapicore.patch", import.meta.url),
          "utf8"
        )
      },
      { type: "shell", commands: ["patch -p1 < vapicore-fido.patch"] }
    ],
    "post-install": [
      "printf 'GETINFO flavor\\nBYE\\n' | /app/bin/pinentry-fltk | grep -Fx 'D fltk'",
      "install -Dm644 COPYING /app/share/licenses/pinentry/COPYING"
    ],
    cleanup: ["/share/info", "/share/man"]
  }
];
