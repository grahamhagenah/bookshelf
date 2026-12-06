// The dashboard catalog's filters, for the page and its loader alike

export const CATALOG_FILTERS = [
  ["all", "All"],
  ["needs", "Needs a look"],
  ["shelves", "On shelves"],
  ["popular", "Popular"],
  ["no-cover", "No cover"],
  ["no-subjects", "No subjects"],
  ["edited", "Fixed by hand"],
  ["hidden", "Hidden"],
] as const;
export type CatalogFilter = (typeof CATALOG_FILTERS)[number][0];

export function catalogFilter(value: string | null): CatalogFilter {
  return CATALOG_FILTERS.find(([key]) => key === value)?.[0] ?? "all";
}
