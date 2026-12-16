// Minimum space for typical list values; grow distributes spare space as the window widens.
export const listColumnSizes = {
  kind: { preferredWidth: 54, grow: 0.1 },
  manufacturer: { preferredWidth: 56, grow: 0.1 },
  name: { preferredWidth: 126, grow: 5 },
  rating: { preferredWidth: 104 },
  stock: { preferredWidth: 54, grow: 0.6 },
  steepDays: { preferredWidth: 47, grow: 0.4 },
  aroma: { preferredWidth: 74, grow: 1.4 },
  storage: { preferredWidth: 98, grow: 3 },
  nicotine: { preferredWidth: 48, grow: 0.2 },
  dosage: { preferredWidth: 53, grow: 0.2 },
  dosageRange: { preferredWidth: 84, grow: 0.4 },
  ratio: { preferredWidth: 56, grow: 0.3 },
  price: { preferredWidth: 68, grow: 0.6 },
  link: { preferredWidth: 54, grow: 0.2 },
  tags: { preferredWidth: 92, grow: 2 },
  packageCount: { preferredWidth: 48, grow: 0.3 },
  maturation: { preferredWidth: 88, grow: 1 },
  updatedAt: { preferredWidth: 116, grow: 0.7 }
};
