import { z } from "zod";
import { parseAtfGraphqlResponse } from "./atf-http";

const partialStatisticsResponse = z.object({
  data: z
    .object({
      flavors: z.object({ nodes: z.array(z.unknown()).max(200) }).passthrough()
    })
    .passthrough(),
  errors: z
    .array(
      z.object({
        message: z.string(),
        path: z.tuple([
          z.literal("flavors"),
          z.literal("nodes"),
          z.number().int().min(0).max(199),
          z.enum([
            "recipes",
            "averageMillipercent",
            "recMinMillipercent",
            "recMaxMillipercent",
            "flavorUsage"
          ])
        ]),
        extensions: z.object({ code: z.string().optional() }).optional()
      })
    )
    .min(1)
    .max(100)
});

/** Only errors tied to a specific requested statistic may leave valid catalog identities usable. */
export function parseAtfCatalogResponse(text: string, statisticsRequested: boolean) {
  if (statisticsRequested) {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      /* The shared parser reports malformed JSON below. */
    }
    const partial = partialStatisticsResponse.safeParse(raw);
    if (
      partial.success &&
      partial.data.errors.every(
        (error) =>
          error.path[2] < partial.data.data.flavors.nodes.length &&
          !["RATE_LIMITED", "TOO_MANY_REQUESTS"].includes(error.extensions?.code ?? "")
      )
    ) {
      const failed = new Set(partial.data.errors.map((error) => error.path[2]));
      return {
        data: {
          ...partial.data.data,
          flavors: {
            ...partial.data.data.flavors,
            nodes: partial.data.data.flavors.nodes.map((node, index) =>
              failed.has(index) && node !== null && typeof node === "object" && !Array.isArray(node)
                ? { ...node, recipes: undefined }
                : node
            )
          }
        }
      };
    }
  }
  return parseAtfGraphqlResponse(text, "ATF catalog");
}

/** A resolver failure for one requested flavor must not discard its independent neighbors. */
export function parseAtfCurveResponse(text: string, aliases: readonly string[]) {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    /* The shared parser reports malformed JSON below. */
  }
  const partial = z
    .object({
      data: z.record(z.string(), z.unknown()),
      errors: z
        .array(
          z.object({
            message: z.string(),
            path: z
              .array(z.union([z.string(), z.number()]))
              .min(1)
              .max(3),
            extensions: z.object({ code: z.string().optional() }).optional()
          })
        )
        .min(1)
        .max(100)
    })
    .safeParse(raw);
  if (
    partial.success &&
    partial.data.errors.every(
      (error) =>
        typeof error.path[0] === "string" &&
        aliases.includes(error.path[0]) &&
        Object.hasOwn(partial.data.data, error.path[0]) &&
        !["RATE_LIMITED", "TOO_MANY_REQUESTS"].includes(error.extensions?.code ?? "")
    )
  ) {
    const data = { ...partial.data.data };
    for (const error of partial.data.errors) data[String(error.path[0])] = null;
    return { data };
  }
  return parseAtfGraphqlResponse(text, "ATF curves");
}
