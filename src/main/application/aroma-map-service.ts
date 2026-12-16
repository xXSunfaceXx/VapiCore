import { createHash, randomUUID } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import type { VapiDB } from "../db";
import { readAromaMapDetails, type AromaMapDetailsIndex, type AromaTableSummary } from "../aroma-map";
import {
  AROMA_MAP_WARNING_NODE_LIMIT,
  AROMA_MAP_WARNING_EDGE_LIMIT,
  AROMA_MAP_RETAINED_RECIPE_LIMIT,
  AROMA_MAP_RETAINED_MEMBERSHIP_LIMIT,
  AROMA_MAP_CHOICES_RETAIN_LIMIT,
  AROMA_MAP_CHOICES_TEXT_RETAIN_LIMIT,
  aromaMapGraphRequiresRelease,
  aromaMapRequestSchema,
  aromaMapCancelSchema,
  aromaMapResultSchema,
  aromaMapChoicesSchema,
  aromaMapDetailsSchema,
  aromaMapDetailsRequestSchema,
  aromaTableRequestSchema,
  aromaTableResultSchema,
  type AromaMapData,
  type AromaMapChoices,
  type AromaMapSelection,
  type AromaMapResult,
  type AromaTableRequest,
  type AromaTableResult,
  type AromaTableData
} from "../../shared/application/aroma-map-contract";

export function aromaMapEnabled(database: VapiDB) {
  const preferences = JSON.parse(database.getAppState("app_preferences_v1") ?? "{}");
  return JSON.parse(preferences["vapi-settings-v2"] ?? "{}").aromaMapEnabled === true;
}
const keyOf = (selection: AromaMapSelection) => JSON.stringify({ ...selection, selectedIds: [] });
type Cached = { graph: AromaMapData; index: AromaMapDetailsIndex };
type TableCached = {
  summary: AromaTableSummary;
  index: AromaMapDetailsIndex;
  order?: { key: string; rows: AromaMapData["nodes"] };
};
type Access = <T>(operation: (db: VapiDB) => Promise<T>) => Promise<T>;
type Cancelled = { status: "cancelled" | "disabled" };
type RequestContext = {
  controller: AbortController;
  requestGeneration: number;
  requestRevision: string;
  invalidated: () => Cancelled["status"] | null;
};
const compare = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0);
function tablePage(cached: TableCached, command: AromaTableRequest): AromaTableData {
  const { summary } = cached;
  const sortKey = `${command.sort}:${command.direction}`;
  if (cached.order?.key !== sortKey) {
    const direction = command.direction === "asc" ? 1 : -1;
    const rows = [...summary.nodes].sort((left, right) => {
      const field = command.sort;
      const value =
        field === "recipes" || field === "connections"
          ? (left[field] ?? 0) - (right[field] ?? 0)
          : compare(left[field].toLowerCase(), right[field].toLowerCase());
      return (
        direction * value ||
        compare(left.name.toLowerCase(), right.name.toLowerCase()) ||
        compare(left.manufacturer.toLowerCase(), right.manufacturer.toLowerCase()) ||
        compare(left.id, right.id)
      );
    });
    cached.order = { key: sortKey, rows };
  }
  const totalRows = summary.nodes.length;
  const page = Math.max(1, Math.min(command.page, Math.ceil(totalRows / command.pageSize)));
  return aromaTableResultSchema.parse({
    status: "ready",
    selection: command.selection,
    rows: cached.order.rows.slice((page - 1) * command.pageSize, page * command.pageSize),
    focus: summary.focus,
    focusNodes: summary.focusNodes,
    page,
    pageSize: command.pageSize,
    totalRows,
    totalRecipes: summary.totalRecipes,
    totalFlavors: summary.totalFlavors,
    totalEdges: summary.totalEdges,
    referenceMax: summary.referenceMax
  }) as AromaTableData;
}
async function consume<T, R>(
  work: Generator<void, T>,
  context: RequestContext,
  finish: (value: T) => R
): Promise<R | Cancelled> {
  try {
    while (true) {
      const invalid = context.invalidated();
      if (invalid) return { status: invalid };
      const deadline = performance.now() + 8;
      do {
        const next = work.next();
        if (next.done) {
          const invalid = context.invalidated();
          return invalid ? { status: invalid } : finish(next.value);
        }
      } while (performance.now() < deadline && !context.controller.signal.aborted);
      await setImmediate();
    }
  } finally {
    work.return(undefined as never);
  }
}
const approvalLifetimeMs = 5 * 60 * 1000;
type Prepared = Cached & {
  key: string;
  owner: number;
  requestId: string;
  source: VapiDB;
  revision: string;
  generation: number;
  created: number;
  timer: ReturnType<typeof setTimeout>;
};
export function createAromaMapService() {
  const tasks = new Map<string, { controller: AbortController; owner: number; started: boolean }>();
  const graphs = new Map<string, Cached>();
  const graphOwners = new Map<number, string>();
  const tables = new Map<string, TableCached>();
  const tableOwners = new Map<number, string>();
  const ownerStates = new Map<number, object>();
  const pending = new Map<string, Prepared>();
  const remembered = new Map<
    string,
    {
      owner: number;
      source: VapiDB;
      revision: string;
      created: number;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  let source: VapiDB | null = null,
    revision = "",
    generation = 0,
    choices: AromaMapChoices | null = null;
  const discardPending = (token: string) => {
    const prepared = pending.get(token);
    if (prepared) clearTimeout(prepared.timer);
    pending.delete(token);
  };
  const discardRemembered = (key: string) => {
    const entry = remembered.get(key);
    if (entry) clearTimeout(entry.timer);
    remembered.delete(key);
  };
  const approvalKey = (owner: number, key: string) =>
    `${owner}:${createHash("sha256").update(key).digest("hex")}`;
  const rememberApproval = (owner: number, key: string) => {
    const digest = approvalKey(owner, key);
    discardRemembered(digest);
    if (remembered.size >= 16) discardRemembered(remembered.keys().next().value!);
    const timer = setTimeout(() => discardRemembered(digest), approvalLifetimeMs);
    timer.unref();
    remembered.set(digest, { owner, source: source!, revision, created: Date.now(), timer });
  };
  const approved = (owner: number, key: string) => {
    const entry = remembered.get(approvalKey(owner, key));
    return (
      !!entry &&
      entry.source === source &&
      entry.revision === revision &&
      Date.now() >= entry.created &&
      Date.now() - entry.created < approvalLifetimeMs
    );
  };
  const activate = (owner: number) => {
    if (!ownerStates.has(owner)) ownerStates.set(owner, {});
    return ownerStates.get(owner)!;
  };
  const pruneGraphs = () => {
    const used = new Set(graphOwners.values());
    for (const [key, entry] of graphs) if (entry.graph.releaseOnHide && !used.has(key)) graphs.delete(key);
    const unused = [...graphs.keys()].filter((key) => !used.has(key));
    for (const key of unused.slice(0, Math.max(0, unused.length - 2))) graphs.delete(key);
  };
  const pruneTables = () => {
    const used = new Set(tableOwners.values());
    for (const key of tables.keys()) if (!used.has(key)) tables.delete(key);
  };
  const attachTable = (owner: number, key: string) => {
    activate(owner);
    tableOwners.set(owner, key);
    graphOwners.delete(owner);
    for (const [token, prepared] of pending) if (prepared.owner === owner) discardPending(token);
    pruneTables();
    pruneGraphs();
  };
  const attach = (owner: number, key: string) => {
    activate(owner);
    graphOwners.set(owner, key);
    tableOwners.delete(owner);
    pruneTables();
    pruneGraphs();
  };
  const release = (owner: number, forgetApproval = false) => {
    ownerStates.delete(owner);
    graphOwners.delete(owner);
    tableOwners.delete(owner);
    pruneTables();
    for (const task of tasks.values()) if (task.owner === owner) task.controller.abort();
    for (const [token, entry] of pending) if (entry.owner === owner) discardPending(token);
    if (forgetApproval)
      for (const [key, entry] of remembered) if (entry.owner === owner) discardRemembered(key);
    pruneGraphs();
    if (!ownerStates.size && choices?.releaseOnHide) choices = null;
    return null;
  };
  const clear = (keepTask?: AbortController, preserveOwners = false) => {
    generation++;
    for (const task of tasks.values())
      if (task.controller !== keepTask && (!preserveOwners || task.started)) task.controller.abort();
    graphs.clear();
    graphOwners.clear();
    tables.clear();
    tableOwners.clear();
    if (!preserveOwners) ownerStates.clear();
    for (const token of pending.keys()) discardPending(token);
    for (const key of remembered.keys()) discardRemembered(key);
    choices = null;
  };
  const prepare = (db: VapiDB, keepTask?: AbortController) => {
    const next = db.readRevision();
    if (source !== db || revision !== next) {
      if (source !== null) clear(keepTask, source === db);
      source = db;
      revision = next;
    }
    if (!aromaMapEnabled(db)) {
      clear();
      return false;
    }
    for (const [token, prepared] of pending) {
      const age = Date.now() - prepared.created;
      if (age < 0 || age >= approvalLifetimeMs) discardPending(token);
    }
    for (const [key, entry] of remembered) {
      const age = Date.now() - entry.created;
      if (age < 0 || age >= approvalLifetimeMs) discardRemembered(key);
    }
    return true;
  };
  const withTask = <T>(
    requestId: string,
    access: Access,
    owner: number,
    operation: (db: VapiDB, context: RequestContext) => Promise<T>
  ): Promise<T | Cancelled> => {
    if (tasks.size >= 8 || tasks.has(requestId)) return Promise.resolve({ status: "cancelled" as const });
    const controller = new AbortController();
    const task = { controller, owner, started: false };
    tasks.set(requestId, task);
    activate(owner);
    return access(async (db) => {
      if (controller.signal.aborted) return { status: "cancelled" } as const;
      task.started = true;
      if (!prepare(db, controller)) return { status: "disabled" } as const;
      activate(owner);
      const requestGeneration = generation;
      const requestRevision = revision;
      const invalidated: RequestContext["invalidated"] = () => {
        if (controller.signal.aborted || generation !== requestGeneration || source !== db)
          return "cancelled";
        if (!aromaMapEnabled(db)) {
          clear();
          return "disabled";
        }
        const next = db.readRevision();
        if (next !== requestRevision) {
          clear(undefined, true);
          revision = next;
          return "cancelled";
        }
        return null;
      };
      return operation(db, { controller, requestGeneration, requestRevision, invalidated });
    }).finally(() => tasks.delete(requestId));
  };
  const publish = (owner: number, key: string, cached: Cached) => {
    graphs.set(key, { graph: cached.graph, index: cached.index });
    attach(owner, key);
    return cached.graph;
  };
  const requireApproval = (owner: number, key: string, requestId: string, cached: Cached) => {
    const token = randomUUID();
    if (pending.size >= 2) discardPending(pending.keys().next().value!);
    const timer = setTimeout(() => discardPending(token), approvalLifetimeMs);
    timer.unref();
    pending.set(token, {
      ...cached,
      key,
      owner,
      requestId,
      source: source!,
      revision,
      generation,
      created: Date.now(),
      timer
    });
    return {
      status: "confirmation",
      token,
      recipes: cached.index.recipes.size,
      nodes: cached.graph.nodes.length,
      connections: cached.graph.edges.length
    } as const;
  };
  return {
    release,
    captureOwner: (owner: number) => {
      const state = activate(owner);
      return () => ownerStates.get(owner) === state;
    },
    reset: () => {
      clear();
      source = null;
      revision = "";
    },
    cancel: (input: unknown, owner = 0) => {
      const { requestId } = aromaMapCancelSchema.parse(input);
      const task = tasks.get(requestId);
      if (task?.owner === owner) task.controller.abort();
      for (const [token, prepared] of pending)
        if (prepared.owner === owner && prepared.requestId === requestId) discardPending(token);
      return null;
    },
    choices: (db: VapiDB, owner = 0) => {
      if (!prepare(db)) return { enabled: false, rows: [], tags: [], tagsLimited: false };
      activate(owner);
      if (!choices) {
        choices = aromaMapChoicesSchema.parse(db.aromaMapChoices());
        let characters = 0;
        for (const row of choices.rows)
          characters += row.id.length + row.name.length + row.manufacturer.length;
        for (const tag of choices.tags) characters += tag.length;
        choices.releaseOnHide =
          choices.rows.length > AROMA_MAP_CHOICES_RETAIN_LIMIT ||
          choices.tags.length > AROMA_MAP_CHOICES_RETAIN_LIMIT ||
          characters > AROMA_MAP_CHOICES_TEXT_RETAIN_LIMIT;
      }
      return choices;
    },
    details: (db: VapiDB, input: unknown, owner = 0) => {
      const command = aromaMapDetailsRequestSchema.parse(input);
      const { selection, page, pageSize } = command;
      if (!prepare(db))
        return aromaMapDetailsSchema.parse({
          enabled: false,
          recipes: [],
          totalRecipes: 0,
          page: 1,
          pageSize
        });
      activate(owner);
      const key = keyOf(selection);
      const entry = graphs.get(key);
      const cached =
        command.view === "table"
          ? tableOwners.get(owner) === key
            ? tables.get(key)
            : undefined
          : entry && (!aromaMapGraphRequiresRelease(entry.graph) || graphOwners.get(owner) === key)
            ? entry
            : undefined;
      if (cached) {
        if (command.view === "table") attachTable(owner, key);
        else attach(owner, key);
      }
      return aromaMapDetailsSchema.parse(
        cached
          ? readAromaMapDetails(cached.index, selection.selectedIds, page, pageSize)
          : { enabled: true, recipes: [], totalRecipes: 0, stale: true, page: 1, pageSize }
      );
    },
    table: (input: unknown, access: Access, owner = 0): Promise<AromaTableResult> => {
      const command = aromaTableRequestSchema.parse(input);
      return withTask(command.requestId, access, owner, async (db, context) => {
        const selection = { ...command.selection, selectedIds: [] };
        const key = keyOf(selection);
        const cached = tables.get(key);
        if (cached) {
          attachTable(owner, key);
          return tablePage(cached, { ...command, selection });
        }
        let index: AromaMapDetailsIndex | undefined;
        const work = db.buildAromaTable(selection, (value) => {
          index = value;
        });
        return consume(work, context, (summary) => {
          if (!index) throw new Error("Invalid aroma table build result.");
          const value = { summary, index };
          // Validate the page before retaining any newly computed data.
          const page = tablePage(value, { ...command, selection });
          tables.set(key, value);
          attachTable(owner, key);
          return page;
        });
      });
    },
    request: (
      input: unknown,
      access: <T>(operation: (db: VapiDB) => Promise<T>) => Promise<T>,
      owner = 0
    ): Promise<AromaMapResult> => {
      const command = aromaMapRequestSchema.parse(input);
      return withTask(command.requestId, access, owner, async (db, context) => {
        const { requestGeneration, requestRevision } = context;
        const selection = { ...command.selection, selectedIds: [] };
        const key = keyOf(selection);
        if (command.confirmation) {
          const prepared = pending.get(command.confirmation);
          if (
            !prepared ||
            prepared.owner !== owner ||
            prepared.key !== key ||
            prepared.source !== db ||
            prepared.revision !== requestRevision ||
            prepared.generation !== requestGeneration
          )
            return { status: "cancelled" } as const;
          discardPending(command.confirmation);
          rememberApproval(owner, key);
          return publish(owner, key, prepared);
        }
        const cached = graphs.get(key);
        if (cached) {
          if (
            aromaMapGraphRequiresRelease(cached.graph) &&
            graphOwners.get(owner) !== key &&
            !approved(owner, key)
          )
            return requireApproval(owner, key, command.requestId, cached);
          attach(owner, key);
          if (aromaMapGraphRequiresRelease(cached.graph)) rememberApproval(owner, key);
          return cached.graph;
        }
        for (const prepared of pending.values())
          if (prepared.owner === owner && prepared.key === key)
            return requireApproval(owner, key, command.requestId, prepared);
        let index: AromaMapDetailsIndex | undefined;
        const work = db.buildAromaMap(selection, (value) => {
          index = value;
        });
        return consume(work, context, (value) => {
          const graph = aromaMapResultSchema.parse(value);
          if (graph.status !== "ready" || !index) throw new Error("Invalid aroma map build result.");
          const memberships = [...index.members.values()].reduce((total, ids) => total + ids.size, 0);
          graph.releaseOnHide =
            aromaMapGraphRequiresRelease(graph) ||
            index.recipes.size > AROMA_MAP_RETAINED_RECIPE_LIMIT ||
            memberships > AROMA_MAP_RETAINED_MEMBERSHIP_LIMIT ||
            graph.tags.length > AROMA_MAP_CHOICES_RETAIN_LIMIT ||
            graph.tags.reduce((total, tag) => total + tag.length, 0) > AROMA_MAP_CHOICES_TEXT_RETAIN_LIMIT;
          const result = { graph, index };
          if (
            (graph.nodes.length > AROMA_MAP_WARNING_NODE_LIMIT ||
              graph.edges.length > AROMA_MAP_WARNING_EDGE_LIMIT) &&
            !approved(owner, key)
          )
            return requireApproval(owner, key, command.requestId, result);
          return publish(owner, key, result);
        });
      });
    }
  };
}
