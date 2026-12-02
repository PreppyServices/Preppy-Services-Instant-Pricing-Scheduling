import { displayScheduleLabel } from "../lib/scheduleLabel.ts";
import {
  langFromAcceptLanguage,
  parsePublicLang,
  quoteHomeRedirect,
  resolveRequestLang,
} from "../lib/publicLang.ts";
import {
  STOREFRONT_COPY,
  STOREFRONT_COPY_ES,
  STOREFRONT_TIERS,
  storefrontCardName,
  storefrontCardPriceLabel,
  storefrontFormProblems,
  storefrontTierDetail,
  storefrontUi,
} from "../lib/storefrontCopy.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

check(parsePublicLang("es") === "es", "es parses");
check(parsePublicLang("ES-mx") === "es", "region tags use the language");
check(parsePublicLang("fr") === "fr", "fr still parses for existing links");
check(parsePublicLang("de") === null, "other languages do not parse");
check(parsePublicLang("") === null, "blank does not parse");
check(langFromAcceptLanguage("es-US,es;q=0.9,en;q=0.8") === "es", "accept language prefers spanish");
check(langFromAcceptLanguage("de,en;q=0.8") === "en", "accept language skips an unknown tag");
check(
  resolveRequestLang({ query: "es", cookie: "en", acceptLanguage: "fr" }) === "es",
  "the query wins over a saved choice"
);
check(
  resolveRequestLang({ query: null, cookie: "es", acceptLanguage: "en" }) === "es",
  "the saved choice wins over the browser language"
);
check(
  resolveRequestLang({ query: "nope", cookie: null, acceptLanguage: null }) === "en",
  "a missing choice is english"
);

const redirected = quoteHomeRedirect(
  new URL("https://quote.preppyservices.com/quote?lang=es&b=Gran%20Paraiso&line=01")
);
check(redirected?.pathname === "/", "quote redirect lands on the home path");
check(redirected?.searchParams.get("lang") === "es", "quote redirect keeps lang");
check(redirected?.searchParams.get("b") === "Gran Paraiso", "quote redirect keeps the building");
check(redirected?.searchParams.get("line") === "01", "quote redirect keeps the line");
check(
  quoteHomeRedirect(new URL("https://quote.preppyservices.com/quote/?lang=es"))?.search === "?lang=es",
  "a trailing slash on /quote keeps the query"
);
check(
  quoteHomeRedirect(new URL("https://quote.preppyservices.com/quote/vendor?lang=es")) === null,
  "/quote/vendor is not swallowed by the /quote redirect"
);

const adsRedirect = quoteHomeRedirect(
  new URL(
    "https://quote.preppyservices.com/quote?utm_source=google&utm_medium=cpc&utm_campaign=balcony&utm_content=gran&utm_term=glass&gclid=GCL.test_id-2&b=Gran%20Paraiso&line=02"
  )
);
check(adsRedirect?.pathname === "/", "ads quote redirect lands on the home path");
check(adsRedirect?.searchParams.get("gclid") === "GCL.test_id-2", "quote redirect keeps gclid");
check(adsRedirect?.searchParams.get("utm_source") === "google", "quote redirect keeps utm_source");
check(adsRedirect?.searchParams.get("utm_medium") === "cpc", "quote redirect keeps utm_medium");
check(adsRedirect?.searchParams.get("utm_campaign") === "balcony", "quote redirect keeps utm_campaign");
check(adsRedirect?.searchParams.get("utm_content") === "gran", "quote redirect keeps utm_content");
check(adsRedirect?.searchParams.get("utm_term") === "glass", "quote redirect keeps utm_term");
check(adsRedirect?.searchParams.get("b") === "Gran Paraiso", "quote redirect keeps the building beside gclid");
check(adsRedirect?.searchParams.get("line") === "02", "quote redirect keeps the line beside gclid");

check(displayScheduleLabel("Wed Dec 2, 8:00 AM", "en") === "Wed Dec 2, 8:00 AM", "english slot labels stay");
check(displayScheduleLabel("Wed Dec 2, 8:00 AM", "es") === "mié 2 de dic, 8:00 AM", "spanish slot label");
check(displayScheduleLabel("Wed Dec 2", "es") === "mié 2 de dic", "spanish day label");
check(displayScheduleLabel("Tue, Nov 24", "es") === "mar 24 de nov", "spanish storefront day");
check(!displayScheduleLabel("Wed Dec 2, 8:00 AM", "es").includes("-"), "spanish slot label has no dash");

check(storefrontUi("en").headline === STOREFRONT_COPY.headline, "english storefront copy stays the locked headline");
check(
  storefrontUi("es").headline === "Plan de mantenimiento de vidrio de storefront",
  "spanish headline translates the maintenance plan"
);
check(
  STOREFRONT_COPY_ES.callout === "4 visitas al mes, 3 solo exteriores y 1 por dentro y por fuera",
  "spanish callout keeps the visit mix"
);
check(
  STOREFRONT_COPY_ES.cardVisits === "4 visitas al mes, 3 solo exteriores y 1 por dentro y por fuera",
  "spanish cards keep the same visit mix"
);
check(storefrontCardPriceLabel(STOREFRONT_TIERS.tiny, "es") === "$240 al mes", "tiny stays $240");
check(storefrontCardPriceLabel(STOREFRONT_TIERS.tinyfar, "es") === "$360 al mes", "small stays $360");
check(storefrontCardPriceLabel(STOREFRONT_TIERS.medium, "es") === "$400 al mes", "medium stays $400");
check(storefrontCardPriceLabel(STOREFRONT_TIERS.large, "es") === "$600 al mes", "large stays $600");
check(storefrontCardPriceLabel(STOREFRONT_TIERS.tiny) === "$240 a month", "english tiny price stays");
check(storefrontCardPriceLabel(STOREFRONT_TIERS.walkby, "es") === STOREFRONT_COPY_ES.walkbyCard, "walk by has no monthly price");
check(storefrontCardName(STOREFRONT_TIERS.tiny.id) === "Tiny, near", "english card names stay");
check(storefrontTierDetail(STOREFRONT_TIERS.tiny, "en") === STOREFRONT_TIERS.tiny.detail, "english details stay");
check(
  storefrontTierDetail(STOREFRONT_TIERS.tiny, "es") === "Cerca de una cuenta Preppy existente",
  "tiny description is translated"
);
check(
  storefrontTierDetail(STOREFRONT_TIERS.large, "es") === "Storefront grande",
  "large description is translated"
);

const spanishVisible = [
  ...Object.values(STOREFRONT_COPY_ES),
  storefrontTierDetail(STOREFRONT_TIERS.tiny, "es"),
  storefrontTierDetail(STOREFRONT_TIERS.tinyfar, "es"),
  storefrontTierDetail(STOREFRONT_TIERS.medium, "es"),
  storefrontTierDetail(STOREFRONT_TIERS.large, "es"),
  storefrontCardPriceLabel(STOREFRONT_TIERS.tiny, "es"),
  storefrontCardPriceLabel(STOREFRONT_TIERS.large, "es"),
];
for (const line of spanishVisible) {
  const withoutPhone = line.split("305-414-0305").join("");
  check(!/[\u002D\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/.test(withoutPhone), `spanish storefront copy has a dash: ${line}`);
}
const spanishBlob = spanishVisible.join("\n");
check(
  spanishBlob.includes("Los storefronts mini son $240 al mes cerca de una cuenta Preppy existente, o $360 al mes más lejos."),
  "spanish tiny plans stay in plain language"
);
check(!/12 ft|22 ft|45 ft|200 metro/i.test(spanishBlob), "spanish storefront copy has no footage or 200 meter wording");
check(!/\bbonded\b|\blicen[sc]ed\b|\binsured\b/i.test(spanishBlob), "spanish storefront copy keeps the insurance wording limited");
check(spanishBlob.includes("$240"), "spanish prices still show 240");
check(spanishBlob.includes("$600"), "spanish prices still show 600");
check(
  storefrontFormProblems(
    {
      tierId: "",
      hasSlot: false,
      name: "",
      business: "",
      address: "",
      email: "",
      phone: "",
    },
    "es"
  ).includes(STOREFRONT_COPY_ES.pickTier),
  "spanish form errors use the spanish copy"
);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("public lang ok");
