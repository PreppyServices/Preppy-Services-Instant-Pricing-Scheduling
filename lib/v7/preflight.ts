import { GOOGLE_REVIEW_URL } from "./copy";
import { suppressionBlocks } from "./suppression";

export type PreflightViolation = {
  rule: string;
  code: string;
  message: string;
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

const BANNED_PHRASES: Array<{ code: string; pattern: RegExp }> = [
  { code: "insured", pattern: /\binsured\b/i },
  { code: "licensed", pattern: /\blicensed\b/i },
  { code: "bonded", pattern: /\bbonded\b/i },
  { code: "bimonthly", pattern: /\bbimonthly\b/i },
  { code: "biweekly", pattern: /\bbi-?weekly\b/i },
  { code: "chief_of_staff", pattern: /chief of staff/i },
];

export type PreflightInput = {
  body: string;
  subject?: string | null;
  suppressedReason?: string | null;
  suppressedCodes?: readonly string[] | null;
  suppressedAt?: string | null;
};

export function runPreflight(input: PreflightInput): PreflightReport {
  const violations: PreflightViolation[] = [];
  const text = `${input.subject ?? ""}\n${input.body}`;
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
    if (banned.pattern.test(text)) {
      violations.push({ rule: "banned_phrase", code: banned.code, message: `${banned.code} is not allowed` });
    }
  }
  if (foreignPhone(text)) {
    violations.push({
      rule: "phone",
      code: "phone_not_business",
      message: "the only customer phone is 305-414-0305",
    });
  }
  if (strayHyphen(text)) {
    violations.push({
      rule: "dashes",
      code: "stray_hyphen",
      message: "hyphen is only allowed in the business phone, a URL, or an email",
    });
  }
  if (input.suppressedAt || suppressionBlocks(input.suppressedReason, input.suppressedCodes)) {
    violations.push({
      rule: "contact_gate",
      code: "suppressed",
      message: "suppressed contacts do not receive a draft",
    });
  }
  return { status: violations.length === 0 ? "PASS" : "BLOCK", violations };
}

export function preflightPassed(report: PreflightReport | null | undefined): boolean {
  return !!report && report.status === "PASS" && report.violations.length === 0;
}

function foreignPhone(text: string): boolean {
  const matches = text.match(/\+?\d[\d\s().-]{8,}\d/g) ?? [];
  for (const match of matches) {
    const digits = match.replace(/\D/g, "");
    if (digits.length < 10) continue;
    const tail = digits.length > 10 && digits.startsWith("1") ? digits.slice(1) : digits;
    if (tail !== PHONE_DIGITS && !tail.endsWith(PHONE_DIGITS)) return true;
  }
  return false;
}

function strayHyphen(text: string): boolean {
  const stripped = text
    .split(GOOGLE_REVIEW_URL).join("")
    .replaceAll(PHONE_DISPLAY, "")
    .replaceAll(PHONE_DOTS, "")
    .replace(/https?:\/\/[^\s<>]+/gi, "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "");
  return stripped.includes("-");
}
