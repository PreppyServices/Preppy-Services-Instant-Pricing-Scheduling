/**
 * Machine-readable business info on the quote site.
 * Homepage HTML carries LocalBusiness JSON-LD. /llms.txt returns 200.
 * No prices, ratings, or review counts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { businessGraph, businessJsonLdHtml } from "../lib/businessSchema.ts";
import { llmsTxtResponse } from "../lib/llmsTxt.ts";
import { storefrontService } from "../lib/storefrontSchema.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

// Hyphen, nonbreaking hyphen, figure dash, en dash, em dash, horizontal bar, minus.
const DASH = /[\u002D\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/;
const FORBIDDEN_MEASURE = /12 ft|22 ft|45 ft|200 meter/i;

/** Customer-facing prose. URLs, markdown link targets, and code spans are ignored. */
function customerProse(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/[^\s)]+/g, " ")
    .replace(/^[ \t]*-[ \t]+/gm, "");
}

function checkNoDash(text: string, label: string) {
  const prose = customerProse(text).replaceAll("+1-305-414-0305", " ").replaceAll("305-414-0305", " ");
  const at = prose.search(DASH);
  if (at === -1) return;
  const snippet = prose.slice(Math.max(0, at - 30), at + 31);
  failures.push(`${label} still has a hyphen or dash near: ${JSON.stringify(snippet)}`);
}

function collectSchemaProse(value: unknown, out: string[]) {
  if (typeof value === "string") {
    if (!/^https?:\/\/\S+$/.test(value.trim())) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectSchemaProse(item, out);
    return;
  }
  if (value && typeof value === "object") {
    for (const child of Object.values(value as Record<string, unknown>)) {
      collectSchemaProse(child, out);
    }
  }
}

function walk(value: unknown, visit: (record: Record<string, unknown>) => void) {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, visit);
    return;
  }
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  visit(record);
  for (const child of Object.values(record)) walk(child, visit);
}

const html = businessJsonLdHtml();
check(
  html.includes("application/ld+json") &&
    html.includes("LocalBusiness") &&
    html.includes("Preppy Services"),
  "homepage HTML includes application/ld+json with LocalBusiness and Preppy Services"
);
check(!html.includes("FAQPage"), "JSON-LD must not include FAQPage");
check(!html.includes("streetAddress"), "JSON-LD must not include a street address");
check(!html.includes("2915 Biscayne"), "JSON-LD must not include the street");
check(html.includes("PREPROCK HOLDINGS LLC"), "JSON-LD missing legal name");
check(html.includes("https://preppyservices.com/#business"), "JSON-LD missing @id");
check(html.includes("HomeAndConstructionBusiness"), "JSON-LD missing HomeAndConstructionBusiness");
check(html.includes("Joseph Lanigan"), "JSON-LD missing founder");
check(html.includes("ReserveAction"), "JSON-LD missing ReserveAction");
check(html.includes("Get a price"), "JSON-LD missing the reserve action name");
check(!html.includes("makesOffer"), "JSON-LD must not include makesOffer");
check(!html.includes("$"), "JSON-LD must not include prices");
check(!html.includes("20%"), "JSON-LD must not include a discount");
check(!html.includes("Gran Paraiso"), "JSON-LD must not include building catalog names");
check(!FORBIDDEN_MEASURE.test(html), "homepage JSON-LD has no footage or 200 meter wording");

const types: string[] = [];
const forbiddenKeys = [
  "price",
  "priceCurrency",
  "priceSpecification",
  "lowPrice",
  "highPrice",
  "aggregateRating",
  "review",
  "reviewCount",
  "ratingValue",
  "starRating",
  "streetAddress",
];
walk(businessGraph, (record) => {
  const kind = record["@type"];
  if (typeof kind === "string") types.push(kind);
  if (Array.isArray(kind)) {
    for (const item of kind) {
      if (typeof item === "string") types.push(item);
    }
  }
  for (const key of forbiddenKeys) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      failures.push(`JSON-LD must not include ${key}`);
    }
  }
});
check(types.includes("LocalBusiness"), "parsed graph missing LocalBusiness");
check(types.includes("HomeAndConstructionBusiness"), "parsed graph missing HomeAndConstructionBusiness");
check(types.includes("ReserveAction"), "parsed graph missing ReserveAction");
check(!types.includes("FAQPage"), "JSON-LD must not include FAQPage");
check(!types.includes("Question"), "JSON-LD must not include FAQ questions");
check(!types.includes("Review"), "JSON-LD must not include Review");
check(!types.includes("AggregateRating"), "JSON-LD must not include AggregateRating");
check(!types.includes("Offer"), "JSON-LD must not include Offer");

check(
  !Object.prototype.hasOwnProperty.call(businessGraph, "@graph"),
  "JSON-LD is one business node, not a graph of extra types"
);
const business = businessGraph as {
  "@type"?: string[];
  "@id"?: string;
  name?: string;
  legalName?: string;
  url?: string;
  email?: string;
  description?: string;
  telephone?: string;
  sameAs?: string[];
  founder?: { "@type"?: string; name?: string };
  address?: Record<string, string>;
  potentialAction?: { "@type"?: string; target?: string; name?: string };
  areaServed?: { "@type"?: string; name: string }[];
  openingHoursSpecification?: { opens: string; closes: string; dayOfWeek: string[] }[];
};
check(
  business["@type"]?.join("|") === "LocalBusiness|HomeAndConstructionBusiness",
  "@type must be LocalBusiness and HomeAndConstructionBusiness"
);
check(business["@id"] === "https://preppyservices.com/#business", "@id");
check(business.name === "Preppy Services", "name");
check(business.legalName === "PREPROCK HOLDINGS LLC", "legalName");
check(business.url === "https://quote.preppyservices.com", "url");
check(business.email === "info@preppyservices.com", "email");
check(business.founder?.["@type"] === "Person" && business.founder?.name === "Joseph Lanigan", "founder");
check(
  business.description ===
    "Preppy Services is a Miami field services company owned by Joseph Lanigan. We clean balcony, interior and storefront glass, plus amenity and building glass, for residents, associations, property managers and commercial owners in Miami, Miami Beach, Brickell, Edgewater, Downtown Miami and Coral Gables. Get a price at https://quote.preppyservices.com.",
  "LocalBusiness description"
);
check(!business.description?.includes("$"), "description must not include dollar amounts");
check(!html.includes("add-on"), "JSON-LD must spell add on without a hyphen");
const schemaProse: string[] = [];
collectSchemaProse(businessGraph, schemaProse);
checkNoDash(schemaProse.join("\n"), "JSON-LD customer-facing text");
check(business.telephone === "+1-305-414-0305", "telephone must be +1-305-414-0305");
check(!html.includes("instant quote"), "JSON-LD must not say instant quote");
check(!business.address?.streetAddress, "address must not include streetAddress");
check(!business.address?.postalCode, "address must not include a postal code");
check(business.address?.addressLocality === "Miami", "address locality");
check(business.address?.addressRegion === "FL", "address region");
check(business.address?.addressCountry === "US", "address country");
const hours = business.openingHoursSpecification;
check(hours?.length === 1, "openingHoursSpecification must be one entry");
check(hours?.[0]?.opens === "08:00" && hours?.[0]?.closes === "18:00", "hours must be 08:00-18:00");
check(
  hours?.[0]?.dayOfWeek.join("|") === "Monday|Tuesday|Wednesday|Thursday|Friday|Saturday",
  "hours must be Monday through Saturday"
);
check(!hours?.[0]?.dayOfWeek.includes("Sunday"), "Sunday is closed");
check(business.potentialAction?.["@type"] === "ReserveAction", "potentialAction type");
check(
  business.potentialAction?.target === "https://quote.preppyservices.com",
  "potentialAction must link to the quote page"
);
check(business.potentialAction?.name === "Get a price", "potentialAction name");
check(
  business.areaServed?.map((area) => area.name).join("|") ===
    "Miami|Miami Beach|Brickell|Edgewater|Downtown Miami|Coral Gables",
  "areaServed must be Miami, Miami Beach, Brickell, Edgewater, Downtown Miami, and Coral Gables"
);
check(
  business.areaServed?.every((area) => area["@type"] === "City") === true,
  "areaServed entries must be City"
);
check(!/paint/i.test(html), "JSON-LD must not mention painting");
check(
  business.sameAs?.join("|") ===
    [
      "https://www.yelp.com/biz/preppy-services-miami",
      "https://www.houzz.com/pro/josephlanigan",
      "https://www.manta.com/c/m1hdqyd/preppy-services",
      "https://nextdoor.com/page/preppy-services-miami-fl/",
      "https://www.facebook.com/profile.php?id=61580467193527",
      "https://www.instagram.com/preppyservices/",
      "https://www.tiktok.com/@preppyservices",
      "https://www.hotfrog.com/company/AaIuZrgmc3yrfpvJg7Vj4A/preppy-services/miami/glass-windows",
      "https://www.alignable.com/miami-fl/preppy-services",
    ].join("|"),
  "sameAs must keep the live profile list"
);
check(!types.includes("Service"), "sitewide graph must not include a Service offer");
const storefrontPage = readFileSync(join(process.cwd(), "app/storefront/page.tsx"), "utf8");
check(storefrontPage.includes("storefrontServiceJsonLdJson"), "/storefront must emit the storefront Service");
check(storefrontService["@type"] === "Service", "storefront schema is a Service");
check(storefrontService.name === "Commercial Storefront Glass Cleaning", "storefront service name");
check(!/balcony glass/i.test(storefrontService.name), "storefront schema must not offer balcony glass");
check(!/instant quote/i.test(storefrontService.description), "storefront schema must not say instant quote");
const offerPrices = storefrontService.hasOfferCatalog.itemListElement.map((offer) => offer.price);
check(offerPrices.join("|") === "240|360|400|600", "storefront offers stay $240, $360, $400, and $600");

const layout = readFileSync(join(process.cwd(), "app/layout.tsx"), "utf8");
check(!layout.includes("storefrontService"), "the homepage layout must not emit the storefront Service");
check(layout.includes("businessJsonLdJson"), "root layout must emit the JSON-LD on every page");
check(
  layout.includes("application/ld+json"),
  "root layout must include the application/ld+json script"
);

const route = readFileSync(join(process.cwd(), "app/llms.txt/route.ts"), "utf8");
check(route.includes("export function GET"), "/llms.txt route must export GET");
check(route.includes("llmsTxtResponse"), "/llms.txt route must return the public text");

const llmsRes = llmsTxtResponse();
const llmsBody = await llmsRes.text();
check(llmsRes.status === 200, `/llms.txt status ${llmsRes.status}, expected 200`);
check(llmsBody.includes("# Preppy Services: unit pricing"), "/llms.txt H1 must use a colon");
check(llmsBody.includes("Preppy Services"), "/llms.txt must contain Preppy Services");
check(llmsBody.includes("https://quote.preppyservices.com"), "/llms.txt missing quote URL");
check(llmsBody.includes("Get a price at https://quote.preppyservices.com."), "/llms.txt missing the quote line");
check(llmsBody.includes("owned by Joseph Lanigan."), "/llms.txt missing the owner");
check(llmsBody.includes("Trusted, careful glass and home care."), "/llms.txt missing the care line");
check(!llmsBody.includes("covering the glass and frames"), "/llms.txt must not describe a cleaning method");
check(!llmsBody.includes("balcony floors"), "/llms.txt must not mention balcony floors");
check(llmsBody.includes("Details on request."), "/llms.txt missing details on request");
check(llmsBody.includes("info@preppyservices.com"), "/llms.txt missing email");
check(llmsBody.includes("305-414-0305"), "/llms.txt must show 305-414-0305");
check(!llmsBody.includes("305-250-2017"), "/llms.txt must not show another phone");
check(!llmsBody.includes("+13054140305"), "/llms.txt phone must be 305-414-0305 only");
check(
  llmsBody.includes("Tiny storefronts are $240 a month near an existing Preppy account, or $360 a month farther away."),
  "/llms.txt keeps the plain tiny storefront line"
);
const offers = storefrontService.hasOfferCatalog.itemListElement;
check(
  offers[0]?.description ===
    "Tiny storefront near an existing Preppy account, 4 visits a month, 3 exterior only and 1 inside and out.",
  "near tiny offer description stays plain"
);
check(
  offers[1]?.description ===
    "Tiny storefront farther from an existing Preppy account, 4 visits a month, 3 exterior only and 1 inside and out.",
  "far tiny offer description stays plain"
);
check(!FORBIDDEN_MEASURE.test(llmsBody), "/llms.txt has no footage or 200 meter wording");
check(!FORBIDDEN_MEASURE.test(JSON.stringify(storefrontService)), "storefront JSON-LD has no footage or 200 meter wording");
check(!/instant quote/i.test(llmsBody), "/llms.txt must not say instant quote");
check(!/water[\s-]*fed/i.test(llmsBody), "/llms.txt must not say water fed");
check(!/\bladders?\b/i.test(llmsBody), "/llms.txt must not say ladders");
check(!/\blifts?\b/i.test(llmsBody), "/llms.txt must not say lifts");
check(!/\brope\b/i.test(llmsBody), "/llms.txt must not say rope");
check(!/from the ground/i.test(llmsBody), "/llms.txt must not say from the ground");
check(!/from inside the unit/i.test(llmsBody), "/llms.txt must not describe cleaning from inside the unit");
check(!/on the balcony/i.test(llmsBody), "/llms.txt must not describe cleaning on the balcony");
check(!/building exterior/i.test(llmsBody), "/llms.txt must not mention the building exterior");
check(!/water[\s-]*fed/i.test(html), "JSON-LD must not say water fed");
check(!/\bladders?\b/i.test(html), "JSON-LD must not say ladders");
check(!/\blifts?\b/i.test(html), "JSON-LD must not say lifts");
check(!/\brope\b/i.test(html), "JSON-LD must not say rope");
check(!/from the ground/i.test(html), "JSON-LD must not say from the ground");
check(!/from inside the unit/i.test(html), "JSON-LD must not describe cleaning from inside the unit");
check(!/on the balcony/i.test(html), "JSON-LD must not describe cleaning on the balcony");
check(!/building exterior/i.test(html), "JSON-LD must not mention the building exterior");
check(
  llmsBody.includes("Monday through Saturday, 8:00 a.m. to 6:00 p.m. ET, closed Sunday"),
  "/llms.txt missing hours"
);
check(llmsBody.includes("https://www.tiktok.com/@preppyservices"), "/llms.txt missing TikTok");
check(
  llmsBody.includes(
    "https://www.hotfrog.com/company/AaIuZrgmc3yrfpvJg7Vj4A/preppy-services/miami/glass-windows"
  ),
  "/llms.txt missing Hotfrog"
);
check(llmsBody.includes("https://www.alignable.com/miami-fl/preppy-services"), "/llms.txt missing Alignable");
check(llmsBody.includes("https://www.instagram.com/preppyservices/"), "/llms.txt missing Instagram");
check(llmsBody.includes("https://www.yelp.com/biz/preppy-services-miami"), "/llms.txt missing Yelp");
check(
  llmsBody.includes("https://www.facebook.com/profile.php?id=61580467193527"),
  "/llms.txt missing Facebook"
);
check(llmsBody.includes("$240"), "/llms.txt missing the $240 storefront plan");
check(llmsBody.includes("$360"), "/llms.txt missing the $360 storefront plan");
check(llmsBody.includes("$400"), "/llms.txt missing the $400 storefront plan");
check(llmsBody.includes("$600"), "/llms.txt missing the $600 storefront plan");
check(
  llmsBody.includes(
    "$2M umbrella, general liability and workers' comp coverage. Bonded and licensed. Certificates of insurance available on request."
  ),
  "/llms.txt missing the approved coverage line"
);
check(!llmsBody.includes("$192"), "/llms.txt must not discount a storefront plan");
check(!llmsBody.includes("2915"), "/llms.txt must not include a street address");
check(!llmsBody.includes("Biscayne Blvd"), "/llms.txt must not include a street address");
check(!/\binsured\b/i.test(llmsBody), "/llms.txt must not use an insured shorthand");
check(!/\bBTR\b/.test(llmsBody), "/llms.txt must not claim a BTR");
check(!/paint/i.test(llmsBody), "/llms.txt must not mention painting");
check(!/\d(?:\.\d)?\s*stars?/i.test(llmsBody), "/llms.txt must not include a star count");
check(!llmsBody.includes("priced by tier"), "/llms.txt must not invent a pricing method");
check(!llmsBody.includes("add-on"), "/llms.txt must not hyphenate add on");
checkNoDash(llmsBody, "/llms.txt prose");

const origin = process.env.SCHEMA_ORIGIN;
if (origin) {
  const home = await fetch(`${origin}/`);
  const homeHtml = await home.text();
  check(home.ok, `homepage status ${home.status}`);
  check(
    homeHtml.includes("application/ld+json") &&
      homeHtml.includes("LocalBusiness") &&
      homeHtml.includes("Preppy Services"),
    "served homepage HTML missing LocalBusiness JSON-LD"
  );
  const intro = await fetch(`${origin}/?intro=1`);
  const introHtml = await intro.text();
  check(intro.ok, `intro homepage status ${intro.status}`);
  check(
    introHtml.includes("application/ld+json") && introHtml.includes("LocalBusiness"),
    "served /?intro=1 HTML missing LocalBusiness JSON-LD"
  );
  const llms = await fetch(`${origin}/llms.txt`);
  const served = await llms.text();
  check(llms.status === 200, `served /llms.txt status ${llms.status}`);
  check(served.includes("Preppy Services"), "served /llms.txt missing Preppy Services");
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log(
  origin
    ? "schema markup guard passed (homepage HTML and /llms.txt)"
    : "schema markup guard passed"
);
