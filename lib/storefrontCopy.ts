// Customer facing storefront copy and the mode=book payload.
// No hyphens, dashes, ratings, or insurance wording beyond "Certificate of insurance on request."
// Monthly amounts are the approved tier prices. They are never discounted.
// The Apps Script builds the calendar title from `service`. `plan` is the
// chosen tier and price. The full request summary rides on `notes`.

import type { UtmParams } from "./batchUtm";
import type { PublicLang } from "./publicLang";

export const STOREFRONT_TITLE = "Storefront Glass Cleaning Plan | Preppy Services";

export const STOREFRONT_PHOTO_NOTE =
  "Not sure which size? Send a quick photo when you reach out and we will confirm your exact tier.";

export const STOREFRONT_DESCRIPTION =
  "Monthly Miami storefront glass plans at $240, $360, $400 and $600. Four visits a month, 3 exterior only and 1 inside and out. No storefront discounts.";

export const STOREFRONT_PLAN_FACTS =
  "Tiny storefronts, under about 22 ft of glass, are $240 a month within about 200 meters of an existing Preppy account, or $360 a month farther away. Medium is $400 a month, and Large is $600 a month. Every plan is 4 visits a month, 3 exterior only and 1 inside and out. Storefront plans do not include a first service or holiday discount.";

export const STOREFRONT_CANONICAL = "https://quote.preppyservices.com/storefront";

export const STOREFRONT_VISIT_MIX =
  "4 visits a month, 3 exterior only and 1 inside and out";

export const STOREFRONT_CARD_VISITS =
  "4 visits a month, 3 exterior only and 1 inside and out";

export const STOREFRONT_TIERS = {
  tiny: {
    id: "tiny",
    name: "Tiny storefront near an existing account",
    detail: "Near an existing Preppy account",
    priceLabel: "$240 a month",
    monthly: 240,
  },
  tinyfar: {
    id: "tinyfar",
    name: "Tiny storefront farther away",
    detail: "Farther from an existing Preppy account",
    priceLabel: "$360 a month",
    monthly: 360,
  },
  medium: {
    id: "medium",
    name: "Medium storefront",
    detail: "Medium storefront",
    priceLabel: "$400 a month",
    monthly: 400,
  },
  large: {
    id: "large",
    name: "Large storefront",
    detail: "Large storefront",
    priceLabel: "$600 a month",
    monthly: 600,
  },
  walkby: {
    id: "walkby",
    name: "Not sure / larger, price after a walk by",
    detail: STOREFRONT_PHOTO_NOTE,
    priceLabel: null,
    monthly: null,
  },
} as const;

export const STOREFRONT_TIER_LIST = [
  STOREFRONT_TIERS.tiny,
  STOREFRONT_TIERS.tinyfar,
  STOREFRONT_TIERS.medium,
  STOREFRONT_TIERS.large,
  STOREFRONT_TIERS.walkby,
] as const;

export type StorefrontTier = (typeof STOREFRONT_TIER_LIST)[number];
export type StorefrontTierId = StorefrontTier["id"];

export function storefrontTierById(id: StorefrontTierId): StorefrontTier {
  switch (id) {
    case "tiny":
      return STOREFRONT_TIERS.tiny;
    case "tinyfar":
      return STOREFRONT_TIERS.tinyfar;
    case "medium":
      return STOREFRONT_TIERS.medium;
    case "large":
      return STOREFRONT_TIERS.large;
    case "walkby":
      return STOREFRONT_TIERS.walkby;
    default: {
      const unexpected: never = id;
      throw new Error(`Unknown storefront tier ${String(unexpected)}`);
    }
  }
}

export const STOREFRONT_COPY = {
  brand: "Preppy Services",
  title: "Storefront glass",
  subtitle: "Monthly glass cleaning for your shop.",
  headline: "Storefront Glass Maintenance Plan",
  callout: STOREFRONT_VISIT_MIX,
  planFacts: STOREFRONT_PLAN_FACTS,
  photoNote: STOREFRONT_PHOTO_NOTE,
  cardVisits: STOREFRONT_CARD_VISITS,
  walkbyCard: "Walk by quote",
  addDetails: "Add details",
  photoAlt: "Glass shop front with palm trees and towers reflected in the panes.",
  businessTypeLabel: "Business type",
  sizeLabel: "Storefront size",
  visitMix: STOREFRONT_VISIT_MIX,
  insured: "Certificate of insurance on request.",
  firstVisit: "First visit",
  slotHint: "Choose the day for your first visit. Morning times, Monday to Saturday.",
  firstVisitMix: "Every plan is 4 visits a month, 3 exterior only and 1 inside and out.",
  ongoingVisits: "Storefront plans do not include a first service or holiday discount.",
  noSlots: "No morning is open in the next 14 days. Email us and we will place you.",
  retry: "Try again",
  moreTimes: "More times",
  yourName: "Your name",
  businessName: "Business name",
  businessAddress: "Business address",
  email: "Email",
  phone: "Phone",
  submit: "Reserve my first visit",
  sending: "Reserving",
  confirmation: "Thanks! We'll text you to confirm your first visit.",
  error: "Could not reserve. Please try again, or email us.",
  emailFallback: "Email my booking to info@preppyservices.com",
  pickType: "Pick a business type.",
  pickTier: "Pick a storefront size.",
  pickSlot: "Pick a morning time.",
  needName: "Add your name.",
  needBusiness: "Add the business name.",
  needAddress: "Add the business address.",
  needEmail: "Add a valid email.",
  needPhone: "Add a 10 digit phone number.",
} as const;

export const STOREFRONT_COPY_ES = {
  brand: "Preppy Services",
  title: "Vidrio de storefront",
  subtitle: "Limpieza mensual de vidrio para su local.",
  headline: "Plan de mantenimiento de vidrio de storefront",
  callout: "4 visitas al mes, 3 solo exteriores y 1 por dentro y por fuera",
  planFacts:
    "Los storefronts mini, de menos de unos 22 ft de vidrio, son $240 al mes a unos 200 metros de una cuenta Preppy existente, o $360 al mes más lejos. El mediano es $400 al mes, y el grande es $600 al mes. Cada plan es 4 visitas al mes, 3 solo exteriores y 1 por dentro y por fuera. Los planes de storefront no incluyen un descuento de primer servicio ni de temporada.",
  photoNote:
    "¿No está seguro del tamaño? Envíe una foto rápida cuando nos escriba y confirmaremos su nivel exacto.",
  cardVisits: "4 visitas al mes, 3 solo exteriores y 1 por dentro y por fuera",
  walkbyCard: "Precio con una visita",
  addDetails: "Agregar detalles",
  photoAlt: "Fachada de vidrio con palmeras y torres reflejadas en los cristales.",
  businessTypeLabel: "Tipo de negocio",
  sizeLabel: "Tamaño del storefront",
  visitMix: "4 visitas al mes, 3 solo exteriores y 1 por dentro y por fuera",
  insured: "Certificado de seguro a petición.",
  firstVisit: "Primera visita",
  slotHint: "Elija el día de su primera visita. Horarios de la mañana, de lunes a sábado.",
  firstVisitMix: "Cada plan es 4 visitas al mes, 3 solo exteriores y 1 por dentro y por fuera.",
  ongoingVisits: "Los planes de storefront no incluyen un descuento de primer servicio ni de temporada.",
  noSlots: "No hay ninguna mañana libre en los próximos 14 días. Escríbanos y lo acomodamos.",
  retry: "Intentar de nuevo",
  moreTimes: "Más horarios",
  yourName: "Su nombre",
  businessName: "Nombre del negocio",
  businessAddress: "Dirección del negocio",
  email: "Correo",
  phone: "Teléfono",
  submit: "Reservar mi primera visita",
  sending: "Reservando",
  confirmation: "¡Gracias! Le enviaremos un mensaje de texto para confirmar su primera visita.",
  error: "No se pudo reservar. Intente de nuevo, o escríbanos.",
  emailFallback: "Enviar mi reserva por correo a info@preppyservices.com",
  pickType: "Elija un tipo de negocio.",
  pickTier: "Elija el tamaño del storefront.",
  pickSlot: "Elija un horario de la mañana.",
  needName: "Agregue su nombre.",
  needBusiness: "Agregue el nombre del negocio.",
  needAddress: "Agregue la dirección del negocio.",
  needEmail: "Agregue un correo válido.",
  needPhone: "Agregue un teléfono de 10 dígitos.",
} as const;

export function storefrontUi(lang: PublicLang = "en") {
  switch (lang) {
    case "es":
      return STOREFRONT_COPY_ES;
    case "en":
    case "fr":
      return STOREFRONT_COPY;
    default: {
      const unexpected: never = lang;
      return unexpected;
    }
  }
}

export const STOREFRONT_INFO_EMAIL = "info@preppyservices.com";

export function storefrontCardName(id: StorefrontTierId, lang: PublicLang = "en"): string {
  if (lang === "es") {
    switch (id) {
      case "tiny":
        return "Mini, cerca";
      case "tinyfar":
        return "Mini, más lejos";
      case "medium":
        return "Mediano";
      case "large":
        return "Grande";
      case "walkby":
        return "No sé";
      default: {
        const unexpected: never = id;
        throw new Error(`Unknown storefront tier ${String(unexpected)}`);
      }
    }
  }
  switch (id) {
    case "tiny":
      return "Tiny, near";
    case "tinyfar":
      return "Tiny, farther";
    case "medium":
      return "Medium";
    case "large":
      return "Large";
    case "walkby":
      return "Not sure";
    default: {
      const unexpected: never = id;
      throw new Error(`Unknown storefront tier ${String(unexpected)}`);
    }
  }
}

/** Customer facing price. Dollar amounts stay on the tier. Walk by has no monthly price. */
export function storefrontCardPriceLabel(tier: StorefrontTier, lang: PublicLang = "en"): string {
  const copy = storefrontUi(lang);
  if (tier.priceLabel == null || tier.monthly == null) return copy.walkbyCard;
  if (lang === "es") return `$${tier.monthly} al mes`;
  return tier.priceLabel;
}

export function storefrontReserveLabel(tier: StorefrontTier, lang: PublicLang = "en"): string {
  return `${storefrontCardName(tier.id, lang)}, ${storefrontCardPriceLabel(tier, lang)}. ${storefrontUi(lang).submit}`;
}

export function storefrontTierDetail(tier: StorefrontTier, lang: PublicLang = "en"): string {
  if (lang !== "es") return tier.detail;
  const id = tier.id;
  switch (id) {
    case "tiny":
      return "Cerca de una cuenta Preppy existente";
    case "tinyfar":
      return "Más lejos de una cuenta Preppy existente";
    case "medium":
      return "Storefront mediano";
    case "large":
      return "Storefront grande";
    case "walkby":
      return STOREFRONT_COPY_ES.photoNote;
    default: {
      const unexpected: never = id;
      throw new Error(`Unknown storefront tier ${String(unexpected)}`);
    }
  }
}

// Same blank check as storefrontText, kept local so this module does not import prefill.
function storefrontFieldFilled(raw: string): boolean {
  return raw.replace(/[\u0000-\u001F\u007F]/g, "").trim().length > 0;
}

export function storefrontFormProblems(
  input: {
    tierId: StorefrontTierId | "";
    hasSlot: boolean;
    name: string;
    business: string;
    address: string;
    email: string;
    phone: string;
  },
  lang: PublicLang = "en"
): string[] {
  const copy = storefrontUi(lang);
  const problems: string[] = [];
  if (!input.tierId) problems.push(copy.pickTier);
  if (!input.hasSlot) problems.push(copy.pickSlot);
  if (!storefrontFieldFilled(input.name)) problems.push(copy.needName);
  if (!storefrontFieldFilled(input.business)) problems.push(copy.needBusiness);
  if (input.tierId === "walkby" && !storefrontFieldFilled(input.address)) {
    problems.push(copy.needAddress);
  }
  if (!isStorefrontEmail(input.email)) problems.push(copy.needEmail);
  if (!isStorefrontPhone(input.phone)) problems.push(copy.needPhone);
  return problems;
}

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

export type StorefrontBookInput = {
  start: string;
  slotLabel: string;
  business: string;
  businessType: string;
  address: string;
  name: string;
  email: string;
  phone: string;
  tierId: StorefrontTierId;
  utm?: UtmParams;
};

export function storefrontCalendarTitle(business: string): string {
  return `STOREFRONT: ${business}`;
}

export function storefrontPlanLine(tier: StorefrontTier): string {
  if (tier.priceLabel == null || tier.monthly == null) {
    return `${tier.name}, ${STOREFRONT_VISIT_MIX}`;
  }
  return `${tier.name}, ${tier.priceLabel}, ${STOREFRONT_VISIT_MIX}`;
}

/** Calendar title source. The script uses service, then name, then address. */
export function storefrontServiceTitle(business: string, tier: StorefrontTier): string {
  if (tier.monthly == null) {
    return `${business} · ${tier.name} · Flag to Geoffrey for Jobber`;
  }
  return `${business} · ${tier.name} $${tier.monthly} · Flag to Geoffrey for Jobber`;
}

export function storefrontSizeNote(tier: StorefrontTier): string {
  if (tier.priceLabel == null || tier.monthly == null) {
    return `Size: ${tier.name}.`;
  }
  const parts: string[] = [tier.name];
  if (tier.detail) parts.push(tier.detail);
  return `Size: ${parts.join(", ")}. Price: ${tier.priceLabel}.`;
}

export function storefrontSummary(input: StorefrontBookInput): string {
  const tier = storefrontTierById(input.tierId);
  const lines = [
    "STOREFRONT REQUEST. Flag to Geoffrey for Jobber.",
    `Business: ${input.business}.`,
  ];
  if (input.businessType) lines.push(`Type: ${input.businessType}.`);
  if (input.address) lines.push(`Address: ${input.address}.`);
  lines.push(
    storefrontSizeNote(tier),
    `Slot: ${input.slotLabel}.`,
    `Contact: ${input.name}, ${input.email}, ${input.phone}.`
  );
  return lines.join(" ");
}

export function buildStorefrontBookQuery(input: StorefrontBookInput): URLSearchParams {
  const tier = storefrontTierById(input.tierId);
  const summary = storefrontSummary(input);
  const params = new URLSearchParams();
  params.set("mode", "book");
  params.set("type", "storefront");
  params.set("start", input.start);
  params.set("business", storefrontCalendarTitle(input.business));
  params.set("name", input.name);
  params.set("contact", input.name);
  params.set("email", input.email);
  params.set("phone", input.phone);
  params.set("address", input.address);
  params.set("plan", storefrontPlanLine(tier));
  params.set("service", storefrontServiceTitle(input.business, tier));
  params.set("notes", summary);
  params.set("signer", input.name);
  params.set("signedType", "typed");
  params.set("businessType", input.businessType);
  const utm = input.utm ?? {};
  for (const key of UTM_KEYS) {
    const value = utm[key];
    if (value) params.set(key, value);
  }
  return params;
}

export function isStorefrontEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());
}

export function isStorefrontPhone(raw: string): boolean {
  return raw.replace(/\D/g, "").length === 10;
}

export function storefrontMailto(input: StorefrontBookInput): string {
  const tier = storefrontTierById(input.tierId);
  const body = [
    storefrontSummary(input),
    `Service: ${storefrontServiceTitle(input.business, tier)}`,
    `Plan: ${storefrontPlanLine(tier)}`,
    `Date: ${input.slotLabel}`,
    `Name: ${input.name}`,
    `Email: ${input.email}`,
    `Phone: ${input.phone}`,
  ].join("\n");
  const params = new URLSearchParams();
  params.set("subject", "Booking request");
  params.set("body", body);
  return `mailto:${STOREFRONT_INFO_EMAIL}?${params.toString()}`;
}
