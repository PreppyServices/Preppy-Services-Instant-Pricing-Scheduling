/**
 * Bid link prefill: URL decoded, trimmed, max 120, HTML escaped as text.
 * Home ?type=storefront keeps the other parameters.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SITEMAP_URLS } from "../lib/sitemapUrls.ts";
import {
  STOREFRONT_COPY,
  STOREFRONT_DESCRIPTION,
  STOREFRONT_TIER_LIST,
  STOREFRONT_TIERS,
  STOREFRONT_TITLE,
  storefrontCardName,
  storefrontCardPriceLabel,
  storefrontFormProblems,
  storefrontReserveLabel,
} from "../lib/storefrontCopy.ts";
import { STOREFRONT_BUSINESS_TYPES } from "../lib/storefrontPrefill.ts";
import {
  readStorefrontPrefill,
  renderStorefrontText,
  searchParamsFromRecord,
  storefrontHomeRedirect,
  storefrontText,
} from "../lib/storefrontPrefill.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const DASH = /[\u002D\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/;

const panther = readStorefrontPrefill("?biz=Panther%20Coffee&addr=2390%20NW%202nd%20Ave");
check(panther.business === "Panther Coffee", "biz is URL decoded");
check(panther.address === "2390 NW 2nd Ave", "addr is URL decoded");
check(panther.businessType === "", "a missing type does not invent a business type");

const plus = readStorefrontPrefill("biz=Panther+Coffee&addr=+2390+NW+2nd+Ave+");
check(plus.business === "Panther Coffee", "plus signs decode as spaces");
check(plus.address === "2390 NW 2nd Ave", "address is trimmed");

const long = readStorefrontPrefill(`?biz=${encodeURIComponent(`  ${"A".repeat(200)}  `)}`);
check(long.business.length === 120, "business name is cut at 120 characters");
check(storefrontText(`\n\t  Cafe  \n`).length === 4, "control characters are removed and the value is trimmed");

const hostile = "<img src=x onerror=\"alert(1)\">Panther & Coffee";
const escaped = renderStorefrontText(`  ${hostile}  `);
check(storefrontText(hostile) === hostile, "the stored value keeps the characters");
check(escaped === "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;Panther &amp; Coffee", "HTML is escaped");
check(!escaped.includes("<"), "escaped text has no raw tag");
check(!escaped.includes(">"), "escaped text has no raw tag close");

const tagged = readStorefrontPrefill(`?biz=${encodeURIComponent("<b>Panther</b>")}&addr=${encodeURIComponent("<script>alert(1)</script>")}`);
check(tagged.business === "<b>Panther</b>", "a business name stays text, not markup");
check(renderStorefrontText(tagged.business) === "&lt;b&gt;Panther&lt;/b&gt;", "a bold tag renders as text");
check(renderStorefrontText(tagged.address) === "&lt;script&gt;alert(1)&lt;/script&gt;", "a script tag renders as text");

check(readStorefrontPrefill("?type=cafe").businessType === "cafe", "type=cafe preselects cafe");
check(readStorefrontPrefill("?type=Restaurant").businessType === "restaurant", "type matches the label");
check(readStorefrontPrefill("?type=STOREFRONT").businessType === "", "type=storefront is not a business type");
check(readStorefrontPrefill("?type=%3Ccafe%3E").businessType === "", "a tagged type does not preselect");

check(readStorefrontPrefill("?size=tiny").size === "tiny", "size=tiny preselects the near tiny card");
check(readStorefrontPrefill("?size=tinyfar").size === "tinyfar", "size=tinyfar still preselects the small card");
check(readStorefrontPrefill("?size=TINYFAR").size === "tinyfar", "tinyfar size is matched without case");
check(readStorefrontPrefill("?size=small").size === "tinyfar", "size=small preselects the small card");
check(readStorefrontPrefill("?size=SMALL").size === "tinyfar", "size=small is matched without case");
check(readStorefrontPrefill("?size=medium").size === "medium", "size=medium preselects medium");
check(readStorefrontPrefill("?size=LARGE").size === "large", "size is trimmed and matched without case");
check(readStorefrontPrefill("?size=%20walkby%20").size === "walkby", "size=walkby preselects the walk by card");
check(readStorefrontPrefill("?size=huge").size === "", "an unknown size is ignored");
check(readStorefrontPrefill("?size=walk-by").size === "", "a hyphenated size is ignored");
check(readStorefrontPrefill("?size=%3Cmedium%3E").size === "", "a tagged size is ignored");
check(readStorefrontPrefill("").size === "", "a missing size does not invent a tier");
check(
  readStorefrontPrefill("?size=medium&biz=Panther%20Coffee&type=cafe").business === "Panther Coffee" &&
    readStorefrontPrefill("?size=medium&biz=Panther%20Coffee&type=cafe").businessType === "cafe" &&
    readStorefrontPrefill("?size=medium&biz=Panther%20Coffee&type=cafe").size === "medium",
  "a size prefill keeps the business text sanitizing"
);

const home = storefrontHomeRedirect(
  new URLSearchParams("type=storefront&biz=Panther%20Coffee&addr=2390%20NW%202nd%20Ave&utm_source=bid")
);
check(
  home === "/storefront?biz=Panther+Coffee&addr=2390+NW+2nd+Ave&utm_source=bid",
  "home storefront links keep the other parameters"
);
check(
  storefrontHomeRedirect(new URLSearchParams("type=storefront&lang=es&biz=Panther")) ===
    "/storefront?lang=es&biz=Panther",
  "the storefront redirect keeps lang"
);
check(storefrontHomeRedirect(new URLSearchParams("type=cafe&biz=A")) === null, "a business type on the home page stays home");
check(storefrontHomeRedirect(new URLSearchParams("")) === null, "a bare home page stays home");

const both = storefrontHomeRedirect(new URLSearchParams("type=storefront&type=cafe&biz=Panther+Coffee"));
check(both === "/storefront?type=cafe&biz=Panther+Coffee", "a business type survives next to the route switch");

const fromRecord = storefrontHomeRedirect(
  searchParamsFromRecord({ type: "storefront", biz: "Panther Coffee", addr: ["2390 NW 2nd Ave"] })
);
check(
  fromRecord === "/storefront?biz=Panther+Coffee&addr=2390+NW+2nd+Ave",
  "repeated and single search params both redirect"
);

const widget = readFileSync(join(process.cwd(), "components/PreppyLuxuryWidget.tsx"), "utf8");
const booking = readFileSync(join(process.cwd(), "components/StorefrontBooking.tsx"), "utf8");
check(widget.includes('href="/storefront"'), "the service tabs link to /storefront");
check(widget.includes("Storefront"), "the tab label is Storefront");
check(!booking.includes("dangerouslySetInnerHTML"), "storefront fields are not injected as HTML");
check(booking.includes("value={businessName}"), "business name is a text input value");
check(booking.includes("value={address}"), "address is a text input value");

check(SITEMAP_URLS.includes("https://quote.preppyservices.com/storefront"), "sitemap lists /storefront");
check(STOREFRONT_TITLE === "Storefront Glass Cleaning Plan | Preppy Services", "page title");
check(!/noindex/i.test(readFileSync(join(process.cwd(), "app/storefront/page.tsx"), "utf8")), "storefront stays indexable");

const visible = [
  ...Object.values(STOREFRONT_COPY),
  STOREFRONT_DESCRIPTION,
  STOREFRONT_TITLE,
  ...STOREFRONT_BUSINESS_TYPES.map((type) => type.label),
  ...STOREFRONT_TIER_LIST.flatMap((tier) => [
    tier.name,
    tier.detail,
    tier.priceLabel ?? "",
    storefrontCardName(tier.id),
    storefrontCardPriceLabel(tier),
    storefrontReserveLabel(tier),
  ]),
];
for (const line of visible) {
  check(!DASH.test(line), `visible copy has a hyphen or dash: ${JSON.stringify(line)}`);
}
const blob = visible.join("\n");
check(blob.includes("Certificate of insurance on request."), "the plan offers a certificate of insurance on request");
check(!/fully insured/i.test(blob), "the plan does not say fully insured");
check(!/\bbonded\b/i.test(blob), "no bonded claim");
check(!/\blicen[sc]ed\b/i.test(blob), "no license claim");
check(!/workers/i.test(blob), "no workers comp claim");
check(!/inside and outside every visit/i.test(blob), "visits are not inside and outside every time");
check(!/inside and out every visit/i.test(blob), "visits are not inside and out every time");
check(!blob.includes("3 exterior only"), "storefront copy does not split the month into 3 exterior visits");
check(!/inside and out/i.test(blob), "storefront copy does not say inside and out");
check(blob.includes("4 weekly exterior visits and 1 interior visit per month"), "the monthly price states both visit types");
check(blob.includes("4 weekly exterior visits, 1 interior visit per month"), "each card states both visit types");
check(blob.includes("$240 a month"), "near tiny storefront stays $240 a month");
check(blob.includes("$360 a month"), "far tiny storefront is $360 a month");
check(blob.includes("$400 a month"), "medium storefront is $400 a month");
check(blob.includes("$600 a month"), "large storefront is $600 a month");
check(!/200\s*meters?/i.test(blob), "storefront copy does not mention 200 meters");
check(!/\b200m\b/i.test(blob), "storefront copy does not mention 200m");
check(!/existing Preppy account/i.test(blob), "storefront copy does not mention an existing account");
check(!/proximity/i.test(blob), "storefront copy does not mention proximity");
check(blob.includes("Not sure / larger, price after a walk by"), "unclear sizes have a walk by option");
check(blob.includes("Single entry or small boutique front"), "tiny size is a single entry or small boutique front");
check(blob.includes("Standard single storefront"), "small size is a standard single storefront");
check(blob.includes("Wide storefront or double bay"), "medium size is a wide storefront or double bay");
check(blob.includes("Corner storefront or multi bay frontage"), "large size is a corner or multi bay frontage");
check(
  blob.includes("Not sure which size? Send a quick photo when you reach out and we will confirm your exact tier."),
  "unsure sizes can send a photo to confirm the tier"
);
check(!blob.includes("12 ft"), "visible storefront copy has no 12 ft measurement");
check(!blob.includes("22 ft"), "visible storefront copy has no 22 ft measurement");
check(!blob.includes("45 ft"), "visible storefront copy has no 45 ft measurement");
check(!/ft of glass/i.test(blob), "visible storefront copy has no footage of glass");
check(!/\b\d+\s*ft\b/i.test(blob), "visible storefront copy has no foot measurements");
check(!blob.includes("20%"), "storefront copy has no percent discount");
check(!blob.includes("$192"), "near tiny storefront is not shown at a discount");
check(!blob.includes("$288"), "far tiny storefront is not shown at a discount");
check(!blob.includes("$320"), "medium storefront is not shown at a discount");
check(!blob.includes("$480"), "large storefront is not shown at a discount");
check(!blob.includes("Trusted, careful glass and home care"), "the storefront view drops the care line");
check(!/coordinat/i.test(blob), "the page does not mention coordinating an interior visit");
const residentialCare = [
  readFileSync(join(process.cwd(), "lib/businessSchema.ts"), "utf8"),
  readFileSync(join(process.cwd(), "lib/llmsTxt.ts"), "utf8"),
].join("\n");
check(
  residentialCare.includes("Trusted, careful glass and home care."),
  "residential schema and llms.txt keep the care line"
);
check(!/water[\s-]*fed/i.test(blob), "visible copy does not say water fed");
check(!/\bladders?\b/i.test(blob), "visible copy does not say ladders");
check(!/\blifts?\b/i.test(blob), "visible copy does not say lifts");
check(!/\brope\b/i.test(blob), "visible copy does not say rope");
check(!/from the ground/i.test(blob), "visible copy does not say from the ground");
check(!/from inside the unit/i.test(blob), "visible copy does not describe cleaning from inside the unit");
check(!/on the balcony/i.test(blob), "visible copy does not describe cleaning on the balcony");
check(!/building exterior/i.test(blob), "visible copy does not mention the building exterior");
check((blob.match(/insured/gi) ?? []).length === 0, "visible copy does not use an insurance shorthand");
check(!/\d(?:\.\d)?\s*stars?/i.test(blob), "no star rating");
check(!/review/i.test(blob), "no review count");
check(!/rating/i.test(blob), "no rating");

check(storefrontCardPriceLabel(STOREFRONT_TIERS.tiny) === "$240 a month", "the near tiny card renders $240 a month");
check(storefrontCardPriceLabel(STOREFRONT_TIERS.tinyfar) === "$360 a month", "the far tiny card renders $360 a month");
check(storefrontCardPriceLabel(STOREFRONT_TIERS.medium) === "$400 a month", "the medium card renders $400 a month");
check(storefrontCardPriceLabel(STOREFRONT_TIERS.large) === "$600 a month", "the large card renders $600 a month");
check(storefrontCardPriceLabel(STOREFRONT_TIERS.walkby) === "Walk by quote", "the walk by card renders Walk by quote");
check(
  storefrontCardPriceLabel(STOREFRONT_TIERS.tiny) === `$${STOREFRONT_TIERS.tiny.monthly} a month` &&
    storefrontCardPriceLabel(STOREFRONT_TIERS.tinyfar) === `$${STOREFRONT_TIERS.tinyfar.monthly} a month` &&
    storefrontCardPriceLabel(STOREFRONT_TIERS.medium) === `$${STOREFRONT_TIERS.medium.monthly} a month` &&
    storefrontCardPriceLabel(STOREFRONT_TIERS.large) === `$${STOREFRONT_TIERS.large.monthly} a month`,
  "card prices come from the tier constants"
);
check(STOREFRONT_TIERS.tiny.monthly === 240, "near tiny monthly amount stays 240");
check(STOREFRONT_TIERS.tinyfar.monthly === 360, "far tiny monthly amount is 360");
check(STOREFRONT_TIERS.medium.monthly === 400, "medium monthly amount stays 400");
check(STOREFRONT_TIERS.large.monthly === 600, "large monthly amount stays 600");
check(STOREFRONT_TIERS.walkby.monthly === null, "walk by has no monthly amount");
check(storefrontCardName(STOREFRONT_TIERS.tiny.id) === "Tiny", "near tiny card name");
check(storefrontCardName(STOREFRONT_TIERS.tinyfar.id) === "Small", "small card name");
check(storefrontCardName(STOREFRONT_TIERS.medium.id) === "Medium", "medium card name");
check(storefrontCardName(STOREFRONT_TIERS.large.id) === "Large", "large card name");
check(storefrontCardName(STOREFRONT_TIERS.walkby.id) === "Not sure", "walk by card name");
check(
  storefrontReserveLabel(STOREFRONT_TIERS.tiny) === "Tiny, $240 a month. Reserve my first visit",
  "the near tiny reserve bar names the full price"
);
check(
  storefrontReserveLabel(STOREFRONT_TIERS.tinyfar) === "Small, $360 a month. Reserve my first visit",
  "the small reserve bar names the full price"
);
check(
  storefrontReserveLabel(STOREFRONT_TIERS.medium) === "Medium, $400 a month. Reserve my first visit",
  "the reserve bar names the size and the full price"
);

const cardCopy = [
  STOREFRONT_COPY.headline,
  STOREFRONT_COPY.callout,
  STOREFRONT_COPY.cardVisits,
  STOREFRONT_TIERS.tiny.detail,
  STOREFRONT_TIERS.tinyfar.detail,
  STOREFRONT_TIERS.medium.detail,
  STOREFRONT_TIERS.large.detail,
  STOREFRONT_COPY.walkbyCard,
  STOREFRONT_COPY.addDetails,
  ...STOREFRONT_TIER_LIST.flatMap((tier) => [
    storefrontCardName(tier.id),
    storefrontCardPriceLabel(tier),
    storefrontReserveLabel(tier),
  ]),
].join("\n");
check(STOREFRONT_COPY.headline === "Storefront Glass Maintenance Plan", "banner headline");
check(
  STOREFRONT_COPY.callout === "4 weekly exterior visits and 1 interior visit per month",
  "callout under the headline"
);
check(
  STOREFRONT_COPY.cardVisits === "4 weekly exterior visits, 1 interior visit per month",
  "card visit line"
);
check(
  STOREFRONT_COPY.photoNote ===
    "Not sure which size? Send a quick photo when you reach out and we will confirm your exact tier.",
  "photo confirmation note"
);
check(STOREFRONT_TIERS.walkby.detail === STOREFRONT_COPY.photoNote, "the walk by card carries the photo note");
check(
  STOREFRONT_TIERS.tiny.detail === "Single entry or small boutique front",
  "tiny size is a single entry or small boutique front"
);
check(
  STOREFRONT_TIERS.tinyfar.detail === "Standard single storefront",
  "small size is a standard single storefront"
);
check(
  STOREFRONT_TIERS.medium.detail === "Wide storefront or double bay",
  "medium size is a wide storefront or double bay"
);
check(
  STOREFRONT_TIERS.large.detail === "Corner storefront or multi bay frontage",
  "large size is a corner or multi bay frontage"
);
check(!("distance" in STOREFRONT_TIERS.tiny), "tiny tier has no proximity field");
check(!("distance" in STOREFRONT_TIERS.tinyfar), "small tier has no proximity field");
check(!cardCopy.includes("20%"), "card text has no percent discount");
check(!/discount/i.test(cardCopy), "card text has no discount wording");
check(!/20 percent/i.test(cardCopy), "card text has no spelled out percent discount");
check(
  !cardCopy.includes("$192") && !cardCopy.includes("$288") && !cardCopy.includes("$320") && !cardCopy.includes("$480"),
  "card text is not a discounted amount"
);

check(booking.includes("data-storefront-price"), "the cards render the shared price label");
check(booking.includes("{STOREFRONT_COPY.cardVisits}"), "every tier card renders the visit mix beside the price");
check(booking.includes("{STOREFRONT_COPY.headline}"), "the page renders the banner headline");
check(booking.includes("{STOREFRONT_COPY.callout}"), "the page renders the headline callout");
check(booking.includes("data-storefront-callout"), "the callout is marked for the storefront view");
check(!booking.includes("tier.distance"), "the cards do not render a proximity label");
check(!booking.includes("STOREFRONT_COPY.method"), "the page does not render the care line");
check(!booking.includes("STOREFRONT_COPY.visitLine"), "the page does not render the old visit line");
check(booking.includes("storefrontTierDetail(tier, lang)"), "the cards render the size in the active language");
check(booking.includes("{STOREFRONT_COPY.photoNote}"), "the page renders the photo note under the tiers");
check(booking.includes("data-storefront-photo-note"), "the photo note sits under the tier cards");
check(booking.includes("{STOREFRONT_COPY.firstVisitMix}"), "booking says the first visit is interior and exterior");
check(booking.includes("{STOREFRONT_COPY.ongoingVisits}"), "booking says later exterior visits happen overnight");
check(booking.includes("storefront-glass-1200.webp"), "the banner uses the storefront glass photo");
check(booking.includes("storefront-glass-1200.jpg"), "the banner keeps a jpeg fallback");
check(!booking.includes("Loading mornings"), "the loading mornings text is gone");
check(!booking.includes("20%"), "the storefront page source has no percent discount");
check(!/discount/i.test(booking), "the storefront page source has no discount wording");
const headline = booking.slice(booking.indexOf("<h1"), booking.indexOf("</h1>"));
check(headline.includes("{STOREFRONT_COPY.headline}"), "the headline element renders the banner");
check(headline.includes("text-[32px]"), "the headline is large on mobile");
check(headline.includes("md:text-[40px]"), "the headline is larger on desktop");
check(headline.includes("font-extrabold"), "the headline is extra bold");
check(headline.includes("font-sans"), "the headline uses a sans serif face");
check(headline.includes("leading-[1.1]"), "the headline uses a tight line height");
check(headline.includes("fontWeight: 800"), "the headline weight is 800");
check(!headline.includes("Cormorant"), "the headline is not a serif display face");
check(!headline.includes("Georgia"), "the headline does not fall back to a serif");
check(!headline.includes("font-medium"), "the headline is not a regular weight");
check(!headline.includes("text-[28px]"), "the headline is not the old small size");
const calloutStart = booking.indexOf("data-storefront-callout");
const callout = booking.slice(calloutStart, booking.indexOf("</p>", calloutStart));
check(callout.includes("text-[22px]"), "the visit line is slightly smaller than the headline");
check(callout.includes("font-bold"), "the visit line is bold");
check(callout.includes("fontWeight: 700"), "the visit line weight is 700");
check(!callout.includes("md:text-[40px]"), "the visit line stays under the headline");
check(!callout.includes("font-extrabold"), "the visit line does not outrank the headline");
const storefrontSurface = [
  readFileSync(join(process.cwd(), "lib/storefrontCopy.ts"), "utf8"),
  booking,
  readFileSync(join(process.cwd(), "app/storefront/page.tsx"), "utf8"),
].join("\n");
check(!storefrontSurface.includes("3 exterior only"), "storefront files drop the old exterior split");
check(!storefrontSurface.includes("inside and out"), "storefront files drop inside and out");
check(!/200\s*meters?/i.test(storefrontSurface), "storefront files drop 200 meters");
check(!/\b200m\b/i.test(storefrontSurface), "storefront files drop 200m");
check(!/existing Preppy account/i.test(storefrontSurface), "storefront files drop existing account proximity");
check(!storefrontSurface.includes("Trusted, careful glass and home care"), "storefront files drop the care line");
check(!storefrontSurface.includes("12 ft"), "storefront files have no 12 ft measurement");
check(!storefrontSurface.includes("22 ft"), "storefront files have no 22 ft measurement");
check(!storefrontSurface.includes("45 ft"), "storefront files have no 45 ft measurement");
check(!/ft of glass/i.test(storefrontSurface), "storefront files have no footage of glass");
check(!/\b\d+\s*ft\b/i.test(storefrontSurface), "storefront files have no foot measurements");

const filled = {
  tierId: "medium" as const,
  hasSlot: true,
  name: "Alex",
  business: "Panther Coffee",
  address: "",
  email: "alex@example.com",
  phone: "3055550199",
};
check(storefrontFormProblems(filled).length === 0, "a priced card does not require an address or a business type");
check(
  storefrontFormProblems({ ...filled, tierId: "walkby" }).includes(STOREFRONT_COPY.needAddress),
  "a walk by quote requires an address"
);
check(
  storefrontFormProblems({ ...filled, tierId: "tiny", address: "" }).length === 0,
  "near tiny still books without an address"
);
check(
  storefrontFormProblems({ ...filled, tierId: "tinyfar", address: "" }).length === 0,
  "far tiny books without an address"
);
check(
  storefrontFormProblems(filled).every((line) => line !== STOREFRONT_COPY.pickType),
  "business type stays optional"
);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("storefront prefill guard passed");
