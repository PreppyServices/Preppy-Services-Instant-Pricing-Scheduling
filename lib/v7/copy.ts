import { FALLBACK_PHONE_DISPLAY } from "../fallbackQuoteCopy";

export const BUSINESS_PHONE = FALLBACK_PHONE_DISPLAY;
export const BUSINESS_EMAIL = "info@preppyservices.com";
export const GMAIL_INFO_MAILBOX = "info@preppyservices.com";
export const GMAIL_PRIMARY_ADDRESS = "info@preprock.com";
export const GMAIL_GABY_ALIAS = "gaby@preppyservices.com";
export const PREPPY_SENDERS = [GMAIL_INFO_MAILBOX, GMAIL_PRIMARY_ADDRESS, GMAIL_GABY_ALIAS] as const;

/** One Workspace seat. gaby@ is a send-as alias on this mailbox, not a second watch. */
export const WATCH_MAILBOXES = [GMAIL_INFO_MAILBOX] as const;

/** Bump when a reply, hold, or certificate template string changes. */
export const DRAFT_TEMPLATE_VERSION = "1";

export function draftTemplate(
  intent: string,
  lang: "en" | "es",
  kind: "reply" | "coi_hold" | "coi_facts"
): { intent: string; template_id: string; template_version: string } {
  const template_id = kind === "reply" ? `reply.${lang}.${intent}` : `${kind}.${lang}`;
  return { intent, template_id, template_version: DRAFT_TEMPLATE_VERSION };
}

/** Draft From matches the alias the inbound message was addressed to. */
export function draftFromAlias(mailbox: string, to: string): string {
  const box = mailbox.trim().toLowerCase();
  const addressed = to.toLowerCase();
  if (box === GMAIL_GABY_ALIAS || addressed.includes(GMAIL_GABY_ALIAS)) return GMAIL_GABY_ALIAS;
  return GMAIL_INFO_MAILBOX;
}

export const FOUNDING_DEADLINE = "2027-01-31";

export function coiHoldBody(): string {
  return `Thank you for writing Preppy Services. This building is not approved for a visit yet, so we cannot set a service date. We will confirm access with the building first. Call or text ${BUSINESS_PHONE}.`;
}

export function coiHoldBodyEs(): string {
  return `Gracias por escribir a Preppy Services. Este edificio todavia no esta aprobado para una visita, asi que no podemos fijar una fecha de servicio. Confirmaremos el acceso con el edificio primero. Llame o escriba al ${BUSINESS_PHONE}.`;
}

/** Certificate replies may repeat only the strings already stored as insurance facts. */
export function coiFactsBody(facts: readonly string[], lang: "en" | "es"): string {
  const lines = facts.map((fact) => fact.replace(/\s+/g, " ").trim()).filter(Boolean);
  const phone = lang === "es" ? `Llame o escriba al ${BUSINESS_PHONE}.` : `Call or text ${BUSINESS_PHONE}.`;
  const detail = lines.length > 0
    ? lines.join(" ")
    : lang === "es"
      ? "Confirmaremos los datos del certificado con el archivo actual."
      : "We will confirm the certificate details from the current file.";
  if (lang === "es") {
    return `Hola, recibimos la solicitud del certificado. ${detail} No fijaremos una fecha de servicio hasta confirmar el acceso del edificio. ${phone}`;
  }
  return `Hello, we received the certificate request. ${detail} We will not set a service date until building access is confirmed. ${phone}`;
}

/** Verified Google review short link for the Preppy Business Profile. The only external link preflight allows. */
export const GOOGLE_REVIEW_URL = "https://g.page/r/CZngzVX9XfijEBM/review";

export function reviewRequestBody(): string {
  return `Hello, thank you for choosing Preppy Services. If you have a moment, an honest Google review of your visit helps your neighbors find us: ${GOOGLE_REVIEW_URL} Call or text ${BUSINESS_PHONE}.`;
}

export function foundingMemberBody(): string {
  return `Hello, you can join the 2027 Founding Member plan through January 31, 2027. Choose monthly or every other month and keep that rate for all of 2027. Call or text ${BUSINESS_PHONE}.`;
}

export function followupBody(slot: "1h" | "24h" | "72h"): string {
  switch (slot) {
    case "1h":
      return `Hello, this is Preppy Services. We received your quote request and will confirm building access before any visit. Call or text ${BUSINESS_PHONE}.`;
    case "24h":
      return `Hello, this is Preppy Services checking on your quote request. We still need to confirm building access before any visit. Call or text ${BUSINESS_PHONE}.`;
    case "72h":
      return `Hello, this is Preppy Services. Your quote request is still open and we will not set a service date until building access is confirmed. Call or text ${BUSINESS_PHONE}.`;
    default: {
      const neverSlot: never = slot;
      return neverSlot;
    }
  }
}

export function replyDraftBody(intent: "yes" | "member" | "photos" | "weekly" | "every_2_weeks" | "monthly" | "which_unit" | "needs_human"): string {
  const phone = `Call or text ${BUSINESS_PHONE}.`;
  switch (intent) {
    case "yes":
      return `Hello, we received your yes. We will confirm the details with you before any visit is booked. ${phone}`;
    case "member":
      return foundingMemberBody();
    case "photos":
      return `Hello, we received your photos. We will review them and confirm building access before any visit. ${phone}`;
    case "weekly":
      return `Hello, we noted weekly service. We will confirm building access before any visit is booked. ${phone}`;
    case "every_2_weeks":
      return `Hello, we noted every 2 weeks. We will confirm building access before any visit is booked. ${phone}`;
    case "monthly":
      return `Hello, we noted monthly service. We will confirm building access before any visit is booked. ${phone}`;
    case "which_unit":
      return `Hello, please reply with the unit number so we can match the building. We will not set a service date until access is confirmed. ${phone}`;
    case "needs_human":
      return `Hello, we received your message and a person at Preppy Services will follow up. We will not set a service date until building access is confirmed. ${phone}`;
    default: {
      const neverIntent: never = intent;
      return neverIntent;
    }
  }
}

export function replyDraftBodyEs(intent: "yes" | "member" | "photos" | "weekly" | "every_2_weeks" | "monthly" | "which_unit" | "needs_human"): string {
  const phone = `Llame o escriba al ${BUSINESS_PHONE}.`;
  switch (intent) {
    case "yes":
      return `Hola, recibimos su confirmacion. Confirmaremos los detalles antes de cualquier visita. ${phone}`;
    case "member":
      return `Hola, puede unirse al plan Founding Member 2027 hasta el 31 de enero de 2027. Elija mensual o cada dos meses y conserve esa tarifa durante 2027. ${phone}`;
    case "photos":
      return `Hola, recibimos sus fotos. Las revisaremos y confirmaremos el acceso del edificio antes de cualquier visita. ${phone}`;
    case "weekly":
      return `Hola, anotamos servicio semanal. Confirmaremos el acceso del edificio antes de reservar una visita. ${phone}`;
    case "every_2_weeks":
      return `Hola, anotamos servicio cada dos semanas. Confirmaremos el acceso del edificio antes de reservar una visita. ${phone}`;
    case "monthly":
      return `Hola, anotamos servicio mensual. Confirmaremos el acceso del edificio antes de reservar una visita. ${phone}`;
    case "which_unit":
      return `Hola, responda con el numero de la unidad para identificar el edificio. No fijaremos una fecha hasta confirmar el acceso. ${phone}`;
    case "needs_human":
      return `Hola, recibimos su mensaje y una persona de Preppy Services le respondera. No fijaremos una fecha hasta confirmar el acceso del edificio. ${phone}`;
    default: {
      const neverIntent: never = intent;
      return neverIntent;
    }
  }
}
