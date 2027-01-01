export type LabelEntry = {
  kind: "ingredient" | "recipe" | "premix" | "liquid";
  id: string;
  batch?: string;
};

// Scoped to a single workspace and discarded on lock or profile change.
export type LabelSession = {
  draft?: unknown;
  target?: LabelEntry | null;
};
