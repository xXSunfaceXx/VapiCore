import qrTexts from "../../shared/application/recipe-qr-texts.json";
import { randomUUID, createHash } from "node:crypto";
import type { VapiDB } from "../db";
import { writePrivateFileAtomic } from "../private-files";
import type { RecipeSharePayload } from "../../shared/contracts/recipe-exchange";
import {
  qrCopyRequestSchema,
  qrExportRequestSchema,
  qrExportPreviewSchema,
  type QrExportRequest,
  qrFinishSchema
} from "../../shared/application/recipe-qr-contract";
import { classifyRecipeQr, buildRecipeQrText } from "../../shared/application/recipe-qr-protocol";
import {
  buildIngredientQrText,
  type IngredientQrExport,
  type IngredientQrField
} from "../../shared/application/ingredient-qr";
import { readIngredientQr } from "./ingredient-qr-values";
import { inspectQrImage, MAX_QR_EXPORT_PNG_BYTES, QR_EXPORT_SIZE } from "../../shared/application/qr-image";
import { readRecipeQrImage } from "./recipe-qr-files";
import { shareFromRecipe } from "./exchange-values";
import { exportPath } from "./exchange-files";
import { ExchangeError } from "./exchange-error";
type RenderCard =
  | { name: string; lines: RecipeSharePayload["lines"]; language: string; totalPercent: string }
  | { name: string; ingredient: IngredientQrExport; language: string };

export type RecipeQrPorts = {
  pickQrImage: (language: string) => Promise<string | null>;
  renderQr: (text: string, card: RenderCard) => Promise<Buffer>;
  copyQr: (bytes: Buffer, filename: string) => Promise<void>;
};
type Reference = { token: string; database: VapiDB; generation: number; createdAt: number };
type Rendered = Reference & {
  request: QrExportRequest;
  hash: string;
  bytes: Buffer;
  name: string;
};

function qrFilename({ name, request }: Rendered) {
  const kind = request.group === "ingredients" ? "ingredient" : "recipe";
  const prefix = "VapiCore-";
  const suffix = `.${kind}.qr.png`;
  const safeName = name.replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}<>:"/\\|?*]/gu, "_");
  let bytes = Buffer.byteLength(prefix + suffix);
  let stem = "";
  for (const character of safeName) {
    bytes += Buffer.byteLength(character);
    if (stem.length + character.length > 80 || bytes > 255) break;
    stem += character;
  }
  return prefix + (stem.replace(/[. ]+$/u, "") || kind) + suffix;
}

// Add the decimal values printed on the card, including small values written with an exponent.
function totalFlavorPercent(lines: RecipeSharePayload["lines"]) {
  const terms = lines.map(({ percent }) => {
    const [mantissa, exponent = "0"] = String(percent).split("e");
    const [whole, fraction = ""] = mantissa!.split(".");
    return { units: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
  });
  const places = Math.max(0, ...terms.map((term) => term.places));
  const units = terms.reduce((sum, term) => sum + term.units * 10n ** BigInt(places - term.places), 0n);
  const digits = units.toString().padStart(places + 1, "0");
  const point = digits.length - places;
  const fraction = digits.slice(point).replace(/0+$/, "");
  return fraction ? digits.slice(0, point) + "." + fraction : digits.slice(0, point);
}

export function createRecipeQrService(deps: {
  access: <Value>(operation: (database: VapiDB) => Value | Promise<Value>) => Promise<Value>;
  exclusive: <Value>(operation: () => Promise<Value>) => Promise<Value>;
  ports: () => Partial<RecipeQrPorts> & {
    pickExport: (request: { name: string; extension: string; language: string }) => Promise<string | null>;
  };
  profileDirectory: string;
  generation: () => number;
  language: () => string;
}) {
  let input: Reference | null = null;
  let rendered: Rendered | null = null;
  const reference = (database: VapiDB): Reference => ({
    token: randomUUID(),
    database,
    generation: deps.generation(),
    createdAt: Date.now()
  });
  const valid = (value: Reference | null, database: VapiDB, token: string) => {
    if (
      !value ||
      value.database !== database ||
      value.token !== token ||
      value.generation !== deps.generation() ||
      Date.now() - value.createdAt > 30 * 60 * 1000
    )
      throw new ExchangeError("EXCHANGE_EXPIRED");
  };
  const source = (database: VapiDB, request: QrExportRequest) => {
    try {
      if (request.group === "ingredients") {
        const { payload, availableFields } = readIngredientQr(database, request.id, request.fields);
        return {
          name: payload.name,
          text: buildIngredientQrText(payload),
          ingredient: payload,
          availableFields
        };
      }
      const recipe = database.getRecipeWithLines(request.id)?.recipe;
      if (!recipe || Boolean(recipe.is_premix) !== (request.group === "premixes"))
        throw new ExchangeError("EXCHANGE_EXPIRED");
      const share = shareFromRecipe(database, request.id);
      return { name: share.recipe.name, lines: share.lines, text: buildRecipeQrText(share) };
    } catch (error) {
      if (error instanceof ExchangeError) throw error;
      throw new ExchangeError(
        error instanceof Error && error.message === "QR_EXPORT_TOO_LARGE"
          ? "QR_EXPORT_TOO_LARGE"
          : "EXCHANGE_EMPTY"
      );
    }
  };
  const hash = (text: string) => createHash("sha256").update(text).digest("hex");
  const assertSource = (database: VapiDB, request: QrExportRequest, expectedHash: string) => {
    try {
      if (hash(source(database, request).text) === expectedHash) return;
    } catch {
      // A removed ingredient or a value that has grown beyond QR capacity also invalidates this card.
    }
    throw new ExchangeError("EXCHANGE_EXPIRED");
  };
  const current = (database: VapiDB, token: string) => {
    valid(rendered, database, token);
    const value = rendered!;
    assertSource(database, value.request, value.hash);
    return value;
  };
  const renderCard = async <T>(
    parsed: QrExportRequest,
    use: (value: Rendered, availableFields?: IngredientQrField[]) => T | Promise<T>
  ) => {
    const render = deps.ports().renderQr;
    if (!render) throw new ExchangeError("EXCHANGE_UNAVAILABLE");
    const { captured, data } = await deps.access((database) => ({
      captured: reference(database),
      data: source(database, parsed)
    }));
    const language = deps.language();
    const card: RenderCard = data.ingredient
      ? { name: data.name, ingredient: data.ingredient, language }
      : { name: data.name, lines: data.lines, language, totalPercent: totalFlavorPercent(data.lines) };
    const bytes = await render(data.text, card);
    const image = inspectQrImage(bytes);
    if (
      image.mime !== "image/png" ||
      image.width !== QR_EXPORT_SIZE ||
      image.height < QR_EXPORT_SIZE ||
      bytes.length > MAX_QR_EXPORT_PNG_BYTES
    )
      throw new ExchangeError("EXCHANGE_EXPORT_FAILED");
    return deps.access((database) => {
      valid(captured, database, captured.token);
      const sourceHash = hash(data.text);
      assertSource(database, parsed, sourceHash);
      return use(
        { ...captured, request: parsed, name: data.name, hash: sourceHash, bytes: Buffer.from(bytes) },
        data.availableFields
      );
    });
  };
  const copy = async (value: Rendered) => {
    const write = deps.ports().copyQr;
    if (!write) throw new ExchangeError("EXCHANGE_UNAVAILABLE");
    try {
      await write(Buffer.from(value.bytes), qrFilename(value));
    } catch {
      throw new ExchangeError("QR_COPY_FAILED");
    }
    return true as const;
  };
  return {
    reset: () => {
      input = null;
      rendered = null;
    },
    discard: (token: string) => {
      let removed = false;
      if (input?.token === token) {
        input = null;
        removed = true;
      }
      if (rendered?.token === token) {
        rendered = null;
        removed = true;
      }
      return removed;
    },
    resolveInput: (database: VapiDB, token: string, text: string) => {
      valid(input, database, token);
      try {
        return classifyRecipeQr(
          text,
          (qrTexts[deps.language() as keyof typeof qrTexts] ?? qrTexts.en)["ui.recipe.unnamed"]
        );
      } catch {
        throw new ExchangeError("QR_UNSUPPORTED");
      }
    },
    pick: () =>
      deps.exclusive(async () => {
        const pick = deps.ports().pickQrImage;
        if (!pick) throw new ExchangeError("EXCHANGE_UNAVAILABLE");
        const captured = await deps.access((database) => ({
          ...reference(database),
          language: deps.language()
        }));
        const filename = await pick(captured.language);
        if (!filename) return null;
        await deps.access((database) => valid(captured, database, captured.token));
        const bytes = await readRecipeQrImage(filename);
        return deps.access((database) => {
          valid(captured, database, captured.token);
          input = captured;
          return { token: captured.token, base64: bytes.toString("base64") };
        });
      }),
    preview: (request: unknown) =>
      deps.exclusive(() =>
        renderCard(qrExportRequestSchema.parse(request), (value, availableFields) => {
          rendered = value;
          return qrExportPreviewSchema.parse({
            token: value.token,
            name: value.name,
            availableFields,
            dataUrl: "data:image/png;base64," + value.bytes.toString("base64")
          });
        })
      ),
    copyEntry: (request: unknown) =>
      deps.exclusive(() => {
        const { id, group } = qrCopyRequestSchema.parse(request);
        return renderCard(group === "ingredients" ? { group, id, fields: [] } : { group, id }, copy);
      }),
    finish: (request: unknown) =>
      deps.exclusive(async () => {
        const command = qrFinishSchema.parse(request);
        if (command.action === "copy")
          return deps.access((database) => copy(current(database, command.token)));
        const value = await deps.access((database) => current(database, command.token));
        const filename = await deps.ports().pickExport({
          name: qrFilename(value),
          extension: "png",
          language: deps.language()
        });
        if (!filename) return false;
        return deps.access(async (database) => {
          current(database, command.token);
          try {
            await writePrivateFileAtomic(exportPath(filename, "png", deps.profileDirectory), value.bytes);
          } catch {
            throw new ExchangeError("EXCHANGE_EXPORT_FAILED");
          }
          return true;
        });
      })
  };
}
