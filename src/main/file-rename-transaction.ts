import fs from "node:fs";

type FileMove = { from: string; to: string };

export const runFileRenameTransaction = async <Result>(options: {
  files: readonly FileMove[];
  beforeMove?: () => void;
  commit: () => Promise<Result>;
  beforeRollback: () => void;
  recover: () => Promise<void>;
}) => {
  const moves = options.files.filter((file) => file.from !== file.to && fs.existsSync(file.from));
  for (const file of options.files) {
    if (file.from !== file.to && fs.existsSync(file.to)) throw new Error(`Rename target already exists: ${file.to}`);
  }
  const applied: FileMove[] = [];
  try {
    options.beforeMove?.();
    for (const file of moves) {
      fs.renameSync(file.from, file.to);
      applied.push(file);
    }
    return await options.commit();
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    try {
      options.beforeRollback();
    } catch (cause) {
      rollbackErrors.push(cause);
    }
    for (const file of applied.reverse()) {
      try {
        if (fs.existsSync(file.from)) throw new Error(`Rollback target already exists: ${file.from}`);
        fs.renameSync(file.to, file.from);
      } catch (cause) {
        rollbackErrors.push(cause);
      }
    }
    if (rollbackErrors.length === 0) {
      try {
        await options.recover();
      } catch (cause) {
        rollbackErrors.push(cause);
      }
    }
    if (rollbackErrors.length > 0)
      throw new AggregateError(
        [error, ...rollbackErrors],
        "File rename failed and needs recovery. Existing files have been preserved."
      );
    throw error;
  }
};
