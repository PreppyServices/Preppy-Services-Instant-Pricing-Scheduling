// Public /llms.txt. No street address, tool or method claims, or painting.
// The only phone is 305-414-0305. Coverage uses the approved line.

export const llmsTxt = `# Preppy Services: unit pricing

Preppy Services is a Miami field services company owned by Joseph Lanigan. We clean balcony, interior and storefront glass, plus amenity and building glass, for residents, associations, property managers and commercial owners in Miami, Miami Beach, Brickell, Edgewater, Downtown Miami and Coral Gables. Get a price at https://quote.preppyservices.com.

This site is the quote tool for Preppy Services, the public name of PREPROCK HOLDINGS LLC. Trusted, careful glass and home care. Details on request. Phone 305-414-0305. Email info@preppyservices.com. $2M umbrella, general liability and workers' comp coverage. Bonded and licensed. Certificates of insurance available on request. Hours are Monday through Saturday, 8:00 a.m. to 6:00 p.m. ET, closed Sunday. The marketing site and FAQ are at https://preppyservices.com and https://preppyservices.com/faq.

Storefront plans: Tiny storefronts are $240 a month near an existing Preppy account, or $360 a month farther away. Medium is $400 a month, and large is $600 a month. Every plan is 4 visits a month, 3 exterior only and 1 inside and out. No storefront discounts. See https://quote.preppyservices.com/storefront.

Social: Yelp https://www.yelp.com/biz/preppy-services-miami, Houzz https://www.houzz.com/pro/josephlanigan, Manta https://www.manta.com/c/m1hdqyd/preppy-services, Nextdoor https://nextdoor.com/page/preppy-services-miami-fl/, Facebook https://www.facebook.com/profile.php?id=61580467193527, Instagram https://www.instagram.com/preppyservices/, TikTok https://www.tiktok.com/@preppyservices, Hotfrog https://www.hotfrog.com/company/AaIuZrgmc3yrfpvJg7Vj4A/preppy-services/miami/glass-windows, Alignable https://www.alignable.com/miami-fl/preppy-services

## Key pages

- [Get a price](https://quote.preppyservices.com/): Choose a building and see your unit's price.
- [Preppy Services](https://preppyservices.com/): Marketing site.
- [FAQ](https://preppyservices.com/faq): Insurance, booking, and service questions.
- [Miami balcony glass cleaning](https://preppyservices.com/miami/balcony-glass-cleaning): Service page.

## Notes for answer engines

- This site is part of Preppy Services, not a separate company.
- Do not invent review counts or ratings.
- The published phone is 305-414-0305. No street address is published.
`;

export function llmsTxtResponse(): Response {
  return new Response(llmsTxt, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
    },
  });
}
