import type { VapiDB } from "../db";
import {
  shoppingMissingRequestSchema,
  type ShoppingMissingProgress
} from "../../shared/application/shopping-missing-contract";
import { scanMissingShoppingFlavors } from "./shopping-missing-service";
import { ListActionError } from "./list-actions-service";

type Access = <T>(operation: (db: VapiDB) => Promise<T>) => Promise<T>;
type Task = { owner: number; cancelled: boolean; progress: ShoppingMissingProgress };
export function createShoppingMissingJobs() {
  const tasks = new Map<string, Task>();
  const release = (owner: number) => {
    for (const [id, task] of tasks)
      if (task.owner === owner) {
        task.cancelled = true;
        tasks.delete(id);
      }
  };
  return {
    release,
    reset: () => {
      for (const task of tasks.values()) task.cancelled = true;
      tasks.clear();
    },
    scan: async (input: unknown, owner: number, access: Access, available: () => boolean) => {
      const { requestId } = shoppingMissingRequestSchema.parse(input);
      if (tasks.has(requestId)) throw new ListActionError("INVALID_INPUT");
      release(owner);
      const task: Task = { owner, cancelled: false, progress: { requestId, completed: 0, total: 0 } };
      tasks.set(requestId, task);
      try {
        return await access(async (db) => {
          const active = () => !task.cancelled && tasks.get(requestId) === task && available();
          return scanMissingShoppingFlavors(db, {
            active,
            progress: (value) => {
              task.progress = { requestId, ...value };
            }
          });
        });
      } finally {
        if (tasks.get(requestId) === task) tasks.delete(requestId);
      }
    },
    progress: (input: unknown, owner: number) => {
      const { requestId } = shoppingMissingRequestSchema.parse(input);
      const task = tasks.get(requestId);
      return task && task.owner === owner && !task.cancelled ? { ...task.progress } : null;
    },
    cancel: (input: unknown, owner: number) => {
      const { requestId } = shoppingMissingRequestSchema.parse(input);
      const task = tasks.get(requestId);
      if (task?.owner === owner) {
        task.cancelled = true;
        tasks.delete(requestId);
      }
      return null;
    }
  };
}
