// Customer wording for the balcony intro offer. The rate itself stays in
// introPricing.ts. These sentences only describe who it is for and how long.

export const OFFER_COPY = {
  en: "20% off for new balcony clients only, through December 31.",
  es: "20% de descuento solo para clientes nuevos de balcón, hasta el 31 de diciembre.",
  fr: "20 % de réduction uniquement pour les nouveaux clients balcon, jusqu'au 31 décembre.",
} as const;

export type OfferLang = keyof typeof OFFER_COPY;
