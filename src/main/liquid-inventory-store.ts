import { replacementPackagePositions } from "./package-order";
import { decodePackageStorage, packageStorageProjection } from "./package-storage-projection";
import type Database from "better-sqlite3-multiple-ciphers";
import { randomUUID } from "node:crypto";
import {
  liquidEditSchema,
  liquidPackagesReplaceSchema,
  liquidRowSchema,
  liquidSummarySchema,
  liquidPackageRowSchema,
  type LiquidEdit,
  type LiquidPackageInput,
  type LiquidPackageRow,
  type LiquidRow,
  type LiquidSummary,
  type LiquidSnapshot
} from "../shared/liquid-inventory";
import type { RecipePackageOutputTarget } from "../shared/types";
import { roundTo } from "../shared/utils/math";
import { readLiquidListMetadata, readLiquidProductionCost } from "./liquid-list-metadata";
import { MixPreviewChangedError } from "./mix-preview-error";

export type LiquidProduction = Pick<
  LiquidRow,
  | "id"
  | "source_recipe_id"
  | "source_kind"
  | "name"
  | "produced_ml"
  | "mixed_at"
  | "steep_started_at"
  | "steep_days"
  | "nic_mg_ml"
  | "pg_pct"
  | "vg_pct"
  | "snapshot_json"
>;

export class LiquidInventoryStore {
  constructor(
    private readonly db: Database.Database,
    private readonly packageMode: () => boolean
  ) {}

  list(): LiquidSummary[] {
    return this.db
      .prepare(
        `SELECT liquids.id, source_recipe_id, source_kind, name, stock_ml, produced_ml, mixed_at,
      steep_started_at, steep_days, nic_mg_ml, pg_pct, vg_pct, snapshot_known, notes,
      storage_container_id, storage_position, row_revision, created_at, updated_at,
      CASE WHEN json_valid(snapshot_json) THEN
        json_extract(snapshot_json, '$.formula', '$.components', '$.recipe.categories_csv')
      END AS list_metadata_json,
      (SELECT json_array(batch.total_cost_micros, batch.currency, batch.cost_complete,
        (SELECT COUNT(*) FROM mix_batch_components WHERE batch_id = batch.id AND cost_status = 'known'))
        FROM mix_batches AS batch WHERE batch.id = substr(liquids.id, 8)
          AND liquids.id = 'liquid:' || batch.id) AS production_cost_json,
      ${packageStorageProjection("liquid_packages", "liquid_id", "liquids.id")},
      (SELECT COUNT(*) FROM liquid_packages WHERE liquid_id = liquids.id) AS package_count
      FROM liquids ORDER BY created_at DESC, id`
      )
      .all()
      .map((row) => {
        const record = row as Record<string, unknown>;
        return liquidSummarySchema.parse({
          ...decodePackageStorage(record),
          production_cost: readLiquidProductionCost(record.production_cost_json),
          ...readLiquidListMetadata(record.list_metadata_json)
        });
      });
  }

  get(id: string): LiquidRow | null {
    const row = this.db
      .prepare(
        `SELECT liquids.*, ${packageStorageProjection("liquid_packages", "liquid_id", "liquids.id")} FROM liquids WHERE id = ?`
      )
      .get(id);
    return row ? liquidRowSchema.parse(decodePackageStorage(row as object)) : null;
  }

  packages(id: string): LiquidPackageRow[] {
    return this.db
      .prepare(
        "SELECT id, liquid_id, label, capacity_ml, remaining_ml, storage_container_id, storage_position, created_at, updated_at FROM liquid_packages WHERE liquid_id = ? ORDER BY sort_order, julianday(created_at), id"
      )
      .all(id)
      .map((row) => liquidPackageRowSchema.parse(row));
  }

  snapshot(id: string): LiquidSnapshot | null {
    const liquid = this.get(id);
    return liquid
      ? { liquid, packages: this.packages(id), package_management_enabled: this.packageMode() }
      : null;
  }

  private requireRevision(id: string, revision: number): LiquidRow {
    const current = this.get(id);
    if (!current || current.row_revision !== revision)
      throw new Error("Liquid changed. Please refresh and retry.");
    return current;
  }

  private assertStorage(container: string | null, position: string | null) {
    if (!container && position) throw new Error("A position requires a storage container.");
    if (container && !this.db.prepare("SELECT 1 FROM storage_containers WHERE id = ?").get(container)) {
      throw new Error("Storage container no longer exists.");
    }
  }

  edit(raw: LiquidEdit): LiquidRow {
    const { id, expectedRevision, patch } = liquidEditSchema.parse(raw);
    return this.db
      .transaction(() => {
        const current = this.requireRevision(id, expectedRevision);
        if (
          this.packageMode() &&
          (patch.stock_ml !== undefined ||
            patch.storage_container_id !== undefined ||
            patch.storage_position !== undefined)
        ) {
          throw new Error("Manage liquid stock and storage through its packages.");
        }
        const next = { ...current, ...patch };
        if (!next.storage_container_id) next.storage_position = null;
        this.assertStorage(next.storage_container_id, next.storage_position);
        this.db
          .prepare(
            `UPDATE liquids SET name = @name, stock_ml = @stock_ml, notes = @notes,
        steep_days = @steep_days, steep_started_at = @steep_started_at,
        storage_container_id = @storage_container_id, storage_position = @storage_position,
        updated_at = CURRENT_TIMESTAMP WHERE id = @id`
          )
          .run(next);
        return this.get(id)!;
      })
      .immediate();
  }

  replacePackages(id: string, expectedRevision: number, packages: LiquidPackageInput[]): LiquidSnapshot {
    const input = liquidPackagesReplaceSchema.parse({ id, expectedRevision, packages });
    return this.db
      .transaction(() => {
        this.requireRevision(id, expectedRevision);
        if (!this.packageMode()) throw new Error("Liquid package management is disabled.");
        if (new Set(input.packages.map((entry) => entry.id)).size !== input.packages.length) {
          throw new Error("Duplicate liquid package.");
        }
        for (const entry of input.packages) {
          if (entry.remaining_ml > entry.capacity_ml) throw new Error("Liquid package capacity exceeded.");
          this.assertStorage(entry.storage_container_id ?? null, entry.storage_position ?? null);
          const owner = this.db
            .prepare("SELECT liquid_id FROM liquid_packages WHERE id = ?")
            .get(entry.id) as { liquid_id: string } | undefined;
          if (owner && owner.liquid_id !== id) throw new Error("Liquid package belongs to another liquid.");
        }
        const previous = new Map(this.packages(id).map((entry) => [entry.id, entry]));
        const positions = replacementPackagePositions(
          this.db,
          "liquid",
          id,
          input.packages.map((entry) => entry.id)
        );
        this.db.prepare("DELETE FROM liquid_packages WHERE liquid_id = ?").run(id);
        const insert = this.db
          .prepare(`INSERT INTO liquid_packages (id, liquid_id, label, capacity_ml, remaining_ml,
        storage_container_id, storage_position, created_at, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        for (const entry of input.packages) {
          insert.run(
            entry.id,
            id,
            entry.label,
            entry.capacity_ml,
            roundTo(entry.remaining_ml, 6),
            entry.storage_container_id,
            entry.storage_container_id ? entry.storage_position : null,
            previous.get(entry.id)?.created_at ?? new Date().toISOString(),
            positions.get(entry.id)!
          );
        }
        const stock = roundTo(
          input.packages.reduce((sum, entry) => sum + entry.remaining_ml, 0),
          6
        );
        this.db
          .prepare("UPDATE liquids SET stock_ml = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
          .run(stock, id);
        return this.snapshot(id)!;
      })
      .immediate();
  }

  delete(id: string, expectedRevision: number): boolean {
    return this.db
      .transaction(() => {
        this.requireRevision(id, expectedRevision);
        return this.db.prepare("DELETE FROM liquids WHERE id = ?").run(id).changes === 1;
      })
      .immediate();
  }

  produce(production: LiquidProduction, output?: RecipePackageOutputTarget | null): LiquidRow {
    return this.db
      .transaction(() => {
        const now = new Date().toISOString();
        const row = liquidRowSchema.parse({
          ...production,
          stock_ml: production.produced_ml,
          snapshot_known: 1,
          notes: "",
          storage_container_id: null,
          storage_position: null,
          row_revision: 0,
          created_at: now,
          updated_at: now
        });
        if (row.produced_ml <= 0) throw new Error("Liquid production must be positive.");
        if (!this.packageMode() && output)
          throw new Error("Liquid package management changed. Please retry.");
        this.db
          .prepare(
            `INSERT INTO liquids (id, source_recipe_id, source_kind, name, stock_ml, produced_ml,
        mixed_at, steep_started_at, steep_days, nic_mg_ml, pg_pct, vg_pct, snapshot_json)
        VALUES (@id, @source_recipe_id, @source_kind, @name, @stock_ml, @produced_ml,
        @mixed_at, @steep_started_at, @steep_days, @nic_mg_ml, @pg_pct, @vg_pct, @snapshot_json)`
          )
          .run(row);
        if (this.packageMode()) {
          const target = output ?? {
            mode: "new",
            package_id: `liquid-pkg:${randomUUID()}`,
            label: "",
            amount_ml: row.produced_ml,
            capacity_ml: Math.ceil(row.produced_ml),
            storage_container_id: null,
            storage_position: null,
            expected_remaining_ml: null
          };
          if (Math.abs(target.amount_ml - row.produced_ml) > 0.0005)
            throw new MixPreviewChangedError("Liquid output amount changed.");
          this.assertStorage(target.storage_container_id, target.storage_position);
          if (
            target.mode !== "new" ||
            target.expected_remaining_ml !== null ||
            !Number.isFinite(target.capacity_ml) ||
            target.capacity_ml < row.produced_ml
          ) {
            throw new Error("New liquid package output is invalid.");
          }
          this.replacePackages(row.id, 0, [
            {
              id: target.package_id,
              label: target.label,
              capacity_ml: target.capacity_ml,
              remaining_ml: row.produced_ml,
              storage_container_id: target.storage_container_id,
              storage_position: target.storage_position
            }
          ]);
        }
        return this.get(row.id)!;
      })
      .immediate();
  }

  changePackageMode(enabled: boolean) {
    if (enabled) {
      for (const liquid of this.list()) {
        if (this.packages(liquid.id).length > 0 || liquid.stock_ml <= 0) continue;
        if (liquid.stock_ml > 1_000_000)
          throw new Error("Liquid stock exceeds the maximum package capacity.");
        this.db
          .prepare(
            `INSERT INTO liquid_packages (id, liquid_id, label, capacity_ml, remaining_ml,
          storage_container_id, storage_position) VALUES (?, ?, '', ?, ?, ?, ?)`
          )
          .run(
            `liquid-pkg:${randomUUID()}`,
            liquid.id,
            Math.ceil(liquid.stock_ml),
            liquid.stock_ml,
            liquid.storage_container_id,
            liquid.storage_position
          );
        this.db.prepare("UPDATE liquids SET row_revision = row_revision + 1 WHERE id = ?").run(liquid.id);
      }
    } else {
      for (const liquid of this.list()) {
        const entries = this.packages(liquid.id);
        const first = entries.find((entry) => entry.remaining_ml > 0) ?? entries[0];
        const stock = roundTo(
          entries.reduce((sum, entry) => sum + entry.remaining_ml, 0),
          6
        );
        this.db
          .prepare(
            `UPDATE liquids SET stock_ml = ?, storage_container_id = ?, storage_position = ?,
          updated_at = CURRENT_TIMESTAMP WHERE id = ?`
          )
          .run(stock, first?.storage_container_id ?? null, first?.storage_position ?? null, liquid.id);
      }
      this.db.exec("DELETE FROM liquid_packages");
    }
  }
}
