import fs from "node:fs";
import type { PortableTarget } from "../../shared/portable-layout";

export function verifyAppImageHeader(header: Buffer, arch: "x64" | "arm64") {
  if (
    header.length < 64 ||
    !header.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) ||
    header[4] !== 2 ||
    header[5] !== 1 ||
    header[6] !== 1 ||
    header[8] !== 0x41 ||
    header[9] !== 0x49 ||
    ![1, 2].includes(header[10]!) ||
    header.readUInt16LE(18) !== (arch === "arm64" ? 0xb7 : 0x3e)
  )
    throw new Error("Expected an AppImage matching the requested Linux architecture.");
}

export function verifyWindowsInstaller(filename: string, arch: "x64" | "arm64") {
  inspectExecutable(filename, `win32-${arch}`, true);
}

export function verifyPortableExecutable(filename: string, target: PortableTarget) {
  inspectExecutable(filename, target, false);
}

// NSIS uses an x86 bootstrap executable even when installing a 64-bit application.
function checkNsisPayload(handle: number, size: number, arch: "x64" | "arm64") {
  const prefix = Buffer.alloc(Math.min(size, 1024 * 1024));
  if (fs.readSync(handle, prefix, 0, prefix.length, 0) !== prefix.length)
    throw new Error("Incomplete NSIS header.");
  const signature = Buffer.from("efbeadde4e756c6c736f6674496e7374", "hex");
  const start = prefix.indexOf(signature) - 4;
  if (
    start < 512 ||
    start % 512 !== 0 ||
    start + 28 > prefix.length ||
    prefix.readUInt32LE(start + 24) !== size - start ||
    size - start <= 28
  )
    throw new Error("Expected an intact NSIS installer.");
  const stub = prefix.subarray(0, start);
  const marker = Buffer.from("vapicore-nsis-v1:", "utf16le");
  const offset = stub.indexOf(marker);
  if (
    offset < 0 ||
    stub.lastIndexOf(marker) !== offset ||
    stub.indexOf(Buffer.from(`vapicore-nsis-v1:${arch}\0`, "utf16le")) !== offset
  )
    throw new Error("NSIS payload does not match the requested Windows architecture.");
}

function inspectExecutable(filename: string, target: PortableTarget, installer: boolean) {
  const handle = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const stat = fs.fstatSync(handle);
    if (!stat.isFile() || stat.nlink !== 1) throw new Error("Unsafe portable executable.");
    const header = Buffer.alloc(64);
    if (fs.readSync(handle, header, 0, header.length, 0) !== header.length)
      throw new Error("Portable executable header is incomplete.");
    const arm = target.endsWith("-arm64");
    if (target.startsWith("linux-")) {
      verifyAppImageHeader(header, arm ? "arm64" : "x64");
    } else {
      const offset = header.readUInt32LE(60);
      if (
        header.toString("latin1", 0, 2) !== "MZ" ||
        offset < 64 ||
        offset > Math.min(stat.size - 6, 1048576)
      )
        throw new Error("Expected a Windows PE executable.");
      const signature = Buffer.alloc(6);
      if (
        fs.readSync(handle, signature, 0, signature.length, offset) !== signature.length ||
        !signature.subarray(0, 4).equals(Buffer.from([0x50, 0x45, 0, 0])) ||
        signature.readUInt16LE(4) !== (installer ? 0x14c : arm ? 0xaa64 : 0x8664)
      )
        throw new Error("Expected an executable matching the requested Windows architecture.");
      if (installer) checkNsisPayload(handle, stat.size, arm ? "arm64" : "x64");
    }
  } finally {
    fs.closeSync(handle);
  }
}
