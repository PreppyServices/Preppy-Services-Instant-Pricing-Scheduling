// Customer-facing copy for the universal fallback quote form.
// Confirmation text must not use em dashes or en dashes.

import type { PublicLang } from "./publicLang";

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

export const FALLBACK_PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp", "image/heic"] as const;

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
      return true;
    default:
      return false;
  }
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
};

const EN: FallbackCopy = {
  trigger: "Building, unit, penthouse, or interior only not listed? Request a custom quote",
  title: "Request a custom quote",
  serviceLabel: "Service",
  propertyLabel: "Property name or address",
  propertyPlaceholder: "Building or street address",
  unitLabel: "Unit number (optional)",
  cadenceLabel: "How often",
  contactLabel: "Phone or email",
  contactPlaceholder: "305-555-0199 or name@email.com",
  photosLabel: "Photos (optional)",
  photosHint: "Up to 5 photos, 10MB each.",
  submit: "Request quote",
  submitting: "Sending",
  confirmation:
    "We received your quote request. Our team will review your details and follow up with your custom quote shortly. For immediate help, call or text 305-414-0305 or visit quote.preppyservices.com. Holiday note: we are closed December 22 through January 1, with service resuming January 2.",
  photoNote: "Photos can be texted to 305-414-0305.",
  errProperty: "Enter the property name or address.",
  errContact: "Enter a phone number or email.",
  errService: "Choose a service.",
  errCadence: "Choose how often.",
  errPhotos: "Attach up to 5 photos, 10MB each.",
  errSave: "We could not save your request. Call or text 305-414-0305.",
};

const ES: FallbackCopy = {
  trigger: "Edificio, unidad, penthouse o solo interior no listado? Solicite una cotización personalizada",
  title: "Solicite una cotización personalizada",
  serviceLabel: "Servicio",
  propertyLabel: "Nombre o dirección de la propiedad",
  propertyPlaceholder: "Edificio o dirección",
  unitLabel: "Número de unidad (opcional)",
  cadenceLabel: "Con qué frecuencia",
  contactLabel: "Teléfono o correo",
  contactPlaceholder: "305-555-0199 o nombre@email.com",
  photosLabel: "Fotos (opcional)",
  photosHint: "Hasta 5 fotos, 10MB cada una.",
  submit: "Solicitar cotización",
  submitting: "Enviando",
  confirmation:
    "Recibimos su solicitud de cotización. Nuestro equipo revisará sus datos y le enviará su cotización personalizada en breve. Para ayuda inmediata, llame o envíe un texto al 305-414-0305 o visite quote.preppyservices.com. Nota de fiestas: estamos cerrados del 22 de diciembre al 1 de enero, y el servicio se reanuda January 2.",
  photoNote: "Las fotos se pueden enviar por texto al 305-414-0305.",
  errProperty: "Escriba el nombre o la dirección de la propiedad.",
  errContact: "Escriba un teléfono o un correo.",
  errService: "Elija un servicio.",
  errCadence: "Elija la frecuencia.",
  errPhotos: "Adjunte hasta 5 fotos, 10MB cada una.",
  errSave: "No pudimos guardar su solicitud. Llame o envíe un texto al 305-414-0305.",
};

const FR: FallbackCopy = {
  trigger: "Immeuble, unité, penthouse ou intérieur seul absent de la liste? Demandez un devis personnalisé",
  title: "Demandez un devis personnalisé",
  serviceLabel: "Service",
  propertyLabel: "Nom ou adresse de la propriété",
  propertyPlaceholder: "Immeuble ou adresse",
  unitLabel: "Numéro d'unité (optionnel)",
  cadenceLabel: "Fréquence",
  contactLabel: "Téléphone ou e-mail",
  contactPlaceholder: "305-555-0199 ou nom@email.com",
  photosLabel: "Photos (optionnel)",
  photosHint: "Jusqu'à 5 photos, 10MB chacune.",
  submit: "Demander un devis",
  submitting: "Envoi",
  confirmation:
    "Nous avons reçu votre demande de devis. Notre équipe examinera vos informations et vous enverra votre devis personnalisé sous peu. Pour une aide immédiate, appelez ou textez le 305-414-0305 ou visitez quote.preppyservices.com. Note des fêtes: nous sommes fermés du 22 décembre au 1er janvier, et le service reprend January 2.",
  photoNote: "Les photos peuvent être envoyées par texte au 305-414-0305.",
  errProperty: "Indiquez le nom ou l'adresse de la propriété.",
  errContact: "Indiquez un téléphone ou un e-mail.",
  errService: "Choisissez un service.",
  errCadence: "Choisissez la fréquence.",
  errPhotos: "Ajoutez jusqu'à 5 photos, 10MB chacune.",
  errSave: "Nous n'avons pas pu enregistrer votre demande. Appelez ou textez le 305-414-0305.",
};

export function fallbackCopy(lang: PublicLang): FallbackCopy {
  switch (lang) {
    case "en":
      return EN;
    case "es":
      return ES;
    case "fr":
      return FR;
    default: {
      const neverLang: never = lang;
      return neverLang;
    }
  }
}
