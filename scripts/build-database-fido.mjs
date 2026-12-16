import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { stageNativePinentry } from "./native-pinentry.mjs";
import { bundleFidoRuntime, probeFidoRuntime, writeFidoCapability } from "./database-fido-runtime.mjs";

export function writeFidoPinTexts(root, directory) {
  const texts = JSON.parse(
    fs.readFileSync(path.join(root, "src/shared/application/workflow-additions.json"), "utf8")
  );
  const policy = JSON.parse(fs.readFileSync(path.join(root, "src/shared/locale-policy.json"), "utf8"));
  const languages = Object.keys(policy.languages).filter((code) => policy.languages[code]);
  const keys = [
    "factorPinDialogTitle",
    "factorPinEnroll",
    "factorPinUnlock",
    "factorPin",
    "factorPinAccept",
    "factorPinCancel",
    "factorPinRetries"
  ];
  const cString = (value) =>
    '"' +
    [...Buffer.from(value, "utf8")].map((byte) => "\\" + byte.toString(8).padStart(3, "0")).join("") +
    '"';
  fs.writeFileSync(
    path.join(directory, "database-pin-texts.h"),
    "static const vp_pin_text vp_pin_texts[] = {\n" +
      languages
        .map(
          (language) =>
            "  {" +
            [
              language,
              ...keys.map((key) => {
                if (typeof texts[language]?.[key] !== "string")
                  throw new Error("Missing native PIN text: " + key);
                return texts[language][key];
              })
            ]
              .map(cString)
              .join(",") +
            "}"
        )
        .join(",\n") +
      "\n};\n"
  );
}

export function buildDatabaseFido(root = fileURLToPath(new URL("../", import.meta.url))) {
  const directory = path.join(root, "dist/security");
  if (fs.lstatSync(directory, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new Error("Unsafe FIDO2 build directory.");
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const executable = path.join(
    directory,
    process.platform === "win32" ? "vapicore-fido.exe" : "vapicore-fido"
  );
  // Optional native capability. Never retain a binary from a previous OS/build.
  fs.rmSync(executable, { force: true });
  const env = { ...process.env };
  if (process.platform === "linux" && fs.existsSync("/usr/lib64/pkgconfig/libfido2.pc"))
    env.PKG_CONFIG_LIBDIR = "/usr/lib64/pkgconfig:/usr/share/pkgconfig";
  const dependencies = ["libfido2", "openssl"];
  if (process.platform === "linux") dependencies.push("glib-2.0");
  const flags = spawnSync("pkg-config", ["--cflags", "--libs", ...dependencies], {
    encoding: "utf8",
    env
  });
  if (flags.error && flags.error.code !== "ENOENT") throw flags.error;
  if (flags.error || flags.status !== 0) {
    fs.writeFileSync(
      path.join(directory, "capability.json"),
      JSON.stringify({ version: 2, available: false, platform: process.platform, arch: process.arch }) + "\n"
    );
    console.log(
      "FIDO2 runtime unavailable for this development build. Required SDKs: " + dependencies.join(", ")
    );
    return false;
  }
  writeFidoPinTexts(root, directory);
  const args = [
    "-std=c11",
    "-DVP_TARGET_" + process.arch.toUpperCase(),
    "-Wall",
    "-Wextra",
    "-Werror",
    "-O2",
    "-fstack-protector-strong",
    "-D_FORTIFY_SOURCE=2",
    path.join(root, "desktop/native/database-fido.c"),
    path.join(root, "desktop/native/database-pinentry.c"),
    "-I",
    directory,
    "-o",
    executable
  ];
  if (process.platform === "linux")
    args.push("-L/usr/lib64", "-Wl,--disable-new-dtags,-rpath,$ORIGIN", "-Wl,-z,relro,-z,now");
  if (process.platform === "darwin") args.push("-framework", "CoreFoundation");
  if (process.platform === "win32") args.push("-lnormaliz");
  args.push(...flags.stdout.trim().split(/\s+/).filter(Boolean));
  const result = spawnSync(process.platform === "win32" ? "gcc" : "cc", args, { env, encoding: "utf8" });
  if (result.error || result.status !== 0)
    throw new Error("FIDO2 helper compilation failed: " + result.stderr);
  if (process.platform === "linux") {
    const libraries = spawnSync("ldd", [executable], {
      encoding: "utf8",
      env: { ...env, LD_LIBRARY_PATH: "/usr/lib64:/lib64" }
    });
    if (libraries.status !== 0 || libraries.stdout.includes("not found"))
      throw new Error("FIDO2 runtime dependencies are incomplete.");
    for (const line of libraries.stdout.split("\n")) {
      const match = line.match(
        /^\s*(lib(?:fido2|crypto|cbor|udev|z|cap|usb-1\.0)\.so[^\s]*)\s+=>\s+(\/[^\s]+)/
      );
      if (match) fs.copyFileSync(fs.realpathSync(match[2]), path.join(directory, match[1]));
    }
  } else {
    const directories = [];
    for (const library of ["libfido2", "libcrypto", "libcbor"]) {
      const prefix = spawnSync("pkg-config", ["--variable=prefix", library], { encoding: "utf8", env });
      if (prefix.status === 0 && prefix.stdout.trim())
        directories.push(path.join(prefix.stdout.trim(), "bin"), path.join(prefix.stdout.trim(), "lib"));
    }
    if (process.platform === "win32") {
      directories.push(
        ...(process.env.PATH ?? "").split(path.delimiter).filter((entry) => path.isAbsolute(entry))
      );
    }
    bundleFidoRuntime(executable, directories);
  }
  const dialog = stageNativePinentry(directory);
  if (!dialog)
    console.log(
      "Using system Pinentry for development. To prepare the VapiCore dialog, run node scripts/native-pinentry.mjs."
    );
  fs.rmSync(path.join(directory, "database-pin-texts.h"));
  probeFidoRuntime(directory);
  writeFidoCapability(directory, process, dialog);
  return true;
}
