import { FALLBACK_PHONE_DISPLAY } from "../fallbackQuoteCopy";

export const BUSINESS_PHONE = FALLBACK_PHONE_DISPLAY;
export const BUSINESS_EMAIL = "info@preppyservices.com";
export const GMAIL_INFO_MAILBOX = "info@preppyservices.com";
export const GMAIL_PRIMARY_ADDRESS = "info@preprock.com";
export const GMAIL_GABY_ALIAS = "gaby@preppyservices.com";
export const PREPPY_SENDERS = [GMAIL_INFO_MAILBOX, GMAIL_PRIMARY_ADDRESS, GMAIL_GABY_ALIAS] as const;

/** One Workspace seat. gaby@ is a send-as alias on this mailbox, not a second watch. */
export const WATCH_MAILBOXES = [GMAIL_INFO_MAILBOX] as const;

export const FOUNDING_DEADLINE = "2027-01-31";

export function coiHoldBody(): string {
  return `Thank you for writing Preppy Services. This building is not approved for a visit yet, so we cannot set a service date. We will confirm access with the building first. Call or text ${BUSINESS_PHONE}.`;
}

export function reviewRequestBody(): string {
  return `Hello, thank you for choosing Preppy Services. If you have a moment, an honest Google review of your visit helps your neighbors find us. Call or text ${BUSINESS_PHONE}.`;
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
