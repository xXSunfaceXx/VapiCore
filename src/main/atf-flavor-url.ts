export const buildAtfFlavorUrlFromSlug = (slugValue: string) =>
  `https://alltheflavors.com/flavor/${encodeURIComponent(slugValue.trim())}`;
