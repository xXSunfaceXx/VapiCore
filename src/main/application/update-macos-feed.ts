import { createServer } from "node:http";
import type { ReadStream } from "node:fs";
import { programFs as fs, verifyProgramFile, unsafeProgram } from "./update-program-files";
import type { UpdateProgramFile } from "./update-program-plan";

export async function createMacUpdateFeed(input: {
  filename: string;
  artifact: UpdateProgramFile;
  token: string;
  version: string;
  buildNumber: number;
  signature: string;
  verify: () => void;
}) {
  if (
    !/^[a-f0-9-]{36}$/.test(input.token) ||
    !/^[A-Za-z0-9.+-]{1,80}$/.test(input.version) ||
    !Number.isSafeInteger(input.buildNumber) ||
    input.buildNumber < 1 ||
    input.buildNumber > 2147483647 ||
    !/^[A-Za-z0-9+/]{86}==$/.test(input.signature)
  )
    throw unsafeProgram();
  const file = await verifyProgramFile(input.filename, input.artifact);
  const handle = await fs.promises.open(input.filename, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  const opened = await handle.stat();
  if (opened.dev !== file.stat.dev || opened.ino !== file.stat.ino || opened.nlink !== 1) {
    await handle.close();
    throw unsafeProgram();
  }
  let origin = "",
    requests = 0,
    closed = false;
  const streams = new Set<ReadStream>();
  const verify = () => {
    if (closed) throw unsafeProgram();
    input.verify();
    file.verify();
  };
  const server = createServer((request, response) => {
    try {
      verify();
      if (
        ++requests > 8 ||
        request.method !== "GET" ||
        request.headers.host !== origin ||
        request.headers.origin ||
        request.headers.range ||
        request.socket.remoteAddress !== "127.0.0.1"
      )
        throw unsafeProgram();
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Connection", "close");
      if (request.url === `/${input.token}/appcast.xml`) {
        const xml = Buffer.from(
          `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle"><channel><title>VapiCore</title><item><title>VapiCore ${input.version}</title><sparkle:minimumSystemVersion>13.0</sparkle:minimumSystemVersion><enclosure url="http://${origin}/${input.token}/candidate.dmg" sparkle:version="${input.buildNumber}" sparkle:shortVersionString="${input.version}" sparkle:edSignature="${input.signature}" length="${input.artifact.size}" type="application/octet-stream"/></item></channel></rss>`
        );
        response.writeHead(200, { "Content-Type": "application/rss+xml", "Content-Length": xml.length });
        response.end(xml);
      } else if (request.url === `/${input.token}/candidate.dmg`) {
        response.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Length": input.artifact.size
        });
        const stream = handle.createReadStream({ start: 0, end: input.artifact.size - 1, autoClose: false });
        streams.add(stream);
        stream.on("error", () => response.destroy());
        response.on("close", () => {
          stream.destroy();
          streams.delete(stream);
        });
        stream.pipe(response);
      } else throw unsafeProgram();
    } catch {
      response.writeHead(404);
      response.end();
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 5000;
  server.maxConnections = 2;
  const close = async () => {
    if (closed) return;
    closed = true;
    for (const stream of streams) stream.destroy();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
    await handle.close();
  };
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.removeListener("error", reject);
        resolve();
      });
    });
    server.on("error", () => {
      for (const stream of streams) stream.destroy();
    });
    const address = server.address();
    if (!address || typeof address === "string") throw unsafeProgram();
    origin = `127.0.0.1:${address.port}`;
    verify();
    return { url: `http://${origin}/${input.token}/appcast.xml`, verify, close };
  } catch (error) {
    await close();
    throw error;
  }
}
