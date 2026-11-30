// Quote-page Meta pixel. Loaded only when NEXT_PUBLIC_META_PIXEL_ID is set.
// A missing, empty, or whitespace id creates no fbq and requests no Meta URL.
// Each browser event carries eventID so a later server event can dedupe.

export const META_PIXEL_SCRIPT_SRC = "https://connect.facebook.net/en_US/fbevents.js";
const META_PIXEL_SCRIPT_ID = "preppy-meta-pixel";

export type QuotePixelMoment = "page_load" | "price_shown" | "book_sent" | "book_confirmed";
export type PixelEventName = "PageView" | "ViewContent" | "Lead" | "Schedule";

type PixelParams = { value: number; currency: "USD" };

type PixelFbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  loaded?: boolean;
  version?: string;
  push?: PixelFbq;
};

export type PixelHost = {
  fbq?: (...args: unknown[]) => void;
  _fbq?: (...args: unknown[]) => void;
};

type PixelScript = { async: boolean; src: string; id: string };

type PixelDocument = {
  createElement(tag: string): PixelScript;
  getElementsByTagName(tag: string): ArrayLike<{
    parentNode: { insertBefore(node: unknown, before: unknown): void } | null;
  }>;
  head?: { appendChild(node: unknown): void } | null;
};

export function metaPixelIdFromEnv(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const id = raw.trim();
  if (!/^\d{1,20}$/.test(id)) return null;
  return id;
}

export function newPixelEventId(randomUUID?: () => string): string {
  if (randomUUID) return randomUUID();
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") return cryptoObj.randomUUID();
  return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function payloadFor(
  moment: QuotePixelMoment,
  value: number | null
): { event: PixelEventName; params?: PixelParams } {
  const priced =
    typeof value === "number" && Number.isFinite(value) ? { value, currency: "USD" as const } : undefined;
  switch (moment) {
    case "page_load":
      return { event: "PageView" };
    case "price_shown":
      return priced ? { event: "ViewContent", params: priced } : { event: "ViewContent" };
    case "book_sent":
      return { event: "Lead" };
    case "book_confirmed":
      return priced ? { event: "Schedule", params: priced } : { event: "Schedule" };
    default: {
      const neverMoment: never = moment;
      return neverMoment;
    }
  }
}

function installMetaPixel(doc: PixelDocument, win: PixelHost, pixelId: string): void {
  if (typeof win.fbq === "function") return;
  const shim = function (...args: unknown[]) {
    if (typeof shim.callMethod === "function") shim.callMethod(...args);
    else shim.queue.push(args);
  } as PixelFbq;
  shim.queue = [];
  shim.loaded = true;
  shim.version = "2.0";
  shim.push = shim;
  win.fbq = shim;
  if (!win._fbq) win._fbq = shim;
  const script = doc.createElement("script");
  script.async = true;
  script.id = META_PIXEL_SCRIPT_ID;
  script.src = META_PIXEL_SCRIPT_SRC;
  const first = doc.getElementsByTagName("script")[0];
  if (first && first.parentNode) first.parentNode.insertBefore(script, first);
  else if (doc.head) doc.head.appendChild(script);
  win.fbq("init", pixelId);
}

export function emitQuotePixel(
  win: object | null | undefined,
  rawId: string | null | undefined,
  moment: QuotePixelMoment,
  value: number | null,
  doc?: unknown,
  eventId?: string
): void {
  const host = win as PixelHost | null | undefined;
  try {
    const pixelId = metaPixelIdFromEnv(rawId);
    if (!pixelId || !host) return;
    if (moment === "page_load" && doc) installMetaPixel(doc as PixelDocument, host, pixelId);
    if (typeof host.fbq !== "function") return;
    const planned = payloadFor(moment, value);
    const id = eventId && eventId.trim() ? eventId.trim() : newPixelEventId();
    host.fbq("track", planned.event, planned.params ?? {}, { eventID: id });
  } catch {
    // A pixel must never block a quote.
  }
}
