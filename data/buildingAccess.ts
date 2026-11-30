// Management and front desk addresses for the post-booking access step.
// Source rows are the filtered contact list (management or front desk,
// high or medium confidence, suppressed and bounced addresses removed).
// A row is used only when its building name is a catalog key, or an entry
// in BUILDING_ACCESS_EQUIVALENT. Nothing else is guessed.

import { pricing } from "./buildings";

export type BuildingAccessSourceRow = {
  building: string;
  email: string;
};

export const BUILDING_ACCESS_SOURCE: readonly BuildingAccessSourceRow[] = [
  { building: "1800 Biscayne Plaza", email: "kwicsupport@kwpmc.com" },
  { building: "2020 North Bayshore", email: "asstmgr@pbassociation.com" },
  { building: "360 Condo Marina Residences West", email: "japolinario@360condo.net" },
  { building: "50 Biscayne", email: "propertymanager@50biscayne.net" },
  { building: "500 Brickell East", email: "manager@500brickellmaster.com" },
  { building: "500 Brickell West", email: "manager@500brickellmaster.com" },
  { building: "501 First", email: "management@501firstresidences.com" },
  { building: "57 Ocean", email: "57oceangm@kwpmc.com" },
  { building: "900 Biscayne Bay", email: "jrmanager@900biscaynebay.net" },
  { building: "Acqualina Resort and Spa", email: "tania.alexander@acqualina.com" },
  { building: "Aston Martin Residences", email: "accounting@300miamicondo.com" },
  { building: "Aventura Mall", email: "concierge@aventuramall.com" },
  { building: "Axis - North Tower", email: "assistmanager@axisonbrickell.net" },
  { building: "Axis - South Tower", email: "assistmanager@axisonbrickell.net" },
  { building: "Bay House", email: "propertymanager@bayhousemiamicondo.com" },
  { building: "Bay Park Towers", email: "manager@bayparktowerscondo.com" },
  { building: "Blue", email: "gm@thebluecondominium.com" },
  { building: "Blue on the Bay", email: "gm@thebluecondominium.com" },
  { building: "Brickell Flatiron", email: "gm@brickellflatiron.com" },
  { building: "Brickell Harbor", email: "lcantillo@kwpmc.com" },
  { building: "Brickell Heights East", email: "gm@mybrickellheights.com" },
  { building: "Brickell Heights West", email: "gm@mybrickellheights.com" },
  { building: "Brickell Key II", email: "manager@brickellkeyii.com" },
  { building: "Brickell Place Phase II", email: "admin@bplace2.com" },
  { building: "Brickell on The River North", email: "mgonzalez@miamimanagement.com" },
  { building: "Brickell on The River South", email: "manager@borsouth.com" },
  { building: "CityPlace Doral", email: "max.valdes@crcrealty.com" },
  { building: "Continuum North Tower", email: "gm@continuumnorthtower.com" },
  { building: "Continuum South Tower", email: "gm@continuumnorthtower.com" },
  { building: "Costa Bella", email: "manager@costabellamgmt.com" },
  { building: "Courts at South Beach", email: "info@managedbyaffinity.com" },
  { building: "Dolphin Mall", email: "simon-5607@simon.com" },
  { building: "Doral Commons", email: "ligarcia@lpc.com" },
  { building: "Echo Brickell", email: "generalmanager@echobrickell.com" },
  { building: "Eighty Seven Park", email: "gm@eightyseven-park.com" },
  { building: "Epic Residences", email: "manager@epiccondo.net" },
  { building: "Fisher Island Seaside Village II", email: "vendor-reg@fisherislandfica.com" },
  { building: "Gables Club Tower I", email: "generalmanager@thegablesclub.org" },
  { building: "Gables Club Tower II", email: "generalmanager@thegablesclub.org" },
  { building: "Gran Paraiso", email: "manager@granparaiso.com" },
  { building: "Icon Brickell II", email: "gmt2@iconbrickell.com" },
  { building: "Island Terrace", email: "manager@5islandave.com" },
  { building: "La Perla", email: "assistantmanager@laperlasunnyisles.com" },
  { building: "Mary Brickell Village", email: "pbrigham@kimcorealty.com" },
  { building: "Miami International Mall", email: "simon-9780@simon.com" },
  { building: "Murano Grande", email: "gm@muranogrande.info" },
  { building: "Neo Vertika", email: "neovertika@miamimanagement.com" },
  { building: "Oceana Bal Harbour North Tower", email: "assistantmanager@oceanabh.com" },
  { building: "Oceana Bal Harbour South Tower", email: "assistantmanager@oceanabh.com" },
  { building: "One Miami East", email: "gm@onemiami.us" },
  { building: "One Miami West", email: "gm@onemiami.us" },
  { building: "One Ocean South Beach", email: "gm@oneoceancondo.com" },
  { building: "One Paraiso", email: "asstmgr@oneparaiso.com" },
  { building: "Opera Tower", email: "manager@operatowercondo.com" },
  { building: "PD Tower Miami", email: "frontdesk@pdtowermiami.com" },
  { building: "Palazzo del Sol", email: "generalmanager@pds-pdl.com" },
  { building: "Paraiso Bayviews", email: "manager@paraisobayviews.net" },
  { building: "Paramount Bay", email: "asstmgr@pbassociation.com" },
  { building: "Parc Lofts", email: "manager@parcloftscondominium.com" },
  { building: "Parque Towers East", email: "generalmanager@parquetowerscondo.net" },
  { building: "Parque Towers West", email: "generalmanager@parquetowerscondo.net" },
  { building: "Peninsula II", email: "gm@peninsula2condo.com" },
  { building: "Porto Vita North", email: "david@portovitanorthtower.com" },
  { building: "Prive North Tower", email: "gm@priveatislandestates.com" },
  { building: "Roney Palace", email: "gm@roneypalacecondo.com" },
  { building: "SLS Lux", email: "gm@slsluxassociations.com" },
  { building: "Skyline on Brickell", email: "manager@skylinebrickellcondo.com" },
  { building: "The Club at Brickell Bay", email: "gm@cabbcondo.com" },
  { building: "The Crosby", email: "reception@thecrosbymiamiworldcenter.com" },
  { building: "The Elser", email: "concierge@theelserhotel.com" },
  { building: "The Falls", email: "simon-5248@simon.com" },
  { building: "The Grand", email: "management@grandcondominium.com" },
  { building: "The Ivy", email: "generalmanager@theivycondo.com" },
  { building: "Trump Royale", email: "gm@trumproyalecondo.com" },
  { building: "Two Tequesta Point", email: "asstmgr@twotequesta.com" },
  { building: "Villa Regina", email: "asstmanager@villareginacondo.com" },
];

/**
 * Longer catalog titles for the same building. Exact keys are not listed.
 * "Epic Residences Miami" is the only Epic Residences key.
 * "The Elser Hotel & Residences" is the only Elser key.
 */
export const BUILDING_ACCESS_EQUIVALENT: Readonly<Record<string, string>> = {
  "Epic Residences": "Epic Residences Miami",
  "The Elser": "The Elser Hotel & Residences",
};

export type BuildingAccessMatchKind = "exact" | "equivalent";

export type BuildingAccessMatch = {
  source: string;
  catalog: string;
  email: string;
  kind: BuildingAccessMatchKind;
};

export type BuildingAccessResolution = {
  byCatalogName: Record<string, string>;
  matched: BuildingAccessMatch[];
  unmatchedRows: BuildingAccessSourceRow[];
  conflicts: BuildingAccessSourceRow[];
};

export function resolveBuildingAccessEmails(
  catalogNames: readonly string[]
): BuildingAccessResolution {
  const catalog = new Map<string, string>();
  for (const name of catalogNames) {
    catalog.set(name.toLowerCase(), name);
  }
  const byCatalogName: Record<string, string> = {};
  const matched: BuildingAccessMatch[] = [];
  const unmatchedRows: BuildingAccessSourceRow[] = [];
  const conflicts: BuildingAccessSourceRow[] = [];

  for (const row of BUILDING_ACCESS_SOURCE) {
    const exact = catalog.get(row.building.toLowerCase());
    const equivalentName = BUILDING_ACCESS_EQUIVALENT[row.building];
    const equivalent = equivalentName ? catalog.get(equivalentName.toLowerCase()) : undefined;
    const catalogName = exact ?? equivalent;
    if (!catalogName) {
      unmatchedRows.push(row);
      continue;
    }
    const current = byCatalogName[catalogName];
    if (current && current !== row.email) {
      conflicts.push(row);
      continue;
    }
    byCatalogName[catalogName] = row.email;
    matched.push({
      source: row.building,
      catalog: catalogName,
      email: row.email,
      kind: exact ? "exact" : "equivalent",
    });
  }

  return { byCatalogName, matched, unmatchedRows, conflicts };
}

const resolvedAccess = resolveBuildingAccessEmails(Object.keys(pricing));

export const buildingAccessEmailByName: Readonly<Record<string, string>> = resolvedAccess.byCatalogName;

export function buildingAccessEmail(building: string): string | null {
  const email = buildingAccessEmailByName[building];
  return email ?? null;
}

export function catalogBuildingsWithoutAccessEmail(catalogNames: readonly string[]): string[] {
  const resolved = resolveBuildingAccessEmails(catalogNames);
  return catalogNames.filter((name) => !resolved.byCatalogName[name]).sort((a, b) => a.localeCompare(b));
}
