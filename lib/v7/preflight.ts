import { pricing, type BuildingPricing } from "../../data/buildings";
import { firstServicePrice, lineInteriorQuote } from "../introPricing";
import { STOREFRONT_TIER_LIST } from "../storefrontCopy";
import { GOOGLE_REVIEW_URL } from "./copy";
import { suppressionBlocks } from "./suppression";

export type PreflightViolation = {
  rule: string;
  code: string;
  message: string;
  word?: string;
};

export type PreflightReport = {
  status: "PASS" | "BLOCK";
  violations: PreflightViolation[];
};

const PHONE_DISPLAY = "305-414-0305";
const PHONE_DOTS = "305.414.0305";
const PHONE_DIGITS = "3054140305";
const EM_DASH = "\u2014";
const EN_DASH = "\u2013";

const ALLOWED_HOSTS = new Set([
  "quote.preppyservices.com",
  "preppyservices.com",
  "www.preppyservices.com",
]);

const BARE_FILE_EXT = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "heic",
  "heif",
  "pdf",
  "svg",
  "mp4",
  "mov",
  "txt",
  "csv",
]);

const BANNED_PHRASES: Array<{ code: string; pattern: RegExp }> = [
  { code: "insured", pattern: /\binsured\b/i },
  { code: "licensed", pattern: /\blicensed\b/i },
  { code: "bonded", pattern: /\bbonded\b/i },
  { code: "bimonthly", pattern: /\bbimonthly\b/i },
  { code: "biweekly", pattern: /\bbi-?weekly\b/i },
  { code: "chief_of_staff", pattern: /chief of staff/i },
];

const RISKY_PATTERNS: RegExp[] = [
  /\brefund(?:s|ed)?\b/gi,
  /\bguarantee(?:s|d)?\b/gi,
  /\bfree of charge\b|\bfrees?\b/gi,
  /\breembolsos?\b/gi,
  /\bgratis\b/gi,
  /\bgarant(?:í|i)as?\b/gi,
];

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const SCHEME_URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;
const BARE_DOMAIN_RE = /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s<>"']*)?/gi;
const DOLLAR_RE = /\$\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?/g;
const FORMATTED_PHONE_RE = /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g;

export type PreflightInput = {
  body: string;
  subject?: string | null;
  suppressedReason?: string | null;
  suppressedCodes?: readonly string[] | null;
  suppressedAt?: string | null;
};

export function runPreflight(input: PreflightInput): PreflightReport {
  const violations: PreflightViolation[] = [];
  const text = `${input.subject ?? ""}\n${outgoingText(input.body)}`;
  if (text.includes(EM_DASH)) {
    violations.push({ rule: "dashes", code: "em_dash", message: "em dash is not allowed" });
  }
  if (text.includes(EN_DASH)) {
    violations.push({ rule: "dashes", code: "en_dash", message: "en dash is not allowed" });
  }
  if (text.includes("--")) {
    violations.push({ rule: "dashes", code: "double_hyphen", message: "double hyphen is not allowed" });
  }
  for (const banned of BANNED_PHRASES) {
    banned.pattern.lastIndex = 0;
    if (banned.pattern.test(text)) {
      violations.push({ rule: "banned_phrase", code: banned.code, message: `${banned.code} is not allowed` });
    }
  }
  if (foreignPhone(text)) {
    violations.push({
      rule: "foreign_phone",
      code: "foreign_phone",
      message: "A phone number in this draft is not 305-414-0305.",
    });
  }
  if (strayHyphen(text)) {
    violations.push({
      rule: "dashes",
      code: "stray_hyphen",
      message: "hyphen is only allowed in the business phone, a URL, or an email",
    });
  }
  if (foreignUrl(text)) {
    violations.push({
      rule: "url_not_allowed",
      code: "url_not_allowed",
      message: "A link in this draft is not an approved Preppy address.",
    });
  }
  if (unpublishedPrice(text)) {
    violations.push({
      rule: "price_not_in_table",
      code: "price_not_in_table",
      message: "A price in this draft is not a published Preppy price.",
    });
  }
  for (const word of riskyWords(text)) {
    violations.push({
      rule: "risky_word",
      code: "risky_word",
      message: `Risky word: ${word}`,
      word,
    });
  }
  if (input.suppressedAt || suppressionBlocks(input.suppressedReason, input.suppressedCodes)) {
    violations.push({
      rule: "contact_gate",
      code: "suppressed",
      message: "suppressed contacts do not receive a draft",
    });
  }
  const blocking = violations.filter((item) => item.code !== "risky_word");
  return { status: blocking.length === 0 ? "PASS" : "BLOCK", violations };
}

export function blockingViolations(report: PreflightReport): PreflightViolation[] {
  return report.violations.filter((item) => item.code !== "risky_word");
}

export function hardBlockCodes(report: PreflightReport): string[] {
  return blockingViolations(report).map((item) => item.code);
}

export function preflightPassed(report: PreflightReport | null | undefined): boolean {
  return !!report && report.status === "PASS" && blockingViolations(report).length === 0;
}

export function preflightJsonPasses(report: { status?: unknown; violations?: unknown }): boolean {
  if (report.status !== "PASS") return false;
  const violations = Array.isArray(report.violations) ? report.violations : [];
  return violations.every((item) => {
    if (!item || typeof item !== "object") return false;
    return (item as { code?: unknown }).code === "risky_word";
  });
}

export function preflightRefusalMessage(report: PreflightReport): string {
  const codes = hardBlockCodes(report);
  const sentences: string[] = [];
  if (codes.includes("url_not_allowed")) sentences.push("A link in this draft is not an approved Preppy address.");
  if (codes.includes("foreign_phone")) sentences.push("A phone number in this draft is not 305-414-0305.");
  if (codes.includes("price_not_in_table")) sentences.push("A price in this draft is not a published Preppy price.");
  if (sentences.length > 0) return sentences.join(" ");
  const first = blockingViolations(report)[0];
  return first?.message ?? "This draft did not pass preflight.";
}

export function outboxStatusForPreflight(
  requested: "draft" | "ready_for_joe",
  report: PreflightReport
): "draft" | "ready_for_joe" | "preflight_failed" {
  return preflightPassed(report) ? requested : "preflight_failed";
}

export function isPublishedPrice(amount: number): boolean {
  const cents = centsFromAmount(amount);
  if (cents == null) return false;
  return publishedPriceCents().has(cents);
}

/** Customer lines quoted after "On ... wrote:" or a leading > are not our copy. */
export function outgoingText(text: string): string {
  const lines = text.split(/\r?\n/);
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith(">")) continue;
    if (/^on\b.+\bwrote:/i.test(trimmed)) break;
    if (/^-{2,}\s*original message\s*-{2,}$/i.test(trimmed)) break;
    if (/^begin forwarded message:?$/i.test(trimmed)) break;
    kept.push(line);
  }
  return kept.join("\n");
}

function foreignPhone(text: string): boolean {
  for (const match of phoneMatches(text)) {
    if (!isBusinessPhone(match)) return true;
  }
  return false;
}

function phoneMatches(text: string): string[] {
  FORMATTED_PHONE_RE.lastIndex = 0;
  const formatted = text.match(FORMATTED_PHONE_RE) ?? [];
  FORMATTED_PHONE_RE.lastIndex = 0;
  const rest = text.replace(FORMATTED_PHONE_RE, " ");
  const raw: string[] = [];
  for (const match of rest.matchAll(/\d{10,}/g)) {
    const start = match.index ?? 0;
    const before = start > 0 ? rest[start - 1] : "";
    if (before && /\d/.test(before)) continue;
    raw.push(match[0]);
  }
  return [...formatted, ...raw];
}

function isBusinessPhone(match: string): boolean {
  const digits = match.replace(/\D/g, "");
  if (digits.length < 10) return false;
  const tail = digits.length > 10 && digits.startsWith("1") ? digits.slice(1) : digits;
  return tail === PHONE_DIGITS || tail.endsWith(PHONE_DIGITS);
}

function strayHyphen(text: string): boolean {
  FORMATTED_PHONE_RE.lastIndex = 0;
  SCHEME_URL_RE.lastIndex = 0;
  EMAIL_RE.lastIndex = 0;
  BARE_DOMAIN_RE.lastIndex = 0;
  const stripped = text
    .split(GOOGLE_REVIEW_URL).join("")
    .replace(FORMATTED_PHONE_RE, (match) => (isBusinessPhone(match) ? "" : match))
    .replaceAll(PHONE_DISPLAY, "")
    .replaceAll(PHONE_DOTS, "")
    .replace(SCHEME_URL_RE, "")
    .replace(EMAIL_RE, "")
    .replace(BARE_DOMAIN_RE, "");
  return stripped.includes("-");
}

function foreignUrl(text: string): boolean {
  EMAIL_RE.lastIndex = 0;
  const withoutEmail = text.replace(EMAIL_RE, " ");
  const scheme: string[] = [];
  SCHEME_URL_RE.lastIndex = 0;
  const rest = withoutEmail.replace(SCHEME_URL_RE, (match) => {
    scheme.push(match);
    return " ";
  });
  BARE_DOMAIN_RE.lastIndex = 0;
  const bare = (rest.match(BARE_DOMAIN_RE) ?? []).filter((match) => !bareFileName(match));
  for (const raw of [...scheme, ...bare]) {
    if (!allowedUrl(raw)) return true;
  }
  return false;
}

function bareFileName(match: string): boolean {
  if (match.includes("/")) return false;
  const host = match.split("/")[0] ?? match;
  const ext = host.slice(host.lastIndexOf(".") + 1).toLowerCase();
  return BARE_FILE_EXT.has(ext);
}

function allowedUrl(raw: string): boolean {
  const trimmed = raw.replace(/[),.;!?]+$/g, "");
  if (trimmed === GOOGLE_REVIEW_URL) return true;
  try {
    const href = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const hostname = new URL(href).hostname.replace(/\.$/, "").toLowerCase();
    return ALLOWED_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

function unpublishedPrice(text: string): boolean {
  DOLLAR_RE.lastIndex = 0;
  for (const match of text.matchAll(DOLLAR_RE)) {
    const cents = centsFromMatch(match[1] ?? "", match[2]);
    if (cents == null || !publishedPriceCents().has(cents)) return true;
  }
  return false;
}

function centsFromMatch(whole: string, fraction: string | undefined): number | null {
  if (!/^\d{1,3}(?:,\d{3})+$|^\d+$/.test(whole)) return null;
  const dollars = Number(whole.replace(/,/g, ""));
  if (!Number.isInteger(dollars)) return null;
  if (!fraction) return dollars * 100;
  const digits = fraction.slice(1);
  if (!/^\d{1,2}$/.test(digits)) return null;
  return dollars * 100 + Number(digits.padEnd(2, "0"));
}

function centsFromAmount(amount: number): number | null {
  if (!Number.isFinite(amount)) return null;
  const cents = Math.round(amount * 100);
  if (Math.abs(amount * 100 - cents) > 0.001) return null;
  return cents;
}

function riskyWords(text: string): string[] {
  const found = new Set<string>();
  for (const pattern of RISKY_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const word = match[0].toLowerCase();
      if (word) found.add(word);
    }
  }
  return [...found];
}

let cachedCents: Set<number> | null = null;

function publishedPriceCents(): Set<number> {
  if (cachedCents) return cachedCents;
  const cents = new Set<number>();
  for (const entry of Object.values(pricing)) {
    for (const [line, regular] of Object.entries(entry.lines)) addQuote(cents, entry, line, regular);
    for (const band of entry.floorBands ?? []) {
      const lines = band.lines.length > 0 ? band.lines : [""];
      for (const line of lines) addQuote(cents, entry, line, band.regular);
    }
    for (const [code, regular] of Object.entries(entry.unitOverrides ?? {})) addQuote(cents, entry, code, regular);
    if (entry.penthouseDefault) addQuote(cents, entry, "PH", entry.penthouseDefault.regular);
    for (const [line, interior] of Object.entries(entry.interiorOverrides ?? {})) {
      addAmount(cents, interior);
      addAmount(cents, firstServicePrice(interior));
      const regular = entry.lines[line];
      if (regular != null) {
        addAmount(cents, regular + interior);
        addAmount(cents, firstServicePrice(regular) + firstServicePrice(interior));
      }
    }
  }
  for (const tier of STOREFRONT_TIER_LIST) {
    if (tier.monthly != null) addAmount(cents, tier.monthly);
  }
  cachedCents = cents;
  return cents;
}

function addQuote(cents: Set<number>, entry: BuildingPricing, line: string, regular: number): void {
  const interior = lineInteriorQuote(entry, line, regular, false);
  const introInterior = lineInteriorQuote(entry, line, regular, true);
  const intro = firstServicePrice(regular);
  addAmount(cents, regular);
  addAmount(cents, interior);
  addAmount(cents, introInterior);
  addAmount(cents, intro);
  addAmount(cents, regular + interior);
  addAmount(cents, intro + introInterior);
}

function addAmount(cents: Set<number>, amount: number): void {
  const value = centsFromAmount(amount);
  if (value != null) cents.add(value);
}
