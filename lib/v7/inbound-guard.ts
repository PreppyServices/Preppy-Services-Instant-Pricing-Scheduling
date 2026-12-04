import type { V7Store } from "./store";
import { isRecord } from "./store";

const SPANISH_MARKERS = [
  "hola",
  "gracias",
  "por favor",
  "necesito",
  "limpieza",
  "balcon",
  "balcón",
  "servicio",
  "buenos dias",
  "buenos días",
  "cotizacion",
  "cotización",
  "precio",
  "semana",
  "manana",
  "mañana",
  "quiero",
  "favor",
];

const ANGRY = /\b(refund|chargeback|dispute|scam|lawyer|attorney|lawsuit|furious|terrible|worst|overcharged|never paying|reembolso|estafa)\b/i;
const SPAM = /\b(seo|guest post|partnership opportunity|increase your sales|increase your revenue|buy leads|cold email|we help businesses|we help companies|marketing agency|lead generation|vendor pitch)\b/i;
const OOO_SUBJECT = /out of office|automatic reply|auto-reply|autoreply|away from the office|fuera de la oficina/i;
const PRICE = /\$\s?\d[\d,]*(?:\.\d{2})?/g;

export function headerMap(headers: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers ?? {})) {
    out[key.trim().toLowerCase()] = value.trim().toLowerCase();
  }
  return out;
}

export function isAutoReply(input: { subject: string; headers?: Record<string, string> }): boolean {
  const headers = headerMap(input.headers);
  const auto = headers["auto-submitted"];
  if (auto && auto !== "no") return true;
  if (headers["x-autoreply"] || headers["x-autorespond"]) return true;
  const precedence = headers.precedence ?? "";
  if (precedence === "bulk" || precedence === "auto_reply" || precedence === "junk") return true;
  return OOO_SUBJECT.test(input.subject);
}

export function isSpamOrPitch(subject: string, body: string): boolean {
  return SPAM.test(`${subject}\n${body}`);
}

export function isAngryOrDispute(subject: string, body: string): boolean {
  return ANGRY.test(`${subject}\n${body}`);
}

export function detectInboundLang(text: string): "es" | "en" {
  const lowered = text.toLowerCase();
  const hits = SPANISH_MARKERS.filter((word) => lowered.includes(word)).length;
  return hits >= 2 ? "es" : "en";
}

export function historicalPrices(text: string): string[] {
  return text.match(PRICE) ?? [];
}

export function withoutHistoricalPrices(body: string, inbound: string): string {
  let next = body;
  for (const price of historicalPrices(inbound)) {
    next = next.split(price).join("");
  }
  return next;
}

export async function currentPricingSource(store: V7Store): Promise<string> {
  const value = await store.getFact("pricing.current");
  if (typeof value === "string" && value.trim()) return value.trim();
  return "live-rate-card";
}

export async function insuranceFactLines(store: V7Store): Promise<string[]> {
  const lines: string[] = [];
  for (const key of ["insurance.workers_comp", "insurance.general_liability"]) {
    const value = await store.getFact(key);
    if (typeof value === "string" && value.trim()) lines.push(value.trim());
    else if (isRecord(value) && typeof value.summary === "string" && value.summary.trim()) lines.push(value.summary.trim());
  }
  return lines;
}
