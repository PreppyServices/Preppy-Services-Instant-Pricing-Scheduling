/**
 * Building access step. Catalog emails come only from the filtered contact
 * list. The scheduler query string stays unchanged.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pricing } from "../data/buildings.ts";
import {
  BUILDING_ACCESS_SOURCE,
  catalogBuildingsWithoutAccessEmail,
  resolveBuildingAccessEmails,
} from "../data/buildingAccess.ts";
import { buildResidentialBookQuery } from "../lib/batchUtm.ts";
import {
  BOOKING_CHANGES_LINE,
  bookingChangesLine,
  BUILDING_ACCESS_ARRIVAL,
  BUILDING_ACCESS_CLEARANCE,
  BUILDING_ACCESS_COPY,
  PREPPY_ACCESS_PHONE,
  bookedServiceSummary,
  bookingReceiptTemplate,
  buildingAccessConfirmationHtml,
  buildingAccessConfirmationText,
  buildingAccessCustomerLines,
  buildingAccessMailto,
  buildingAccessMessage,
  buildingAccessSubject,
  customerLineHasDash,
  splitVisitLabel,
} from "../lib/buildingAccess.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const catalog = Object.keys(pricing);
const resolved = resolveBuildingAccessEmails(catalog);

check(BUILDING_ACCESS_SOURCE.length === 76, `expected 76 source rows, found ${BUILDING_ACCESS_SOURCE.length}`);
check(resolved.conflicts.length === 0, `email conflicts: ${resolved.conflicts.map((row) => row.building).join(", ")}`);

const unmatchedNames = [
  "1800 Biscayne Plaza",
  "501 First",
  "Aventura Mall",
  "Bay Park Towers",
  "Brickell Key II",
  "Brickell Place Phase II",
  "CityPlace Doral",
  "Courts at South Beach",
  "Dolphin Mall",
  "Doral Commons",
  "Island Terrace",
  "Mary Brickell Village",
  "Miami International Mall",
  "PD Tower Miami",
  "Parc Lofts",
  "The Crosby",
  "The Falls",
  "The Grand",
];
check(
  resolved.unmatchedRows.map((row) => row.building).join("|") === unmatchedNames.join("|"),
  `unmatched rows: ${resolved.unmatchedRows.map((row) => row.building).join(", ")}`
);
check(resolved.matched.length === 58, `expected 58 matched rows, found ${resolved.matched.length}`);

for (const match of resolved.matched) {
  check(catalog.includes(match.catalog), `${match.catalog} is not a catalog building`);
  check(pricing[match.catalog] !== undefined, `${match.catalog} has no pricing entry`);
}

check(resolved.byCatalogName["Gran Paraiso"] === "manager@granparaiso.com", "Gran Paraiso email");
check(resolved.byCatalogName["Missoni Baia"] === undefined, "Missoni Baia has no management email");
check(resolved.byCatalogName["1800 Club"] === undefined, "1800 Club is not 1800 Biscayne Plaza");
check(
  resolved.byCatalogName["Nine at Mary Brickell Village"] === undefined,
  "Nine at Mary Brickell Village is not Mary Brickell Village"
);
check(resolved.byCatalogName["Icon Brickell II"] === "gmt2@iconbrickell.com", "Icon Brickell II email");
check(resolved.byCatalogName["ICON Brickell Tower 2"] === undefined, "ICON Brickell Tower 2 is a separate key");
check(resolved.byCatalogName["Axis - North Tower"] === "assistmanager@axisonbrickell.net", "Axis North email");
check(resolved.byCatalogName["Axis on Brickell North"] === undefined, "Axis on Brickell North is a separate key");
check(resolved.byCatalogName["Epic Residences Miami"] === "manager@epiccondo.net", "Epic equivalent");
check(
  resolved.byCatalogName["The Elser Hotel & Residences"] === "concierge@theelserhotel.com",
  "Elser equivalent"
);
check(
  resolved.matched.filter((match) => match.kind === "equivalent").map((match) => match.catalog).join("|") ===
    "Epic Residences Miami|The Elser Hotel & Residences",
  "only two equivalent names are used"
);

const withoutEmail = catalogBuildingsWithoutAccessEmail(catalog);
check(withoutEmail.includes("Missoni Baia"), "Missoni Baia is in the no email list");
check(!withoutEmail.includes("Gran Paraiso"), "Gran Paraiso is not in the no email list");
check(withoutEmail.length === catalog.length - 58, "every other catalog building has no access email");

const visit = {
  building: "Gran Paraiso",
  unit: "3204",
  date: "Wed Dec 2",
  time: "8:00 AM",
  residentName: "Alex",
};
const message = buildingAccessMessage(visit);
check(message.includes("Gran Paraiso"), "message has the building");
check(message.includes("unit 3204"), "message has the unit");
check(message.includes("Wed Dec 2"), "message has the date");
check(message.includes("8:00 AM"), "message has the time");
check(message.includes("Joe Lanigan"), "message names Joe Lanigan");
check(message.includes(PREPPY_ACCESS_PHONE), "message uses the Preppy phone");
check(message.includes("Thank you, Alex"), "message includes the resident name");
check(!message.includes("305-250-2017"), "message does not use the other phone");
check(!/insured|licensed|bonded|jobber|ladder|pole|lift|rope/i.test(message), "message avoids banned words");

const unnamed = buildingAccessMessage({ ...visit, residentName: "  " });
check(unnamed.endsWith("Thank you."), "a blank resident name is left off");
check(!unnamed.endsWith("Thank you, "), "a blank name does not leave a dangling comma");

check(splitVisitLabel("Wed Dec 2, 8:00 AM").date === "Wed Dec 2", "slot date");
check(splitVisitLabel("Wed Dec 2, 8:00 AM").time === "8:00 AM", "slot time");

const mailto = buildingAccessMailto("manager@granparaiso.com", visit);
check(mailto !== null, "mailto exists when an email is known");
const link = mailto ?? "";
check(link.startsWith("mailto:manager@granparaiso.com?"), "mailto uses the building email");
const query = new URLSearchParams(link.slice(link.indexOf("?") + 1));
check(
  query.get("subject") === "Vendor access: Preppy Services, Unit 3204, Wed Dec 2",
  "subject decodes to the vendor access line"
);
check(query.get("body") === message, "body decodes to the full message");
check(link.includes(encodeURIComponent("Gran Paraiso")), "building is encoded");
check(link.includes(encodeURIComponent("8:00 AM")), "time is encoded");
check(link.includes("%20"), "spaces are percent encoded");
check(!link.includes("+"), "mailto does not use plus for spaces");
check(buildingAccessMailto(null, visit) === null, "mailto is absent without an email");
check(buildingAccessMailto("", visit) === null, "mailto is absent for a blank email");
check(buildingAccessMailto("not an email", visit) === null, "mailto rejects a value that is not an email");
check(
  buildingAccessSubject(visit) === "Vendor access: Preppy Services, Unit 3204, Wed Dec 2",
  "subject line"
);

for (const line of buildingAccessCustomerLines()) {
  check(!customerLineHasDash(line), `customer string has a dash: ${JSON.stringify(line)}`);
  check(!line.includes("305-250-2017"), `customer string uses the wrong phone: ${JSON.stringify(line)}`);
  check(!/insured|licensed|bonded|jobber/i.test(line), `customer string has a banned word: ${JSON.stringify(line)}`);
}

const textBlock = buildingAccessConfirmationText();
const htmlBlock = buildingAccessConfirmationHtml();
check(textBlock.includes(BUILDING_ACCESS_COPY.en.title), "confirmation text has the title");
check(textBlock.includes(BUILDING_ACCESS_COPY.en.body), "confirmation text has the body");
check(textBlock.includes(BUILDING_ACCESS_ARRIVAL), "confirmation text has the arrival line");
check(textBlock.includes(BUILDING_ACCESS_CLEARANCE), "confirmation text has the clearance line");
check(htmlBlock.includes(BUILDING_ACCESS_ARRIVAL), "confirmation html has the arrival line");
check(htmlBlock.includes(BUILDING_ACCESS_CLEARANCE), "confirmation html has the clearance line");
check(!customerLineHasDash(BUILDING_ACCESS_ARRIVAL), "arrival line has a dash");
check(!customerLineHasDash(BUILDING_ACCESS_CLEARANCE), "clearance line has a dash");

const receipt = bookingReceiptTemplate();
check(receipt.includes("Date: {date}"), "receipt names the date");
check(receipt.includes("Time: {time}"), "receipt names the time");
check(receipt.includes("Unit: {unit}"), "receipt names the unit");
check(receipt.includes("Services: {services}"), "receipt names the services");
check(receipt.includes("Price: {price}"), "receipt names the price");
check(receipt.includes(BOOKING_CHANGES_LINE), "receipt has the changes line");
check(textBlock.includes(receipt), "confirmation text includes the booking receipt");
check(htmlBlock.includes("Date: {date}"), "confirmation html includes the date");
check(htmlBlock.includes("Services: {services}"), "confirmation html includes the services");
check(htmlBlock.includes("Price: {price}"), "confirmation html includes the price");
check(htmlBlock.includes(BOOKING_CHANGES_LINE), "confirmation html includes the changes line");
check(!customerLineHasDash(BOOKING_CHANGES_LINE), "changes line has a dash");
check(
  bookingChangesLine("es") === `Para cambios, llame al ${PREPPY_ACCESS_PHONE}.`,
  "spanish changes line"
);
check(bookingChangesLine("en") === BOOKING_CHANGES_LINE, "english changes line stays the receipt line");
const esMessage = buildingAccessMessage(visit, "es");
check(esMessage.includes("Joe Lanigan"), "spanish message names Joe Lanigan");
check(esMessage.includes("unidad 3204"), "spanish message names the unit");
check(esMessage.includes("Gracias, Alex"), "spanish message thanks the resident");
check(esMessage.includes(PREPPY_ACCESS_PHONE), "spanish message uses the Preppy phone");
check(esMessage.includes("mié 2 de dic"), "spanish message translates the visit date");
check(!esMessage.includes("Thank you"), "spanish message is not the english note");
check(
  !/insured|licensed|bonded|jobber|ladder|pole|lift|rope/i.test(esMessage),
  "spanish message avoids banned words"
);
check(!customerLineHasDash(esMessage), "spanish message has a dash");
check(BUILDING_ACCESS_COPY.es.arrival === "Las llegadas son a las 9 AM o más tarde.", "spanish arrival line");
check(BUILDING_ACCESS_COPY.es.clearance.includes("elevador de servicio"), "spanish clearance line");
check(BUILDING_ACCESS_COPY.en.arrival === BUILDING_ACCESS_ARRIVAL, "english arrival line stays shared");
check(
  bookedServiceSummary({
    serviceType: "glass",
    intro: false,
    interior: false,
    labels: {
      exterior: "Exterior detailing",
      firstService: "First service",
      interior: "Interior glass (sliders and windows)",
      custom: "Custom Job",
    },
  }) === "Exterior detailing",
  "a regular booking names exterior detailing"
);
check(
  bookedServiceSummary({
    serviceType: "glass",
    intro: true,
    interior: true,
    labels: {
      exterior: "Exterior detailing",
      firstService: "First service",
      interior: "Interior glass (sliders and windows)",
      custom: "Custom Job",
    },
  }) === "Exterior detailing, First service. Interior glass (sliders and windows)",
  "intro plus interior keeps both services"
);
check(textBlock.includes("Joe Lanigan"), "confirmation text names the technician");
check(textBlock.includes("{building}"), "confirmation text keeps the building placeholder");
check(htmlBlock.includes("<h2>Building access, please do this now</h2>"), "confirmation html title");
check(htmlBlock.includes("Email my building"), "confirmation html has the link label");
check(htmlBlock.includes("mailto:{management email}?"), "confirmation html keeps a mailto");
check(
  htmlBlock.includes(encodeURIComponent("Vendor access: Preppy Services, Unit {unit}, {date}")),
  "confirmation html encodes the subject"
);
check(!customerLineHasDash(textBlock), "confirmation text has a dash");
check(!customerLineHasDash(htmlBlock.replace(/mailto:\{management email\}\?subject=[^"]+/, "")), "confirmation html visible copy has a dash");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const widget = readFileSync(join(root, "components/PreppyLuxuryWidget.tsx"), "utf8");
check(widget.includes("buildingNotifyAck"), "widget tracks the building notify checkbox");
check(widget.includes("&&\n    buildingNotifyAck"), "booking stays blocked until the checkbox is checked");
check(!widget.includes("params.set(\"buildingNotifyAck\""), "scheduler query does not gain a new field");

const priced = buildResidentialBookQuery({
  start: "2026-11-12T15:00:00.000Z",
  building: "Gran Paraiso",
  name: "Alex",
  email: "alex@example.com",
  phone: "3055550199",
  unitLine: "04",
  unit: "3204",
  total: 280,
  glassIntro: true,
  note: "gate",
  serviceType: "glass",
  leadId: "A1042",
  utm: {},
});
check(!priced.has("buildingNotifyAck"), "scheduler payload omits buildingNotifyAck");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("building access ok");
