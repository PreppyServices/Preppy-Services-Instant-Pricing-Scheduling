/**
 * Organic visits start with no building. Deep links still resolve.
 * An unmatched building param stays empty and keeps the unmatched flag.
 */
import {
  activePlaceholderBuildings,
  BUILDING_SEARCH_ALIASES,
  placeholderBuildings,
  pricing,
} from "../data/buildings.ts";
import { buildingMatchesSearch, resolveDeepLinkLanding, resolveLandingBuilding } from "../lib/catalogBuilding.ts";
import { resolveVerifiedBuilding } from "../lib/ogBuilding.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const names = ["Gran Paraiso", "1000 Museum", "One Paraiso"];
const lineExists = (building: string, line: string) => building === "Gran Paraiso" && line === "01";

const organic = resolveLandingBuilding(names, "", lineExists);
check(organic.building === "", "organic visit starts with an empty building");
check(organic.buildingUnmatched === false, "organic visit is not unmatched");
check(organic.line === "", "organic visit has no line");

const flyer = resolveLandingBuilding(names, "?flyer=1", lineExists);
check(flyer.building === "", "flyer landing without a building param stays empty");
check(flyer.buildingUnmatched === false, "flyer landing is not an unmatched building");

const deep = resolveLandingBuilding(names, "?b=Gran%20Paraiso&line=01", lineExists);
check(deep.building === "Gran Paraiso", "deep link resolves Gran Paraiso");
check(deep.line === "01", "deep link line 01 still resolves");
check(deep.buildingUnmatched === false, "a matched deep link is not unmatched");

const byBuilding = resolveLandingBuilding(names, "?building=Gran%20Paraiso&line=01", lineExists);
check(byBuilding.building === "Gran Paraiso", "building param still resolves");
check(byBuilding.line === "01", "building param keeps line 01");

const slugLine = resolveLandingBuilding(
  ["Missoni Baia", "Gran Paraiso"],
  "?building=missoni-baia&line=03",
  (building, line) => building === "Missoni Baia" && line === "03"
);
check(slugLine.building === "Missoni Baia", "missoni-baia resolves the catalog name");
check(slugLine.line === "03", "missoni-baia keeps line 03");
check(slugLine.buildingUnmatched === false, "a slug match is not unmatched");

const missoniB = resolveLandingBuilding(
  ["Missoni Baia"],
  "?b=Missoni%20Baia&line=03",
  (building, line) => building === "Missoni Baia" && line === "03"
);
check(
  missoniB.building === "Missoni Baia" && missoniB.line === "03",
  "?b=Missoni Baia line 03 still resolves"
);

const badLine = resolveLandingBuilding(
  ["Missoni Baia"],
  "?building=missoni-baia&line=99",
  () => false
);
check(badLine.building === "Missoni Baia" && badLine.line === "", "an unknown line does not invent a line");

const unmatched = resolveLandingBuilding(names, "?b=Not%20A%20Tower", lineExists);
check(unmatched.building === "", "unmatched param stays empty");
check(unmatched.buildingUnmatched === true, "unmatched param sets the unmatched flag");
check(unmatched.buildingParamRaw === "Not A Tower", "unmatched param keeps the raw name");

const emptyB = resolveLandingBuilding(names, "?b=", lineExists);
check(emptyB.building === "", "empty ?b= stays empty");
check(emptyB.buildingUnmatched === false, "empty ?b= is not an unmatched name");
check(emptyB.building !== "1000 Museum", "empty ?b= is not 1000 Museum");

const marketing = resolveLandingBuilding(
  names,
  "?building=gran-paraiso&line=01&source=web&campaign=building-page",
  lineExists
);
check(marketing.building === "Gran Paraiso", "marketing site ?building= slug still resolves");
check(marketing.line === "01", "marketing site link keeps the line");
check(marketing.building !== "1000 Museum", "marketing site link is not 1000 Museum");

const fairchild = "The Fairchild Coconut Grove";
const fairchildLines = {
  "01": 260,
  "02": 220,
  "03": 180,
  "04": 180,
  "05": 220,
  "06": 260,
  PH01: 360,
  PH02: 360,
};
const fairchildEntry = pricing[fairchild];
check(fairchildEntry !== undefined, "catalog shows The Fairchild Coconut Grove");
check(pricing["Fairfield Coconut Grove"] === undefined, "old spelling is not a catalog key");
check(
  JSON.stringify(fairchildEntry?.lines) === JSON.stringify(fairchildLines),
  "Fairchild line prices stayed put"
);
check(fairchildEntry?.penthouse === false, "Fairchild penthouse flag stayed false");
check(
  Object.keys(fairchildEntry ?? {}).sort().join(",") === "lines,penthouse",
  "Fairchild pricing gained no extra fields"
);
check(placeholderBuildings.includes(fairchild), "placeholder list uses the corrected name");
check(
  !placeholderBuildings.includes("Fairfield Coconut Grove"),
  "placeholder list does not keep the old spelling as its own building"
);
check(
  !activePlaceholderBuildings.includes(fairchild),
  "priced Fairchild stays off the active placeholder list"
);
check(
  !activePlaceholderBuildings.includes("Fairfield Coconut Grove"),
  "old spelling is not a new raw placeholder"
);
check(Object.keys(pricing).length === 424, "building count stayed 424");

const catalog = Object.keys(pricing);
const fairchildLine = (building: string, line: string) =>
  building === fairchild && line === "01";
for (const raw of [
  "The Fairchild Coconut Grove",
  "the-fairchild-coconut-grove",
  "Fairfield Coconut Grove",
  "fairfield-coconut-grove",
  "fairfield_coconut_grove",
  "fairfield",
  "FAIRFIELD",
]) {
  const landing = resolveLandingBuilding(catalog, `?building=${encodeURIComponent(raw)}&line=01`, fairchildLine);
  check(landing.building === fairchild, `${raw} resolves to the display name`);
  check(landing.line === "01", `${raw} keeps line 01`);
  check(landing.buildingUnmatched === false, `${raw} is not unmatched`);
  const locked = resolveDeepLinkLanding(`?b=${encodeURIComponent(raw)}`, catalog);
  check(locked.mode === "locked" && locked.building === fairchild, `${raw} locks the display name`);
}
const partial = resolveLandingBuilding(catalog, "?b=fairfield%20coconut", fairchildLine);
check(partial.building === "", "a partial old name does not guess a building");
check(partial.buildingUnmatched === true, "a partial old name stays unmatched");
check(
  resolveLandingBuilding(["Gran Paraiso"], "?b=fairfield-coconut-grove", () => false).building === "",
  "the alias does not match a list that lacks Fairchild"
);
check(buildingMatchesSearch(fairchild, "fairfield"), "search for fairfield finds Fairchild");
check(buildingMatchesSearch(fairchild, "fairfield-coconut-grove"), "hyphen slug search finds Fairchild");
check(buildingMatchesSearch(fairchild, "fairchild"), "search for fairchild finds Fairchild");
check(!buildingMatchesSearch("Gran Paraiso", "fairfield"), "fairfield does not match another building");
check(
  (BUILDING_SEARCH_ALIASES[fairchild] ?? []).includes("fairfield-coconut-grove"),
  "fairfield-coconut-grove stays registered as an alias"
);
check(resolveVerifiedBuilding("Fairfield Coconut Grove") === null, "unverified Fairchild OG card stays generic");
check(resolveVerifiedBuilding("fairfield-coconut-grove") === null, "old Fairchild slug OG card stays generic");
check(resolveVerifiedBuilding("The Fairchild Coconut Grove") === null, "new Fairchild name OG card stays generic");
check(resolveVerifiedBuilding("Gran Paraiso") === "Gran Paraiso", "verified OG names still resolve");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("initial building guard passed");
