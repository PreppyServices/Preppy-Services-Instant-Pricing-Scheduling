// Customer copy for the building access step. The message is the note a
// resident sends to management or the front desk. Phone hyphens in
// 305-414-0305 are the digit format. Other dashes are not used.

import { displayScheduleLabel } from "./scheduleLabel";

export { buildingAccessEmail } from "../data/buildingAccess";

export const PREPPY_ACCESS_PHONE = "305-414-0305";

export const BOOKING_CHANGES_LINE = `For changes, call ${PREPPY_ACCESS_PHONE}.`;

export function bookingChangesLine(lang: BuildingAccessLang): string {
  switch (lang) {
    case "en":
      return BOOKING_CHANGES_LINE;
    case "es":
      return `Para cambios, llame al ${PREPPY_ACCESS_PHONE}.`;
    case "fr":
      return `Pour tout changement, appelez le ${PREPPY_ACCESS_PHONE}.`;
    default: {
      const unexpected: never = lang;
      return unexpected;
    }
  }
}

export type BookedServiceKind = "glass" | "custom";

/** Service names the resident already saw on the quote, joined without a dash. */
export function bookedServiceSummary(input: {
  serviceType: BookedServiceKind;
  intro: boolean;
  interior: boolean;
  labels: {
    exterior: string;
    firstService: string;
    interior: string;
    custom: string;
  };
}): string {
  switch (input.serviceType) {
    case "custom":
      return input.labels.custom;
    case "glass": {
      const exterior = input.intro
        ? `${input.labels.exterior}, ${input.labels.firstService}`
        : input.labels.exterior;
      if (!input.interior) return exterior;
      return `${exterior}. ${input.labels.interior}`;
    }
    default: {
      const neverType: never = input.serviceType;
      return neverType;
    }
  }
}

/** Labeled booking record for the confirmation email. Placeholders stay literal. */
export function bookingReceiptTemplate(): string {
  return [
    "Date: {date}",
    "Time: {time}",
    "Unit: {unit}",
    "Services: {services}",
    "Price: {price}",
    BOOKING_CHANGES_LINE,
  ].join("\n");
}

export type BuildingAccessLang = "en" | "es" | "fr";

export const BUILDING_ACCESS_ARRIVAL = "Arrivals are 9 AM or later.";

export const BUILDING_ACCESS_CLEARANCE =
  "We send Joe's ID anytime your building asks for it. Clearing him ahead of time lets him go straight to receiving and the service elevator.";

export type BuildingAccessChrome = {
  notify: string;
  title: string;
  body: string;
  arrival: string;
  clearance: string;
  emailBuilding: string;
  copyMessage: string;
  copied: string;
};

export const BUILDING_ACCESS_COPY: Record<BuildingAccessLang, BuildingAccessChrome> = {
  en: {
    notify: "I'll notify my building before the visit.",
    title: "Building access, please do this now",
    body: "Email building management or the front desk before the visit to clear Preppy Services and technician Joe Lanigan for the booked date and time.",
    arrival: BUILDING_ACCESS_ARRIVAL,
    clearance: BUILDING_ACCESS_CLEARANCE,
    emailBuilding: "Email my building",
    copyMessage: "Copy message",
    copied: "Copied",
  },
  es: {
    notify: "Avisaré a mi edificio antes de la visita.",
    title: "Acceso al edificio, hágalo ahora",
    body: "Escriba a la administración del edificio o a la recepción antes de la visita para autorizar a Preppy Services y al técnico Joe Lanigan en la fecha y la hora reservadas.",
    arrival: "Las llegadas son a las 9 AM o más tarde.",
    clearance:
      "Enviamos la identificación de Joe cuando su edificio la pide. Autorizarlo con tiempo le permite ir directo al área de recibo y al elevador de servicio.",
    emailBuilding: "Enviar correo a mi edificio",
    copyMessage: "Copiar mensaje",
    copied: "Copiado",
  },
  fr: {
    notify: "Je préviendrai mon immeuble avant la visite.",
    title: "Accès à l'immeuble, merci de le faire maintenant",
    body: "Écrivez à la gestion de l'immeuble ou à la réception avant la visite pour autoriser Preppy Services et le technicien Joe Lanigan à la date et à l'heure réservées.",
    arrival: BUILDING_ACCESS_ARRIVAL,
    clearance: BUILDING_ACCESS_CLEARANCE,
    emailBuilding: "Écrire à mon immeuble",
    copyMessage: "Copier le message",
    copied: "Copié",
  },
};

export type BuildingAccessVisit = {
  building: string;
  unit: string;
  date: string;
  time: string;
  residentName: string;
};

function visitField(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
}

export function splitVisitLabel(label: string): { date: string; time: string } {
  const clean = visitField(label);
  const idx = clean.lastIndexOf(", ");
  if (idx > 0) {
    return { date: clean.slice(0, idx).trim(), time: clean.slice(idx + 2).trim() };
  }
  return { date: clean, time: clean };
}

/** The note the resident sends. Resident name is omitted when it is blank. */
export function buildingAccessMessage(
  visit: BuildingAccessVisit,
  lang: BuildingAccessLang = "en"
): string {
  const building = visitField(visit.building);
  const unit = visitField(visit.unit);
  const date = visitField(visit.date);
  const time = visitField(visit.time);
  const residentName = visitField(visit.residentName);
  switch (lang) {
    case "es": {
      const when = displayScheduleLabel(date, "es");
      const thanks = residentName ? `Gracias, ${residentName}` : "Gracias.";
      return `Hola, tengo a Preppy Services programado en ${building}, unidad ${unit}, el ${when}, con llegada a las ${time}. El técnico es Joe Lanigan. Por favor autorícelo para el área de recibo y el elevador de servicio. Puede comunicarse con Preppy Services al ${PREPPY_ACCESS_PHONE}. ${thanks}`;
    }
    case "en":
    case "fr": {
      const thanks = residentName ? `Thank you, ${residentName}` : "Thank you.";
      return `Hello, I have Preppy Services scheduled at ${building}, unit ${unit}, on ${date} with arrival at ${time}. The technician is Joe Lanigan. Please clear him for access to receiving and the service elevator. You can reach Preppy Services at ${PREPPY_ACCESS_PHONE}. ${thanks}`;
    }
    default: {
      const unexpected: never = lang;
      return unexpected;
    }
  }
}

export function buildingAccessSubject(
  visit: Pick<BuildingAccessVisit, "unit" | "date">,
  lang: BuildingAccessLang = "en"
): string {
  const unit = visitField(visit.unit);
  const date = visitField(visit.date);
  switch (lang) {
    case "es":
      return `Acceso de proveedor: Preppy Services, unidad ${unit}, ${displayScheduleLabel(date, "es")}`;
    case "en":
    case "fr":
      return `Vendor access: Preppy Services, Unit ${unit}, ${date}`;
    default: {
      const unexpected: never = lang;
      return unexpected;
    }
  }
}

export function buildingAccessMailto(
  email: string | null | undefined,
  visit: BuildingAccessVisit,
  lang: BuildingAccessLang = "en"
): string | null {
  const to = visitField(email ?? "");
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return null;
  const subject = encodeURIComponent(buildingAccessSubject(visit, lang));
  const body = encodeURIComponent(buildingAccessMessage(visit, lang));
  return `mailto:${to}?subject=${subject}&body=${body}`;
}

export function buildingAccessCustomerLines(): string[] {
  const lines: string[] = [];
  for (const lang of ["en", "es", "fr"] as const) {
    const copy = BUILDING_ACCESS_COPY[lang];
    lines.push(
      copy.notify,
      copy.title,
      copy.body,
      copy.arrival,
      copy.clearance,
      copy.emailBuilding,
      copy.copyMessage,
      copy.copied
    );
  }
  const sample = buildingAccessMessage({
    building: "Gran Paraiso",
    unit: "3204",
    date: "Wed Dec 2",
    time: "8:00 AM",
    residentName: "Alex",
  });
  lines.push(sample);
  lines.push(
    buildingAccessMessage(
      {
        building: "Gran Paraiso",
        unit: "3204",
        date: "Wed Dec 2",
        time: "8:00 AM",
        residentName: "Alex",
      },
      "es"
    ),
    bookingChangesLine("es"),
    bookingChangesLine("fr"),
    BOOKING_CHANGES_LINE,
    bookingReceiptTemplate(),
    buildingAccessSubject({ unit: "3204", date: "Wed Dec 2" }),
    buildingAccessMessage({
      building: "{building}",
      unit: "{unit}",
      date: "{date}",
      time: "{time}",
      residentName: "{resident name}",
    })
  );
  return lines;
}

/** True when customer copy uses a dash other than the digits in 305-414-0305. */
export function customerLineHasDash(line: string): boolean {
  const withoutPhone = line.split(PREPPY_ACCESS_PHONE).join("");
  return /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D-]/.test(withoutPhone);
}

const CONFIRMATION_TITLE = BUILDING_ACCESS_COPY.en.title;
const CONFIRMATION_BODY = BUILDING_ACCESS_COPY.en.body;
const CONFIRMATION_ARRIVAL = BUILDING_ACCESS_COPY.en.arrival;
const CONFIRMATION_CLEARANCE = BUILDING_ACCESS_COPY.en.clearance;

/** Plain text block for the Apps Script confirmation email. Placeholders stay literal. */
export function buildingAccessConfirmationText(): string {
  const message = buildingAccessMessage({
    building: "{building}",
    unit: "{unit}",
    date: "{date}",
    time: "{time}",
    residentName: "{resident name}",
  });
  return [
    CONFIRMATION_TITLE,
    CONFIRMATION_BODY,
    CONFIRMATION_ARRIVAL,
    CONFIRMATION_CLEARANCE,
    message,
    bookingReceiptTemplate(),
  ].join("\n\n");
}

/**
 * HTML block for the same email. The mailto is present in this template.
 * Drop the anchor when the building has no management or front desk email.
 * Substitute the placeholders, then encode subject and body with encodeURIComponent.
 */
export function buildingAccessConfirmationHtml(): string {
  const visit: BuildingAccessVisit = {
    building: "{building}",
    unit: "{unit}",
    date: "{date}",
    time: "{time}",
    residentName: "{resident name}",
  };
  const message = buildingAccessMessage(visit);
  const href = `mailto:{management email}?subject=${encodeURIComponent(buildingAccessSubject(visit))}&body=${encodeURIComponent(message)}`;
  return [
    "<h2>Building access, please do this now</h2>",
    `<p>${CONFIRMATION_BODY}</p>`,
    `<p>${CONFIRMATION_ARRIVAL}</p>`,
    `<p>${CONFIRMATION_CLEARANCE}</p>`,
    `<p><a href="${href}">Email my building</a></p>`,
    `<p>${message}</p>`,
    "<p>Date: {date}<br>Time: {time}<br>Unit: {unit}<br>Services: {services}<br>Price: {price}</p>",
    `<p>${BOOKING_CHANGES_LINE}</p>`,
  ].join("\n");
}
