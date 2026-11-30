/**
 * The balcony intro offer uses one sentence per language.
 * The 20% rate and who receives it are unchanged.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FLYER_ASSETS } from "../lib/introPricing.ts";
import { OFFER_COPY } from "../lib/offerCopy.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

check(
  OFFER_COPY.en === "20% off for new balcony clients only, through December 31.",
  "English offer sentence changed"
);
check(OFFER_COPY.es.includes("clientes nuevos") && OFFER_COPY.es.includes("balcón"), "Spanish offer misses new balcony clients");
check(OFFER_COPY.es.includes("31 de diciembre"), "Spanish offer misses December 31");
check(OFFER_COPY.fr.includes("nouveaux clients") && OFFER_COPY.fr.includes("balcon"), "French offer misses new balcony clients");
check(OFFER_COPY.fr.includes("31 décembre"), "French offer misses December 31");

for (const line of Object.values(OFFER_COPY)) {
  check(!/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212-]/.test(line), `offer sentence has a dash: ${line}`);
  check(!/insured|licensed|bonded/i.test(line), `offer sentence has a banned claim: ${line}`);
  check(line.includes("20"), `offer sentence dropped the rate: ${line}`);
}

const widget = readFileSync(join(root, "components/PreppyLuxuryWidget.tsx"), "utf8");
for (const key of ["price.firstServiceNote", "intro.toggle.sub", "discount.deal"]) {
  check(widget.includes(`"${key}": OFFER_COPY.en`), `${key} English is not the offer sentence`);
  check(widget.includes(`"${key}": OFFER_COPY.es`), `${key} Spanish is not the offer sentence`);
  check(widget.includes(`"${key}": OFFER_COPY.fr`), `${key} French is not the offer sentence`);
}
check(!widget.includes("20% Deal Applied"), "English banner still says 20% Deal Applied");
check(!widget.includes("20% off balcony glass"), "English toggle still says 20% off balcony glass");
check(!widget.includes("New-customer pricing"), "English price note still says New-customer pricing");

for (const asset of Object.values(FLYER_ASSETS)) {
  check(asset.alt.includes(OFFER_COPY.en), `flyer alt missing the offer sentence: ${asset.alt}`);
  check(!asset.alt.includes("20% off the first visit"), "flyer alt still says 20% off the first visit");
  check(!asset.alt.includes("20% deal applied"), "flyer alt still says 20% deal applied");
}

const november = readFileSync(join(root, "app/november/page.tsx"), "utf8");
check(november.includes("OFFER_COPY.en"), "November page missing the English offer");
check(november.includes("OFFER_COPY.es"), "November page missing the Spanish offer");
check(november.includes("OFFER_COPY.fr"), "November page missing the French offer");
check(!november.includes("20% November discount"), "November description still says November discount");
check(!november.includes("— 20%"), "November description still joins the offer with an em dash");

const storefront = readFileSync(join(root, "lib/storefrontCopy.ts"), "utf8");
check(!storefront.includes("20%"), "storefront copy mentions 20%");
check(!storefront.includes("20 %"), "storefront copy mentions 20 %");

const llms = readFileSync(join(root, "lib/llmsTxt.ts"), "utf8");
check(!llms.includes("20%"), "llms.txt mentions 20%");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("offer copy ok");
