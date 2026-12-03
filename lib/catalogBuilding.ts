import { BUILDING_SEARCH_ALIASES } from "../data/buildings";

/** Lowercase, with spaces, plus signs, underscores, and hyphens treated as one separator. */
function catalogBuildingKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[+_\s-]+/g, " ").trim();
}

/**
 * Catalog-name match used by the quote widget.
 * Exact after the slug key above. No prefix or fuzzy match.
 * Two catalog names that share a key stay unmatched.
 * A saved spelling in BUILDING_SEARCH_ALIASES resolves only when that
 * display name is in the list, and only when the alias key is exact.
 */
export function matchCatalogBuilding(
  names: readonly string[],
  raw: string | null | undefined
): string | null {
  const query = catalogBuildingKey(raw ?? "");
  if (!query) return null;
  const hits = names.filter((name) => catalogBuildingKey(name) === query);
  if (hits.length > 1) return null;
  if (hits.length === 1) return hits[0];
  const aliasHits = names.filter((name) =>
    (BUILDING_SEARCH_ALIASES[name] ?? []).some((alias) => catalogBuildingKey(alias) === query)
  );
  if (aliasHits.length !== 1) return null;
  return aliasHits[0];
}

/** Building picker search. The old spelling matches; the list still shows the display name. */
export function buildingMatchesSearch(name: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  if (name.toLowerCase().includes(q)) return true;
  return (BUILDING_SEARCH_ALIASES[name] ?? []).some((alias) => alias.toLowerCase().includes(q));
}

export type LandingBuilding = {
  building: string;
  buildingParamRaw: string;
  buildingUnmatched: boolean;
  line: string;
};

/**
 * Building and exact line from a quote URL. An organic visit (no b or
 * building param) stays empty. A deep link resolves on a catalog name or its
 * slug. preppyservices.com posts that slug as ?building= (gran-paraiso).
 * An empty or unmatched param stays empty and does not fall back to the
 * first catalog name.
 */
export function resolveLandingBuilding(
  names: readonly string[],
  search: string,
  lineExists: (building: string, line: string) => boolean
): LandingBuilding {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const buildingParamRaw = (params.get("b") || params.get("building") || "").trim();
  const matched = matchCatalogBuilding(names, buildingParamRaw);
  const rawLine = params.get("line") || params.get("l") || "";
  const line = matched && rawLine && lineExists(matched, rawLine) ? rawLine : "";
  return {
    building: matched ?? "",
    buildingUnmatched: buildingParamRaw.length > 0 && !matched,
    buildingParamRaw,
    line,
  };
}

export type DeepLinkLanding =
  | { mode: "locked"; building: string }
  | { mode: "landing" };

/**
 * A `?b=` or `?building=` value that matches a catalog building skips the
 * landing card and locks that building on the line picker. An unknown value,
 * or no building param, keeps the normal landing flow.
 */
export function resolveDeepLinkLanding(
  search: string,
  names: readonly string[]
): DeepLinkLanding {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (!params.has("b") && !params.has("building")) return { mode: "landing" };
  const matched = matchCatalogBuilding(names, params.get("b") || params.get("building"));
  if (!matched) return { mode: "landing" };
  return { mode: "locked", building: matched };
}
