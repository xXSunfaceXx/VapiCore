import type Database from "better-sqlite3-multiple-ciphers";
import {
  BASELINE_SCHEMA_VERSION,
  VAPICORE_PROFILE_FORMAT_ID,
  VAPICORE_SQLITE_APPLICATION_ID
} from "./db-profile";

export const RECIPE_CURVES_TABLE = `
CREATE TABLE ingredient_recipe_curves (
  ingredient_id TEXT PRIMARY KEY REFERENCES ingredients(id) ON DELETE CASCADE
);
`;

const TABLES = `
CREATE TABLE meta (
  version INTEGER NOT NULL,
  format_id TEXT NOT NULL DEFAULT '${VAPICORE_PROFILE_FORMAT_ID}',
  min_reader_version INTEGER NOT NULL DEFAULT 1,
  min_writer_version INTEGER NOT NULL DEFAULT ${BASELINE_SCHEMA_VERSION}
);
CREATE TABLE storage_containers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL COLLATE NOCASE UNIQUE,
  color TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE ingredients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  manufacturer TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'Flavor',
  carrier TEXT NOT NULL,
  pg_pct REAL NOT NULL DEFAULT 100,
  vg_pct REAL NOT NULL DEFAULT 0,
  nic_strength_mg_ml REAL,
  density_g_ml REAL NOT NULL,
  user_single_pct REAL,
  user_recommended_pct REAL,
  user_max_pct REAL,
  steep_days INTEGER,
  steep_days_max INTEGER,
  vendor TEXT,
  purchase_date TEXT,
  purchase_cost REAL,
  purchase_volume_ml REAL,
  cost_per_ml REAL,
  stock_ml REAL NOT NULL DEFAULT 0,
  low_stock_threshold_ml REAL,
  storage_container_id TEXT,
  storage_position TEXT,
  url TEXT,
  shop_url TEXT,
  notes TEXT,
  rating REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_stashed INTEGER NOT NULL DEFAULT 1,
  category TEXT,
  categories_csv TEXT,
  tags_csv TEXT,
  atf_stats_json TEXT,
  atf_stats_updated_at TEXT,
  package_inventory_revision INTEGER NOT NULL DEFAULT 0,
  row_revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE inventory_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  package_management_enabled INTEGER NOT NULL DEFAULT 0 CHECK (package_management_enabled IN (0, 1)),
  recipe_package_management_enabled INTEGER NOT NULL DEFAULT 0 CHECK (recipe_package_management_enabled IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE ingredient_packages (
  id TEXT PRIMARY KEY,
  ingredient_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  capacity_ml REAL NOT NULL CHECK (capacity_ml > 0),
  remaining_ml REAL NOT NULL CHECK (remaining_ml >= 0 AND remaining_ml <= capacity_ml),
  storage_container_id TEXT,
  storage_position TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order >= 0),
  FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE CASCADE
);
CREATE TABLE recipes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  target_ml REAL NOT NULL,
  target_nic_mg_ml REAL NOT NULL,
  target_pg_pct REAL NOT NULL,
  target_vg_pct REAL NOT NULL,
  nic_base_strength REAL NOT NULL,
  nic_pg_pct REAL NOT NULL DEFAULT 50,
  nic_vg_pct REAL NOT NULL DEFAULT 50,
  nic_base_carrier TEXT NOT NULL,
  nic_base_density REAL NOT NULL,
  precedence TEXT NOT NULL,
  is_premix INTEGER NOT NULL,
  allow_nic_premix INTEGER NOT NULL,
  rating REAL NOT NULL DEFAULT 0,
  steep_days INTEGER,
  steep_alarm_enabled INTEGER NOT NULL DEFAULT 0,
  steep_mixed_at TEXT,
  tags_csv TEXT,
  categories_csv TEXT,
  notes TEXT,
  premix_stock_ml REAL,
  premix_track_inventory INTEGER NOT NULL DEFAULT 0,
  premix_stock_unit TEXT NOT NULL DEFAULT 'physical-ml',
  finished_stock_ml REAL,
  storage_container_id TEXT,
  storage_position TEXT,
  package_inventory_revision INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  row_revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE recipe_packages (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL,
  inventory_kind TEXT NOT NULL CHECK (inventory_kind IN ('primary', 'finished')),
  label TEXT NOT NULL DEFAULT '',
  capacity_ml REAL NOT NULL CHECK (capacity_ml > 0),
  remaining_ml REAL NOT NULL CHECK (remaining_ml >= 0 AND remaining_ml <= capacity_ml),
  storage_container_id TEXT,
  storage_position TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order >= 0),
  FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
);
CREATE TABLE recipe_lines (
  recipe_id TEXT NOT NULL,
  line_no INTEGER NOT NULL,
  ingredient_id TEXT NOT NULL,
  percent REAL NOT NULL,
  ingredient_snapshot_json TEXT,
  PRIMARY KEY (recipe_id, line_no),
  FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
);
CREATE TABLE atf_catalog (
  flavor_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  vendor_name TEXT,
  vendor_abbr TEXT,
  name_search_key TEXT NOT NULL DEFAULT '',
  vendor_name_search_key TEXT NOT NULL DEFAULT '',
  vendor_abbr_search_key TEXT NOT NULL DEFAULT '',
  recipes INTEGER NOT NULL DEFAULT 0,
  average_percent REAL NOT NULL DEFAULT 0,
  rec_min_percent REAL NOT NULL DEFAULT 0,
  rec_max_percent REAL NOT NULL DEFAULT 0,
  usage_json TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE atf_sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE app_state (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE shopping_list (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  manufacturer TEXT NOT NULL,
  linked_ingredient_id TEXT,
  atf_flavor_id INTEGER,
  atf_slug TEXT,
  shop_url TEXT,
  stock_ml REAL,
  storage_container_id TEXT,
  storage_position TEXT,
  ingredient_snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  row_revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE stock_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL,
  before_ml REAL,
  delta_ml REAL NOT NULL,
  after_ml REAL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE mix_batches (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL,
  recipe_name_snapshot TEXT NOT NULL,
  recipe_kind_snapshot TEXT NOT NULL,
  calculation_basis_ml REAL NOT NULL,
  produced_ml REAL NOT NULL,
  added_to_stock_ml REAL NOT NULL,
  total_cost_micros INTEGER NOT NULL,
  currency TEXT NOT NULL,
  cost_complete INTEGER NOT NULL,
  legacy_data INTEGER NOT NULL DEFAULT 0,
  mixed_at TEXT NOT NULL,
  recipe_snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE mix_batch_components (
  batch_id TEXT NOT NULL,
  line_no INTEGER NOT NULL,
  item_id TEXT,
  role TEXT NOT NULL,
  item_name_snapshot TEXT NOT NULL,
  manufacturer_snapshot TEXT NOT NULL,
  item_kind_snapshot TEXT NOT NULL,
  amount_ml REAL NOT NULL,
  tracked_ml REAL NOT NULL,
  untracked_ml REAL NOT NULL,
  unit_cost_micros INTEGER,
  total_cost_micros INTEGER,
  currency TEXT NOT NULL,
  cost_status TEXT NOT NULL,
  component_snapshot_json TEXT NOT NULL,
  PRIMARY KEY (batch_id, line_no),
  FOREIGN KEY (batch_id) REFERENCES mix_batches(id) ON DELETE CASCADE
);
CREATE TABLE inventory_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  operation_id TEXT NOT NULL,
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL,
  before_ml REAL,
  delta_ml REAL NOT NULL,
  after_ml REAL,
  item_name_snapshot TEXT NOT NULL,
  item_kind_snapshot TEXT NOT NULL,
  unit_cost_micros INTEGER,
  total_cost_micros INTEGER,
  currency TEXT NOT NULL,
  cost_status TEXT NOT NULL,
  batch_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(operation_id, item_type, item_id)
);
CREATE TABLE entity_revision_counter (id INTEGER PRIMARY KEY CHECK (id = 1), value INTEGER NOT NULL);
CREATE TABLE premix_inventory_profiles (
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  scope_id TEXT NOT NULL,
  profile_json TEXT NOT NULL,
  PRIMARY KEY (recipe_id, scope_id)
);
CREATE TABLE liquids (
  id TEXT PRIMARY KEY,
  source_recipe_id TEXT REFERENCES recipes(id) ON DELETE SET NULL,
  source_kind TEXT NOT NULL CHECK(source_kind IN ('recipe', 'premix')),
  name TEXT NOT NULL,
  stock_ml REAL NOT NULL DEFAULT 0 CHECK(stock_ml >= 0),
  produced_ml REAL NOT NULL CHECK(produced_ml >= 0),
  mixed_at TEXT,
  steep_started_at TEXT,
  steep_days INTEGER NOT NULL DEFAULT 0,
  nic_mg_ml REAL,
  pg_pct REAL,
  vg_pct REAL,
  snapshot_json TEXT NOT NULL,
  snapshot_known INTEGER NOT NULL DEFAULT 1,
  notes TEXT NOT NULL DEFAULT '',
  storage_container_id TEXT REFERENCES storage_containers(id) ON DELETE SET NULL,
  storage_position TEXT,
  row_revision INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE liquid_packages (
  id TEXT PRIMARY KEY,
  liquid_id TEXT NOT NULL REFERENCES liquids(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  capacity_ml REAL NOT NULL CHECK(capacity_ml > 0 AND capacity_ml <= 1000000),
  remaining_ml REAL NOT NULL CHECK(remaining_ml >= 0 AND remaining_ml <= capacity_ml),
  storage_container_id TEXT REFERENCES storage_containers(id) ON DELETE SET NULL,
  storage_position TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order >= 0)
);
`;

const INDEXES = `
CREATE INDEX idx_ingredients_name_nocase ON ingredients(name COLLATE NOCASE);
CREATE INDEX idx_ingredients_canonical_key ON ingredients((lower(trim(manufacturer)) || '::' || lower(trim(name))));
CREATE INDEX idx_ingredient_packages_ingredient ON ingredient_packages(ingredient_id);
CREATE INDEX idx_ingredient_packages_storage_container ON ingredient_packages(storage_container_id);
CREATE INDEX idx_recipe_packages_recipe ON recipe_packages(recipe_id);
CREATE INDEX idx_recipe_packages_storage_container ON recipe_packages(storage_container_id);
CREATE INDEX idx_recipe_lines_ingredient_id ON recipe_lines(ingredient_id);
CREATE INDEX idx_atf_catalog_name ON atf_catalog(name COLLATE NOCASE);
CREATE INDEX idx_atf_catalog_slug ON atf_catalog(slug);
CREATE INDEX idx_shopping_list_name ON shopping_list(name COLLATE NOCASE);
CREATE INDEX idx_shopping_list_updated ON shopping_list(updated_at DESC);
CREATE INDEX idx_stock_events_item ON stock_events(item_type, item_id, datetime(created_at));
CREATE INDEX idx_stock_events_item_id ON stock_events(item_id);
CREATE INDEX idx_stock_events_created_at ON stock_events(datetime(created_at));
CREATE INDEX idx_mix_batches_recipe ON mix_batches(recipe_id, datetime(mixed_at));
CREATE INDEX idx_mix_batches_mixed_at ON mix_batches(datetime(mixed_at));
CREATE INDEX idx_mix_batch_components_item ON mix_batch_components(item_id);
CREATE INDEX idx_inventory_ledger_item ON inventory_ledger(item_type, item_id, datetime(created_at));
CREATE INDEX idx_inventory_ledger_created_at ON inventory_ledger(datetime(created_at));
CREATE INDEX idx_inventory_ledger_batch ON inventory_ledger(batch_id);
CREATE INDEX idx_atf_catalog_name_key ON atf_catalog(name_search_key);
CREATE INDEX idx_ingredients_storage_container ON ingredients(storage_container_id);
CREATE INDEX idx_shopping_list_storage_container ON shopping_list(storage_container_id);
CREATE INDEX idx_recipes_storage_container ON recipes(storage_container_id);
CREATE INDEX liquid_packages_owner ON liquid_packages(liquid_id);
CREATE INDEX liquids_source ON liquids(source_recipe_id);
CREATE INDEX ingredient_packages_consumption_order ON ingredient_packages(ingredient_id, sort_order, id);
CREATE INDEX recipe_packages_consumption_order ON recipe_packages(recipe_id, sort_order, id);
CREATE INDEX liquid_packages_consumption_order ON liquid_packages(liquid_id, sort_order, id);
`;

const TRIGGERS = `
CREATE TRIGGER inventory_ledger_no_update
BEFORE UPDATE ON inventory_ledger BEGIN
  SELECT RAISE(ABORT, 'inventory_ledger is append-only');
END;
CREATE TRIGGER inventory_ledger_no_delete
BEFORE DELETE ON inventory_ledger BEGIN
  SELECT RAISE(ABORT, 'inventory_ledger is append-only');
END;
CREATE TRIGGER mix_batches_no_update
BEFORE UPDATE ON mix_batches BEGIN
  SELECT RAISE(ABORT, 'mix_batches is immutable');
END;
CREATE TRIGGER mix_batches_no_delete
BEFORE DELETE ON mix_batches BEGIN
  SELECT RAISE(ABORT, 'mix_batches is immutable');
END;
CREATE TRIGGER mix_batch_components_no_update
BEFORE UPDATE ON mix_batch_components BEGIN
  SELECT RAISE(ABORT, 'mix_batch_components is immutable');
END;
CREATE TRIGGER mix_batch_components_no_delete
BEFORE DELETE ON mix_batch_components BEGIN
  SELECT RAISE(ABORT, 'mix_batch_components is immutable');
END;
CREATE TRIGGER meta_version_no_downgrade
BEFORE UPDATE OF version ON meta
  WHEN NEW.version < OLD.version
BEGIN
  SELECT RAISE(ABORT, 'VapiCore database schema cannot be downgraded');
END;
CREATE TRIGGER ingredients_stock_required_insert
  BEFORE INSERT ON ingredients WHEN NEW.stock_ml IS NULL
  BEGIN SELECT RAISE(ABORT, 'Ingredient stock must be specified'); END;
CREATE TRIGGER ingredients_stock_required_update
  BEFORE UPDATE OF stock_ml ON ingredients WHEN NEW.stock_ml IS NULL
  BEGIN SELECT RAISE(ABORT, 'Ingredient stock must be specified'); END;
CREATE TRIGGER liquids_revision_update AFTER UPDATE ON liquids
  WHEN NEW.row_revision = OLD.row_revision
BEGIN UPDATE liquids SET row_revision = OLD.row_revision + 1 WHERE id = NEW.id; END;
CREATE TRIGGER liquid_storage_removed AFTER UPDATE OF storage_container_id ON liquids
  WHEN NEW.storage_container_id IS NULL AND NEW.storage_position IS NOT NULL
BEGIN UPDATE liquids SET storage_position = NULL WHERE id = NEW.id; END;
CREATE TRIGGER liquid_package_storage_removed AFTER UPDATE OF storage_container_id ON liquid_packages
  WHEN NEW.storage_container_id IS NULL AND NEW.storage_position IS NOT NULL
BEGIN UPDATE liquid_packages SET storage_position = NULL WHERE id = NEW.id; END;
CREATE TRIGGER liquid_package_location_revision AFTER UPDATE OF storage_container_id ON liquid_packages
  WHEN NEW.storage_container_id IS NOT OLD.storage_container_id
BEGIN UPDATE liquids SET row_revision = row_revision + 1 WHERE id = NEW.liquid_id; END;
CREATE TRIGGER storage_container_delete_guard
BEFORE DELETE ON storage_containers
  WHEN EXISTS (SELECT 1 FROM ingredients WHERE storage_container_id = OLD.id)
  OR EXISTS (SELECT 1 FROM shopping_list WHERE storage_container_id = OLD.id)
  OR EXISTS (SELECT 1 FROM ingredient_packages WHERE storage_container_id = OLD.id)
  OR EXISTS (SELECT 1 FROM recipes WHERE storage_container_id = OLD.id)
  OR EXISTS (SELECT 1 FROM recipe_packages WHERE storage_container_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'Storage container is still assigned');
END;
`;

// A restored snapshot already contains the original seeds and revisions.
// Load its rows before installing indexes and revision/append-only triggers.
export function createBaselineSchema(db: Database.Database, loadRows?: () => void): void {
  db.exec(TABLES);
  db.exec(RECIPE_CURVES_TABLE);
  loadRows?.();
  db.exec(INDEXES);
  db.exec(TRIGGERS);
  for (const [table, prefix] of [
    ["ingredients", "ingredients_storage_container"],
    ["recipes", "recipes_storage_container"],
    ["shopping_list", "shopping_storage_container"],
    ["ingredient_packages", "ingredient_packages_storage"],
    ["recipe_packages", "recipe_packages_storage"]
  ] as const) {
    for (const action of ["insert", "update"] as const) {
      const event = action === "insert" ? "INSERT" : "UPDATE OF storage_container_id";
      db.exec(`CREATE TRIGGER ${prefix}_${action}_guard
        BEFORE ${event} ON ${table}
        WHEN NEW.storage_container_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM storage_containers WHERE id = NEW.storage_container_id)
        BEGIN
          SELECT RAISE(ABORT, 'Unknown storage container');
        END;`);
    }
  }
  for (const table of ["ingredients", "recipes", "shopping_list"] as const) {
    db.exec(`
      CREATE TRIGGER ${table}_revision_insert AFTER INSERT ON ${table}
      BEGIN
        UPDATE entity_revision_counter SET value = value + 1 WHERE id = 1;
        UPDATE ${table} SET row_revision = (SELECT value FROM entity_revision_counter WHERE id = 1) WHERE id = NEW.id;
      END;
      CREATE TRIGGER ${table}_revision_update AFTER UPDATE ON ${table}
      WHEN NEW.row_revision = OLD.row_revision
      BEGIN
        UPDATE entity_revision_counter SET value = value + 1 WHERE id = 1;
        UPDATE ${table} SET row_revision = (SELECT value FROM entity_revision_counter WHERE id = 1) WHERE id = NEW.id;
      END;`);
  }
  db.pragma(`application_id = ${VAPICORE_SQLITE_APPLICATION_ID}`);
}

export function createBaseline(db: Database.Database): void {
  createBaselineSchema(db);
  db.prepare("INSERT INTO meta(version, min_writer_version) VALUES (?, ?)").run(
    BASELINE_SCHEMA_VERSION,
    BASELINE_SCHEMA_VERSION
  );
  db.exec(
    "INSERT INTO inventory_config (id) VALUES (1); INSERT INTO entity_revision_counter (id, value) VALUES (1, 0);"
  );
  db.prepare("INSERT INTO app_state(key, value_json) VALUES ('database_created_at_v1', ?)").run(
    JSON.stringify(new Date().toISOString())
  );
}
