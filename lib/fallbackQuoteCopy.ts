// Customer-facing copy for the universal fallback quote form.
// English and Spanish strings stay free of em dashes, en dashes, double hyphens,
// and hyphens other than the public phone number, URLs, and email addresses.

import type { PublicLang } from "./publicLang";
import { etDateString } from "./slotRules";

export const FALLBACK_SERVICE_TYPES = [
  "Balcony glass",
  "Interior glass only",
  "Penthouse or custom glass",
  "Storefront or commercial",
  "Other",
] as const;

export const FALLBACK_CADENCES = [
  "Once",
  "Weekly",
  "Every 2 weeks",
  "Monthly",
  "Every other month",
  "Not sure",
] as const;

export const FALLBACK_PHOTO_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
] as const;

export const FALLBACK_PHONE_DISPLAY = "305-414-0305";
export const FALLBACK_PHONE_TEL = "tel:+13054140305";

export const FALLBACK_MAX_PHOTOS = 5;
export const FALLBACK_MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export type FallbackService = (typeof FALLBACK_SERVICE_TYPES)[number];
export type FallbackCadence = (typeof FALLBACK_CADENCES)[number];
export type FallbackPhotoMime = (typeof FALLBACK_PHOTO_MIMES)[number];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isFallbackService(value: string): value is FallbackService {
  return (FALLBACK_SERVICE_TYPES as readonly string[]).includes(value);
}

export function isFallbackCadence(value: string): value is FallbackCadence {
  return (FALLBACK_CADENCES as readonly string[]).includes(value);
}

export function isFallbackPhotoMime(value: string): value is FallbackPhotoMime {
  switch (value) {
    case "image/jpeg":
    case "image/png":
    case "image/webp":
    case "image/heic":
    case "image/heif":
      return true;
    default:
      return false;
  }
}

/** December 1 through January 1, America/New_York, inclusive. */
export function showFallbackHolidayNote(nowMs: number): boolean {
  const ymd = etDateString(nowMs);
  if (!ymd) return false;
  const month = Number(ymd.slice(5, 7));
  const day = Number(ymd.slice(8, 10));
  if (!Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month === 12) return true;
  return month === 1 && day === 1;
}

export function fallbackContactKind(value: string): "phone" | "email" | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 160) return null;
  if (trimmed.includes("@")) return EMAIL.test(trimmed) ? "email" : null;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return null;
  return "phone";
}

export function normalizeFallbackContact(value: string, kind: "phone" | "email"): string {
  if (kind === "email") return value.trim().toLowerCase();
  return value.replace(/\D/g, "");
}

function photoExt(mime: FallbackPhotoMime): string {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/heic":
      return "heic";
    case "image/heif":
      return "heif";
    default: {
      const neverMime: never = mime;
      return neverMime;
    }
  }
}

export function fallbackPhotoFilename(originalName: string, mime: FallbackPhotoMime): string {
  const stem = originalName
    .replace(/\.[^.]+$/, "")
    .replace(/[^A-Za-z0-9_-]/g, "")
    .slice(0, 48);
  return `${stem || "photo"}.${photoExt(mime)}`;
}

export type FallbackCopy = {
  trigger: string;
  title: string;
  serviceLabel: string;
  propertyLabel: string;
  propertyPlaceholder: string;
  unitLabel: string;
  cadenceLabel: string;
  contactLabel: string;
  contactPlaceholder: string;
  photosLabel: string;
  photosHint: string;
  submit: string;
  submitting: string;
  confirmation: string;
  photoNote: string;
  errProperty: string;
  errContact: string;
  errService: string;
  errCadence: string;
  errPhotos: string;
  errSave: string;
  errRate: string;
  unavailable: string;
};

const EN: Omit<FallbackCopy, "confirmation"> & { confirmationBase: string; holidayNote: string } = {
  trigger: "Building, unit, penthouse, or interior only not listed? Request a custom quote",
  title: "Request a custom quote",
  serviceLabel: "Service",
  propertyLabel: "Property name or address",
  propertyPlaceholder: "Building or street address",
  unitLabel: "Unit number (optional)",
  cadenceLabel: "How often",
  contactLabel: "Phone or email",
  contactPlaceholder: "name@email.com",
  photosLabel: "Photos (optional)",
  photosHint: "Up to 5 photos, 10MB each.",
  submit: "Request quote",
  submitting: "Sending",
  confirmationBase:
    "We received your quote request. Our team will review your details and follow up with your custom quote shortly. For immediate help, call or text 305-414-0305 or visit quote.preppyservices.com.",
  holidayNote:
    "Holiday note: we are closed December 22 through January 1, with service resuming January 2.",
  photoNote: "Text your photos to 305-414-0305.",
  errProperty: "Enter the property name or address.",
  errContact: "Enter a phone number or email.",
  errService: "Choose a service.",
  errCadence: "Choose how often.",
  errPhotos: "Attach up to 5 photos, 10MB each.",
  errSave: "We could not save your request. Call or text 305-414-0305.",
  errRate: "Please wait a few minutes, or call or text 305-414-0305.",
  unavailable: "Call or text 305-414-0305",
};

const ES: Omit<FallbackCopy, "confirmation"> & { confirmationBase: string; holidayNote: string } = {
  trigger: "Edificio, unidad, penthouse o solo interior no listado? Solicite una cotización personalizada",
  title: "Solicite una cotización personalizada",
  serviceLabel: "Servicio",
  propertyLabel: "Nombre o dirección de la propiedad",
  propertyPlaceholder: "Edificio o dirección",
  unitLabel: "Número de unidad (opcional)",
  cadenceLabel: "Con qué frecuencia",
  contactLabel: "Teléfono o correo",
  contactPlaceholder: "nombre@email.com",
  photosLabel: "Fotos (opcional)",
  photosHint: "Hasta 5 fotos, 10MB cada una.",
  submit: "Solicitar cotización",
  submitting: "Enviando",
  confirmationBase:
    "Recibimos su solicitud de cotización. Nuestro equipo revisará sus datos y le enviará su cotización personalizada en breve. Para ayuda inmediata, llame o envíe un texto al 305-414-0305 o visite quote.preppyservices.com.",
  holidayNote:
    "Nota de fiestas: estamos cerrados del 22 de diciembre al 1 de enero, y el servicio se reanuda January 2.",
  photoNote: "Envíe sus fotos por texto al 305-414-0305.",
  errProperty: "Escriba el nombre o la dirección de la propiedad.",
  errContact: "Escriba un teléfono o un correo.",
  errService: "Elija un servicio.",
  errCadence: "Elija la frecuencia.",
  errPhotos: "Adjunte hasta 5 fotos, 10MB cada una.",
  errSave: "No pudimos guardar su solicitud. Llame o envíe un texto al 305-414-0305.",
  errRate: "Espere unos minutos, o llame o envíe un texto al 305-414-0305.",
  unavailable: "Llame o envíe un texto al 305-414-0305",
};

const FR: Omit<FallbackCopy, "confirmation"> & { confirmationBase: string; holidayNote: string } = {
  trigger: "Immeuble, unité, penthouse ou intérieur seul absent de la liste? Demandez un devis personnalisé",
  title: "Demandez un devis personnalisé",
  serviceLabel: "Service",
  propertyLabel: "Nom ou adresse de la propriété",
  propertyPlaceholder: "Immeuble ou adresse",
  unitLabel: "Numéro d'unité (optionnel)",
  cadenceLabel: "Fréquence",
  contactLabel: "Téléphone ou courriel",
  contactPlaceholder: "nom@email.com",
  photosLabel: "Photos (optionnel)",
  photosHint: "Jusqu'à 5 photos, 10MB chacune.",
  submit: "Demander un devis",
  submitting: "Envoi",
  confirmationBase:
    "Nous avons reçu votre demande de devis. Notre équipe examinera vos informations et vous enverra votre devis personnalisé sous peu. Pour une aide immédiate, appelez ou textez le 305-414-0305 ou visitez quote.preppyservices.com.",
  holidayNote: "Note des fêtes: nous sommes fermés du 22 décembre au 1er janvier, et le service reprend January 2.",
  photoNote: "Envoyez vos photos par texte au 305-414-0305.",
  errProperty: "Indiquez le nom ou l'adresse de la propriété.",
  errContact: "Indiquez un téléphone ou un courriel.",
  errService: "Choisissez un service.",
  errCadence: "Choisissez la fréquence.",
  errPhotos: "Ajoutez jusqu'à 5 photos, 10MB chacune.",
  errSave: "Nous n'avons pas pu enregistrer votre demande. Appelez ou textez le 305-414-0305.",
  errRate: "Veuillez patienter quelques minutes, ou appelez ou textez le 305-414-0305.",
  unavailable: "Appelez ou textez le 305-414-0305",
};

function pack(source: typeof EN, nowMs: number): FallbackCopy {
  const { confirmationBase, holidayNote, ...rest } = source;
  const confirmation = showFallbackHolidayNote(nowMs) ? `${confirmationBase} ${holidayNote}` : confirmationBase;
  return { ...rest, confirmation };
}

export function fallbackCopy(lang: PublicLang, nowMs = Date.now()): FallbackCopy {
  switch (lang) {
    case "en":
      return pack(EN, nowMs);
    case "es":
      return pack(ES, nowMs);
    case "fr":
      return pack(FR, nowMs);
    default: {
      const neverLang: never = lang;
      return neverLang;
    }
  }
}
