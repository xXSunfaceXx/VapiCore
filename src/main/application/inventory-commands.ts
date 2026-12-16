import type { VapiDB } from "../db";
import { getPackageContext, changePackage, changePackages } from "./packages-service";
import { getStorageContext, changeStorage, commitStorageChange } from "./storage-service";

/** Profile service supplies its single queue and resolves the unlocked DB for every call. */
export function createInventoryCommands(access: <Value>(operation: (db: VapiDB) => Value) => Promise<Value>) {
  return {
    getPackageContext: (input: unknown) => access((db) => getPackageContext(db, input)),
    changePackage: (input: unknown) => access((db) => changePackage(db, input)),
    changePackages: (input: unknown) => access((db) => changePackages(db, input)),
    getStorageContext: () => access(getStorageContext),
    changeStorage: (input: unknown) => access((db) => changeStorage(db, input)),
    commitStorageChange: (input: unknown) => access((db) => commitStorageChange(db, input))
  };
}
