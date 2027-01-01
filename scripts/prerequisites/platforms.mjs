import path from "node:path";

// Each inspection returns at most one action. Recheck after it succeeds so later
// probes see newly installed tools and no stale install plan can be replayed.
function plan(missing, command, hint) {
  return { missing: [...new Set(missing)], command, hint };
}

const linuxManagers = [
  { ids: ["debian", "ubuntu"], command: ["/usr/bin/apt-get", "install"] },
  { ids: ["fedora", "nobara", "rhel"], command: ["/usr/bin/dnf", "install"] },
  { ids: ["arch"], command: ["/usr/bin/pacman", "-S", "--needed"] }
];

function linuxManager(osRelease) {
  const ids = [...osRelease.matchAll(/^(?:ID|ID_LIKE)=(.+)$/gm)].flatMap(([, value]) =>
    value.replace(/["']/g, "").trim().split(/\s+/)
  );
  return linuxManagers.findIndex(({ ids: supported }) => ids.some((id) => supported.includes(id)));
}

function linux({ arch, env, has, exists, probe, osRelease, root }, format) {
  const manager = linuxManager(osRelease);
  const missing = [];
  const packages = new Set();
  function requireTool(label, ...names) {
    missing.push(label);
    packages.add(names[manager] ?? names[0] ?? label);
  }
  function tool(name, ...names) {
    if (!has(name)) requireTool(name, ...names);
  }
  const pkgConfig = has("pkg-config");
  // Match build-database-fido.mjs on Fedora multilib hosts. Keep these paths
  // local to the FIDO2 checks so the GUI toolkit can use its own defaults.
  const fidoEnv = exists("/usr/lib64/pkgconfig/libfido2.pc")
    ? { ...env, PKG_CONFIG_LIBDIR: "/usr/lib64/pkgconfig:/usr/share/pkgconfig" }
    : env;
  function library(name, ...names) {
    const sdk = ["libfido2", "openssl", "glib-2.0"].includes(name) ? fidoEnv : env;
    if (pkgConfig && !probe("pkg-config", ["--exists", name], sdk)) requireTool(name, ...names);
  }

  tool("cc", "build-essential", "gcc", "base-devel");
  tool("ldd", "libc-bin", "glibc-common", "glibc");
  tool("pkg-config", "pkg-config", "pkgconf-pkg-config", "pkgconf");
  library("libfido2", "libfido2-dev", "libfido2-devel", "libfido2");
  library("openssl", "libssl-dev", "openssl-devel", "openssl");
  library("glib-2.0", "libglib2.0-dev", "glib2-devel", "glib2");
  library("gtk+-unix-print-3.0", "libgtk-3-dev", "gtk3-devel", "gtk3");

  if (format === "flatpak") {
    tool("flatpak");
  } else {
    // All non-Flatpak packages compile the native FLTK PIN dialog on the host.
    for (const name of ["bash", "make", "patch", "curl", "file", "tar", "gzip", "bzip2", "cmake"]) tool(name);
    tool("strip", "binutils");
    tool("c++", "build-essential", "gcc-c++", "base-devel");
    tool("ninja", "ninja-build", "ninja-build", "ninja");
    tool("wayland-scanner", "libwayland-bin", "wayland-devel", "wayland");
    library("wayland-client >= 1.18", "libwayland-dev", "wayland-devel", "wayland");
    library("wayland-cursor", "libwayland-dev", "wayland-devel", "wayland");
    library("wayland-protocols >= 1.15", "wayland-protocols", "wayland-protocols-devel", "wayland-protocols");
    library("xkbcommon", "libxkbcommon-dev", "libxkbcommon-devel", "libxkbcommon");
    library("cairo", "libcairo2-dev", "cairo-devel", "cairo");
    library("pangocairo", "libpango1.0-dev", "pango-devel", "pango");
    for (const name of ["X11", "Xext", "Xrender", "Xft", "Xinerama", "Xcursor", "Xfixes"]) {
      const module = name.toLowerCase();
      library(module, "lib" + module + "-dev", "lib" + name + "-devel", "lib" + module);
    }
  }

  if (missing.length) {
    const installer = linuxManagers[manager]?.command;
    if (!installer || !has(installer[0]))
      return plan(
        missing,
        null,
        "Install the missing tools and development headers with your distribution's package manager."
      );
    const command = [...installer, ...packages];
    if (root) return plan(missing, command);
    if (!has("/usr/bin/sudo")) return plan(missing, null, "Ask an administrator to run " + command.join(" "));
    return plan(missing, ["/usr/bin/sudo", "--", ...command]);
  }
  if (format !== "flatpak") return plan([]);
  const cpu = arch === "x64" ? "x86_64" : "aarch64";
  const refs = [
    "runtime/org.freedesktop.Platform",
    "runtime/org.freedesktop.Sdk",
    "app/org.electronjs.Electron2.BaseApp"
  ].map((ref) => ref + "/" + cpu + "/25.08");
  if (!has("flatpak-builder")) refs.push("org.flatpak.Builder");
  const needed = refs.filter((ref) => !probe("flatpak", ["info", ref], env));
  if (!needed.length) return plan([]);
  return plan(
    needed,
    ["flatpak", "install", "--user", "flathub", ...needed],
    "These packages require Flathub for your user. See https://flathub.org/setup if the remote is missing."
  );
}

function windows({ env, has, exists, probe }) {
  const { join, isAbsolute } = path.win32;
  const root = env.MSYS2_ROOT || "C:\\msys64";
  if (!isAbsolute(root) || /[;\s]/.test(root))
    throw new Error("Use an absolute MSYS2_ROOT without spaces, e.g. C:\\msys64.");
  const framework = join(
    env.SystemRoot || "C:\\Windows",
    "Microsoft.NET",
    "Framework",
    "v4.0.30319",
    "csc.exe"
  );
  if (!exists(framework))
    return plan(["csc.exe"], null, "Install or repair Microsoft .NET Framework 4.x and retry.");
  const usr = join(root, "usr", "bin");
  const ucrt = join(root, "ucrt64", "bin");
  const pacman = join(usr, "pacman.exe");
  if (!exists(pacman)) {
    const winget = env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Microsoft", "WindowsApps", "winget.exe");
    // An app execution alias can run even when Node cannot stat its reparse point.
    const install = !env.MSYS2_ROOT && winget && isAbsolute(winget) && probe(winget, ["--version"], env);
    return plan(
      ["MSYS2"],
      install ? [winget, "install", "--id", "MSYS2.MSYS2", "--exact", "--source", "winget"] : null,
      "Install MSYS2 at C:\\msys64 or set MSYS2_ROOT to its directory."
    );
  }

  const key = Object.keys(env).find((key) => key.toLowerCase() === "path");
  const currentPath = env[key];
  if (key) delete env[key];
  env.PATH = [ucrt, usr, currentPath].filter(Boolean).join(";");
  env.MSYSTEM = "UCRT64";
  const prefix = "mingw-w64-ucrt-x86_64-";
  const missing = new Set();
  for (const name of ["make", "patch", "diff", "which", "file", "tar", "gzip", "bzip2", "bash"])
    if (!exists(join(usr, name + ".exe"))) missing.add(name === "diff" ? "diffutils" : name);
  if (!has("curl.exe")) missing.add("curl");
  for (const [command, pkg] of Object.entries({
    gcc: "gcc",
    "g++": "gcc",
    strip: "binutils",
    objdump: "binutils",
    "pkg-config": "pkgconf",
    cmake: "cmake",
    ninja: "ninja"
  }))
    if (!exists(join(ucrt, command + ".exe"))) missing.add(prefix + pkg);
  const config = join(ucrt, "pkg-config.exe");
  for (const library of ["libfido2", "openssl", "libcbor"]) {
    if (!exists(config) || !probe(config, ["--exists", library], env)) missing.add(prefix + library);
  }
  if (!missing.size) return plan([]);
  if (!exists(join(root, "var", "lib", "pacman", "sync", "ucrt64.db"))) {
    return plan(
      [...missing],
      [pacman, "-Syu"],
      "MSYS2 needs its initial package database and a full MSYS2 update. If asked, close MSYS2 terminals and repeat the check."
    );
  }
  return plan(
    [...missing],
    [pacman, "-S", "--needed", ...missing],
    "If package downloads fail, update MSYS2 from its terminal with pacman -Syu and retry."
  );
}

function macos({ arch, has, probe, env }) {
  if (!probe("/usr/bin/xcode-select", ["-p"], env))
    return plan(
      ["Xcode Command Line Tools"],
      ["/usr/bin/xcode-select", "--install"],
      "Complete the Apple setup dialog and rerun the check."
    );
  const prefix = arch === "arm64" ? "/opt/homebrew" : "/usr/local";
  // Preserve the Node.js selected by the bootstrap script.
  env.PATH = [env.PATH, prefix + "/bin"].filter(Boolean).join(":");
  env.PKG_CONFIG_PATH = [
    env.PKG_CONFIG_PATH,
    prefix + "/lib/pkgconfig",
    ...["openssl", "openssl@4", "openssl@3", "libfido2", "libcbor"].map(
      (name) => prefix + "/opt/" + name + "/lib/pkgconfig"
    )
  ]
    .filter(Boolean)
    .join(":");
  const apple = [
    "xcrun",
    "cc",
    "c++",
    "codesign",
    "otool",
    "install_name_tool",
    "strip",
    "hdiutil",
    "tar",
    "make",
    "patch",
    "curl",
    "bash"
  ].filter((name) => !has(name));
  if (apple.length) return plan(apple, null, "Check the Apple command line tools and your PATH.");
  const packages = ["cmake", "ninja"].filter((name) => !has(name));
  if (!has("pkg-config")) packages.push("pkgconf");
  else
    for (const lib of ["libfido2", "openssl", "libcbor"])
      if (!probe("pkg-config", ["--exists", lib], env)) packages.push(lib);
  if (!packages.length) return plan([]);
  const brew = prefix + "/bin/brew";
  if (!has(brew))
    return plan(
      packages,
      null,
      "Install Homebrew from https://brew.sh/ or provide the missing tools and libraries manually."
    );
  return plan(packages, [brew, "install", ...packages]);
}

export function inspectPlatform(host, format) {
  const { platform, arch } = host;
  const formats = {
    linux: ["appimage", "tar", "flatpak", "portable"],
    win32: ["nsis", "portable"],
    darwin: ["dmg"]
  };
  if (
    !["x64", "arm64"].includes(arch) ||
    (platform === "win32" && arch !== "x64") ||
    !Object.hasOwn(formats, platform)
  )
    throw new Error("Unsupported native build host " + platform + "/" + arch);
  format ??= formats[platform][0];
  if (!formats[platform].includes(format))
    throw new Error("Unsupported build format for " + platform + ". Choose " + formats[platform].join(", "));
  const inspect = { linux, win32: windows, darwin: macos }[platform];
  return { format, env: host.env, ...inspect(host, format) };
}
