// Free funnel log. One JSON line on stdout, which Vercel already keeps.
// Phone, email, and names are dropped. A failed write still returns 204 so
// the booking path is not blocked.

export const QUOTE_EVENT_NAMES = ["quote_start", "booking_confirmed"] as const;

export type QuoteEventName = (typeof QUOTE_EVENT_NAMES)[number];

export type QuoteEventRecord = {
  event: QuoteEventName;
  building?: string;
  line?: string;
  ts: string;
};

const TOKEN_MAX = 80;

function cleanToken(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.includes("@")) return undefined;
  return cleaned.slice(0, TOKEN_MAX);
}

function isQuoteEventName(value: unknown): value is QuoteEventName {
  switch (value) {
    case "quote_start":
    case "booking_confirmed":
      return true;
    default:
      return false;
  }
}

function cleanTs(value: unknown, nowIso: string): string {
  if (typeof value !== "string") return nowIso;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(trimmed) || trimmed.length > 40) return nowIso;
  return trimmed;
}

/** Keep event, building, line, and ts. Anything else is ignored. */
export function normalizeQuoteEvent(body: unknown, nowIso: string): QuoteEventRecord | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const raw = body as Record<string, unknown>;
  if (!isQuoteEventName(raw.event)) return null;
  const building = cleanToken(raw.building);
  const line = cleanToken(raw.line);
  const record: QuoteEventRecord = {
    event: raw.event,
    ts: cleanTs(raw.ts, nowIso),
  };
  if (building) record.building = building;
  if (line) record.line = line;
  return record;
}

export function quoteEventLine(record: QuoteEventRecord): string {
  return JSON.stringify(record);
}

export async function handleQuoteEvent(
  request: Request,
  write: (line: string) => void = (line) => {
    console.log(line);
  },
  nowIso: string = new Date().toISOString()
): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  const record = normalizeQuoteEvent(body, nowIso);
  if (!record) return new Response(null, { status: 400 });
  try {
    write(quoteEventLine(record));
  } catch {
    return new Response(null, { status: 204 });
  }
  return new Response(null, { status: 204 });
}
