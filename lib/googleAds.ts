// Google Ads booking conversion for the quote widget.
// The tag is loaded once from the root layout. A confirmed Apps Script
// booking reports the charged total. A missing or blocked gtag never
// throws, and the same transaction id is sent only once.

export const GOOGLE_ADS_CONVERSION_ID = "AW-18609839100";
export const GOOGLE_ADS_BOOKING_SEND_TO = "AW-18609839100/mY1kCPfE_cMdEPy37qlF";
export const GOOGLE_ADS_DEFAULT_BOOKING_VALUE = 180;
export const GOOGLE_ADS_GTAG_SRC = `https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ADS_CONVERSION_ID}`;

export const GOOGLE_ADS_GTAG_INIT =
  "window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} window.gtag = window.gtag || gtag; gtag('js', new Date()); gtag('config', '" +
  GOOGLE_ADS_CONVERSION_ID +
  "');";

export type BookingConversionInput = {
  total?: number | string | null;
  bookingId?: string | null;
};

export type BookingConversionPayload = {
  send_to: typeof GOOGLE_ADS_BOOKING_SEND_TO;
  value: number;
  currency: "USD";
  transaction_id?: string;
};

type GtagFn = (...args: unknown[]) => void;

export type GoogleAdsHost = {
  gtag?: GtagFn;
};

const trackedBookingIds = new Set<string>();

function currentHost(): GoogleAdsHost | null {
  if (typeof globalThis === "undefined") return null;
  return globalThis as GoogleAdsHost;
}

/** Charged total as a positive number. Missing, zero, and junk fall back to 180. */
export function bookingConversionValue(total: number | string | null | undefined): number {
  if (typeof total === "number") {
    if (Number.isFinite(total) && total > 0) return total;
    return GOOGLE_ADS_DEFAULT_BOOKING_VALUE;
  }
  if (typeof total !== "string") return GOOGLE_ADS_DEFAULT_BOOKING_VALUE;
  const cleaned = total.trim().replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return GOOGLE_ADS_DEFAULT_BOOKING_VALUE;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) return GOOGLE_ADS_DEFAULT_BOOKING_VALUE;
  return value;
}

function bookingTransactionId(bookingId: string | null | undefined): string | undefined {
  if (typeof bookingId !== "string") return undefined;
  const id = bookingId.trim();
  return id || undefined;
}

export function buildBookingConversionPayload(input: BookingConversionInput): BookingConversionPayload {
  const transactionId = bookingTransactionId(input.bookingId);
  const payload: BookingConversionPayload = {
    send_to: GOOGLE_ADS_BOOKING_SEND_TO,
    value: bookingConversionValue(input.total),
    currency: "USD",
  };
  if (transactionId) payload.transaction_id = transactionId;
  return payload;
}

export function trackBookingConversion(input: BookingConversionInput, host?: GoogleAdsHost | null): void {
  try {
    const payload = buildBookingConversionPayload(input);
    const transactionId = payload.transaction_id;
    if (transactionId && trackedBookingIds.has(transactionId)) return;
    const target = host === undefined ? currentHost() : host;
    const gtag = target?.gtag;
    if (typeof gtag !== "function") return;
    if (transactionId) trackedBookingIds.add(transactionId);
    gtag("event", "conversion", payload);
  } catch {
    // An ad blocker or a broken gtag must never block the booking confirmation.
  }
}
