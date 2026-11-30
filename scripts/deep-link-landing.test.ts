/**
 * ?b= or ?building= that matches a catalog building locks the line picker.
 * A slug (spaces, plus signs, underscores, and hyphens) matches the same name.
 * An unknown building param and a bare visit stay on the landing flow.
 * Intro pricing still turns on only when the link asks for it.
 */
import { matchCatalogBuilding, resolveDeepLinkLanding } from "../lib/catalogBuilding.ts";
import { firstServicePrice, INTRO_RATE, isIntroRequest } from "../lib/introPricing.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const names = ["Gran Paraiso", "1000 Museum", "One Paraiso"];

const organic = resolveDeepLinkLanding("", names);
check(organic.mode === "landing", "no param stays on the landing flow");

const introOnly = resolveDeepLinkLanding("?intro=1", names);
check(introOnly.mode === "landing", "intro without a building stays on the landing flow");

const locked = resolveDeepLinkLanding("?b=Gran%20Paraiso&intro=1", names);
check(locked.mode === "locked" && locked.building === "Gran Paraiso", "Gran Paraiso intro link locks");

const lockedRegular = resolveDeepLinkLanding("?b=Gran%20Paraiso", names);
check(
  lockedRegular.mode === "locked" && lockedRegular.building === "Gran Paraiso",
  "Gran Paraiso without intro still locks the building"
);

const lower = resolveDeepLinkLanding("?b=gran+paraiso", names);
check(lower.mode === "locked" && lower.building === "Gran Paraiso", "building match stays case insensitive");

const unknown = resolveDeepLinkLanding("?b=Not%20A%20Real%20Building", names);
check(unknown.mode === "landing", "unknown ?b= falls back to the landing flow");

const emptyB = resolveDeepLinkLanding("?b=", names);
check(emptyB.mode === "landing", "empty ?b= falls back to the landing flow");

const alias = resolveDeepLinkLanding("?building=Gran%20Paraiso", names);
check(
  alias.mode === "locked" && alias.building === "Gran Paraiso",
  "?building= locks the line picker when the catalog name matches"
);

const slug = resolveDeepLinkLanding("?building=gran-paraiso", names);
check(slug.mode === "locked" && slug.building === "Gran Paraiso", "a hyphen slug locks the building");

const underscored = resolveDeepLinkLanding("?b=gran_paraiso", names);
check(
  underscored.mode === "locked" && underscored.building === "Gran Paraiso",
  "underscores match spaces"
);

const unknownBuilding = resolveDeepLinkLanding("?building=Not%20A%20Real%20Building", names);
check(unknownBuilding.mode === "landing", "unknown ?building= stays on the landing flow");

const missoni = resolveDeepLinkLanding("?building=missoni-baia&line=03", ["Missoni Baia", "Gran Paraiso"]);
check(
  missoni.mode === "locked" && missoni.building === "Missoni Baia",
  "missoni-baia locks Missoni Baia"
);

check(
  matchCatalogBuilding(["Missoni Baia"], "missoni baia") === "Missoni Baia",
  "spaced lowercase matches Missoni Baia"
);
check(
  matchCatalogBuilding(["Missoni Baia"], "missoni+baia") === "Missoni Baia",
  "plus signs match spaces"
);
check(
  matchCatalogBuilding(["Missoni Baia"], "Missoni Baia") === "Missoni Baia",
  "the exact catalog name still matches"
);
check(
  matchCatalogBuilding(["Foo Bar", "Foo-Bar"], "foo_bar") === null,
  "two catalog names that normalize together stay unmatched"
);
check(
  matchCatalogBuilding(
    ["Aria Reserve North", "Aria Reserve South", "Aria Reserve South Tower"],
    "Aria Reserve"
  ) === null,
  "Aria Reserve does not select a tower"
);
check(
  matchCatalogBuilding(["Aria Reserve South Tower"], "Aria Reserve South T") === null,
  "a prefix is not a slug match"
);

const weird = resolveDeepLinkLanding("?b=%00", names);
check(weird.mode === "landing", "a non-catalog ?b= does not throw");

const introParams = new URLSearchParams("b=Gran Paraiso&intro=1");
check(isIntroRequest(introParams, "/"), "intro=1 still requests the 20% rate");
const regularParams = new URLSearchParams("b=Gran Paraiso");
check(!isIntroRequest(regularParams, "/"), "a building param alone does not request the 20% rate");

check(INTRO_RATE === 0.8, "intro rate stays 20% off");
check(firstServicePrice(450) === 360, "20% of 450 stays 360");
check(firstServicePrice(210) === 168, "20% of 210 stays 168");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("deep link landing guard passed");
