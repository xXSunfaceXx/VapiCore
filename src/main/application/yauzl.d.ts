declare module "yauzl" {
  import type { EventEmitter } from "node:events";
  import type { Readable } from "node:stream";
  export type Entry = {
    fileName: string;
    uncompressedSize: number;
    externalFileAttributes: number;
    generalPurposeBitFlag: number;
    compressionMethod: number;
  };
  export type ZipFile = EventEmitter & {
    entryCount: number;
    readEntry: () => void;
    close: () => void;
    openReadStream: (entry: Entry, callback: (error: Error | null, stream: Readable) => void) => void;
  };
  export function open(
    filename: string,
    options: {
      lazyEntries: boolean;
      autoClose: boolean;
      strictFileNames: boolean;
      validateEntrySizes: boolean;
    },
    callback: (error: Error | null, zip: ZipFile) => void
  ): void;
}
