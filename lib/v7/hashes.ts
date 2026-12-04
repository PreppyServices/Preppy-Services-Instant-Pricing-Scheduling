import { createHash } from "node:crypto";

// These match public.preppy_paid_attribution_export on preppy-crm-prod.
// Google email hash strips dots on gmail.com and googlemail.com.
// Google phone hash is SHA-256 of E.164 including the leading plus.
// Meta email hash keeps the address as stored (lowered, trimmed).
// Meta phone hash is SHA-256 of the E.164 digits without the leading plus.

const GMAIL_DOMAIN = /@(gmail|googlemail)\.com$/;
const E164 = /^\+[1-9][0-9]{7,14}$/;

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function googleEmailForHash(email: string): string {
  const normalized = normalizeEmail(email);
  if (!GMAIL_DOMAIN.test(normalized)) return normalized;
  const at = normalized.lastIndexOf("@");
  const local = normalized.slice(0, at).replace(/\./g, "");
  const domain = normalized.slice(at + 1);
  return `${local}@${domain}`;
}

export function toE164(phone: string): string | null {
  const trimmed = phone.trim();
  if (E164.test(trimmed)) return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  let national = "";
  if (digits.length === 10) national = `1${digits}`;
  else if (digits.length === 11 && digits.startsWith("1")) national = digits;
  else return null;
  const e164 = `+${national}`;
  return E164.test(e164) ? e164 : null;
}

export type SubmitHashes = {
  hashed_email: string | null;
  hashed_email_meta: string | null;
  hashed_phone: string | null;
  hashed_phone_meta: string | null;
};

export function hashesForSubmit(input: { email?: string | null; phone?: string | null }): SubmitHashes {
  const email = input.email ? normalizeEmail(input.email) : "";
  const phone = input.phone ? toE164(input.phone) : null;
  return {
    hashed_email: email ? sha256Hex(googleEmailForHash(email)) : null,
    hashed_email_meta: email ? sha256Hex(email) : null,
    hashed_phone: phone ? sha256Hex(phone) : null,
    hashed_phone_meta: phone ? sha256Hex(phone.slice(1)) : null,
  };
}

export function isSha256Hex(value: string | null | undefined): boolean {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
