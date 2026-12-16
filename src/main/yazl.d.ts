declare module "yazl" {
  import type { EventEmitter } from "node:events";
  import type { Readable } from "node:stream";

  export class ZipFile extends EventEmitter {
    outputStream: Readable;
    addReadStream(stream: Readable, name: string, options: { mode: number; compress: boolean }): void;
    addBuffer(bytes: Buffer, name: string, options: { mode: number }): void;
    end(): void;
  }
}
