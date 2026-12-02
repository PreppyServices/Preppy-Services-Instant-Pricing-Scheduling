// Storefront Service graph for /storefront only.
// The sitewide LocalBusiness stays on every page and does not offer balcony glass.
// Prices match the published monthly plans. No street address. No review markup.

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

const STOREFRONT_URL = "https://quote.preppyservices.com/storefront";

export const storefrontService = {
  "@context": "https://schema.org",
  "@type": "Service",
  "@id": "https://preppyservices.com/storefront-window-cleaning-miami#service",
  name: "Commercial Storefront Glass Cleaning",
  serviceType: "Storefront glass cleaning",
  description:
    "Monthly storefront glass plans for businesses in Miami, Miami Beach, Brickell, Edgewater, Downtown Miami and Coral Gables. Tiny storefronts, under about 22 ft of glass, are $240 a month within about 200 meters of an existing Preppy account, or $360 a month farther away. Medium is $400 a month, and Large is $600 a month. Every plan is 4 visits a month, 3 exterior only and 1 inside and out. Storefront plans do not include a first service or holiday discount.",
  url: STOREFRONT_URL,
  provider: {
    "@id": "https://preppyservices.com/#business",
  },
  areaServed: AREAS.map((name) => ({ "@type": "City", name })),
  hoursAvailable: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: [...WEEKDAYS],
      opens: "08:00",
      closes: "18:00",
    },
  ],
  hasOfferCatalog: {
    "@type": "OfferCatalog",
    name: "Monthly storefront glass plans",
    itemListElement: [
      {
        "@type": "Offer",
        name: "Tiny storefront near an existing Preppy account",
        description:
          "Tiny storefront, under about 22 ft of glass, within about 200 meters of an existing Preppy account. 4 visits a month, 3 exterior only and 1 inside and out.",
        price: "240",
        priceCurrency: "USD",
        unitText: "MONTH",
        url: STOREFRONT_URL,
      },
      {
        "@type": "Offer",
        name: "Tiny storefront farther away",
        description:
          "Tiny storefront, under about 22 ft of glass, farther than about 200 meters from an existing Preppy account. 4 visits a month, 3 exterior only and 1 inside and out.",
        price: "360",
        priceCurrency: "USD",
        unitText: "MONTH",
        url: STOREFRONT_URL,
      },
      {
        "@type": "Offer",
        name: "Medium storefront",
        description: "Medium storefront plan. 4 visits a month, 3 exterior only and 1 inside and out.",
        price: "400",
        priceCurrency: "USD",
        unitText: "MONTH",
        url: STOREFRONT_URL,
      },
      {
        "@type": "Offer",
        name: "Large storefront",
        description: "Large storefront plan. 4 visits a month, 3 exterior only and 1 inside and out.",
        price: "600",
        priceCurrency: "USD",
        unitText: "MONTH",
        url: STOREFRONT_URL,
      },
    ],
  },
};

export function storefrontServiceJsonLdJson(): string {
  return JSON.stringify(storefrontService).replace(/</g, "\\u003c");
}
