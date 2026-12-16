import fs from "node:fs";

export class BoundedFileError extends Error {
  constructor(readonly changed: boolean) {
    super(changed ? "File changed while reading" : "Invalid file or size");
  }
}

export const readBoundedFile = (name: string, maximum: number, options?: { singleLink: boolean }): Buffer => {
  const before = fs.lstatSync(name);
  if (
    !before.isFile() ||
    (options?.singleLink && before.nlink !== 1) ||
    !Number.isSafeInteger(maximum) ||
    before.size < 1 ||
    before.size > maximum
  )
    throw new BoundedFileError(false);

  const check = (stat: fs.Stats) => {
    if (
      !stat.isFile() ||
      stat.dev !== before.dev ||
      stat.ino !== before.ino ||
      stat.size !== before.size ||
      stat.mtimeMs !== before.mtimeMs ||
      stat.ctimeMs !== before.ctimeMs ||
      (options?.singleLink && stat.nlink !== 1)
    )
      throw new BoundedFileError(true);
  };
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);
  const fd = fs.openSync(name, flags);
  try {
    check(fs.fstatSync(fd));
    const data = Buffer.alloc(before.size);
    for (let offset = 0; offset < data.length; ) {
      const count = fs.readSync(fd, data, offset, data.length - offset, offset);
      if (!count) throw new BoundedFileError(true);
      offset += count;
    }
    check(fs.fstatSync(fd));
    check(fs.lstatSync(name));
    return data;
  } finally {
    fs.closeSync(fd);
  }
};
