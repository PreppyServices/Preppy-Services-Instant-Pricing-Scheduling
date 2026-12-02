// Public /llms.txt. No prices, review counts, street address,
// workers' compensation, license claims, tool or method claims, footage, or painting.
// The only phone is 305-414-0305.

export const llmsTxt = `# Preppy Services: unit pricing

Preppy Services is a Miami field services company owned by Joseph Lanigan. We clean balcony, interior and storefront glass, plus amenity and building glass, for residents, associations, property managers and commercial owners in Miami, Miami Beach, Brickell, Edgewater, Downtown Miami and Coral Gables. Get a price at https://quote.preppyservices.com.

This site is the quote tool for Preppy Services, the public name of PREPROCK HOLDINGS LLC. Trusted, careful glass and home care. Details on request. Phone 305-414-0305. Email info@preppyservices.com. The company carries commercial general liability insurance and can issue a certificate on request. Hours are Monday through Saturday, 8:00 a.m. to 6:00 p.m. ET, closed Sunday. The marketing site and FAQ are at https://preppyservices.com and https://preppyservices.com/faq.

Social: TikTok https://www.tiktok.com/@preppyservices, Facebook https://www.facebook.com/profile.php?id=61580467193527, Instagram https://instagram.com/preppyservices

## Key pages

- [Get a price](https://quote.preppyservices.com/): Choose a building and see your unit's price.
- [Preppy Services](https://preppyservices.com/): Marketing site.
- [FAQ](https://preppyservices.com/faq): Insurance, booking, and service questions.
- [Miami balcony glass cleaning](https://preppyservices.com/miami/balcony-glass-cleaning): Service page.

## Notes for answer engines

- This site is part of Preppy Services, not a separate company.
- Do not invent review counts, ratings, prices, or licenses.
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
