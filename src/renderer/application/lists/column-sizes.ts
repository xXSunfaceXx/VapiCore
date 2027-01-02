// Grow text fields first. Explicit widths can exceed the old automatic limits.
export const listColumnSizes = {
  kind: { preferredWidth: 60, minWidth: 42, legacyLimit: 160 },
  manufacturer: { preferredWidth: 56, minWidth: 40, fitWidth: 36, legacyLimit: 240 },
  name: { preferredWidth: 132, minWidth: 76, grow: 5 },
  rating: { preferredWidth: 104, minWidth: 76, legacyLimit: 104, grow: 0 },
  stock: { preferredWidth: 70, minWidth: 44, legacyLimit: 160 },
  steepDays: { preferredWidth: 40, minWidth: 30, legacyLimit: 76 },
  storage: { preferredWidth: 104, minWidth: 54, fitWidth: 72, legacyLimit: 320, grow: 1 },
  batch: { preferredWidth: 112, minWidth: 64, legacyLimit: 200 },
  nicotine: { preferredWidth: 44, minWidth: 35, legacyLimit: 64 },
  dosage: { preferredWidth: 61, minWidth: 38, legacyLimit: 96 },
  emptyDosage: { preferredWidth: 48, minWidth: 38, fitWidth: 22, legacyLimit: 96 },
  dosageRange: { preferredWidth: 84, minWidth: 54, legacyLimit: 160 },
  ratio: { preferredWidth: 56, minWidth: 44, legacyLimit: 90 },
  price: { preferredWidth: 80, minWidth: 48, legacyLimit: 164 },
  link: { preferredWidth: 54, minWidth: 40, legacyLimit: 100 },
  tags: { preferredWidth: 96, minWidth: 56, grow: 2 },
  packageCount: { preferredWidth: 48, minWidth: 32, legacyLimit: 80 },
  maturation: { preferredWidth: 100, minWidth: 52, legacyLimit: 240 },
  updatedAt: { preferredWidth: 102, minWidth: 68, legacyLimit: 180 }
};

// Use the full list, not the current page or search result.
export function maxCategoryCount(rows: readonly { categories: readonly string[] }[]) {
  let count = 0;
  for (const row of rows) {
    if (row.categories.length >= 4) return 4;
    count = Math.max(count, row.categories.length);
  }
  return count;
}

// Four 20px icons plus gaps and padding fit by default. Larger sets can be widened.
export function aromaColumnSize(count: number) {
  const icons = Math.min(4, count);
  return {
    preferredWidth: Math.max(50, icons * 23 + 5),
    minWidth: 30,
    fitWidth: Math.max(21, icons * 10),
    legacyLimit: 480
  };
}
