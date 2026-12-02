// Site-wide business graph for quote.preppyservices.com.
// Facts only: no prices, discounts, review counts, ratings, or street address.
// No FAQPage: those questions live on preppyservices.com/faq.
// The telephone is the number already shown on the quote page: 305-414-0305.

const QUOTE_URL = "https://quote.preppyservices.com";
const BUSINESS_ID = "https://preppyservices.com/#business";

const DESCRIPTION =
  "Preppy Services is a Miami field services company owned by Joseph Lanigan. We clean balcony, interior and storefront glass, plus amenity and building glass, for residents, associations, property managers and commercial owners in Miami, Miami Beach, Brickell, Edgewater, Downtown Miami and Coral Gables. Get a price at https://quote.preppyservices.com.";

const AREAS = [
  "Miami",
  "Miami Beach",
  "Brickell",
  "Edgewater",
  "Downtown Miami",
  "Coral Gables",
] as const;

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const businessGraph = {
  "@context": "https://schema.org",
  "@type": ["LocalBusiness", "HomeAndConstructionBusiness"],
  "@id": BUSINESS_ID,
  name: "Preppy Services",
  legalName: "PREPROCK HOLDINGS LLC",
  url: QUOTE_URL,
  telephone: "+1-305-414-0305",
  email: "info@preppyservices.com",
  description: DESCRIPTION,
  founder: {
    "@type": "Person",
    name: "Joseph Lanigan",
  },
  address: {
    "@type": "PostalAddress",
    addressLocality: "Miami",
    addressRegion: "FL",
    addressCountry: "US",
  },
  areaServed: AREAS.map((name) => ({ "@type": "City", name })),
  openingHoursSpecification: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: [...WEEKDAYS],
      opens: "08:00",
      closes: "18:00",
    },
  ],
  sameAs: [
    "https://www.yelp.com/biz/preppy-services-miami",
    "https://www.houzz.com/pro/josephlanigan",
    "https://www.manta.com/c/m1hdqyd/preppy-services",
    "https://nextdoor.com/page/preppy-services-miami-fl/",
    "https://www.facebook.com/profile.php?id=61580467193527",
    "https://www.instagram.com/preppyservices/",
    "https://www.tiktok.com/@preppyservices",
    "https://www.hotfrog.com/company/AaIuZrgmc3yrfpvJg7Vj4A/preppy-services/miami/glass-windows",
    "https://www.alignable.com/miami-fl/preppy-services",
  ],
  potentialAction: {
    "@type": "ReserveAction",
    target: QUOTE_URL,
    name: "Get a price",
  },
};

/** JSON inserted into the site-wide application/ld+json script. */
export function businessJsonLdJson(): string {
  return JSON.stringify(businessGraph).replace(/</g, "\\u003c");
}

/** Script tag emitted on every page, including / and /?intro=1. */
export function businessJsonLdHtml(): string {
  return `<script type="application/ld+json">${businessJsonLdJson()}</script>`;
}
