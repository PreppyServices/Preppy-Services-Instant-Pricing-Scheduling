"use client";

import {
  pricing,
  verifiedBuildings,
  placeholderBuildings,
  activePlaceholderBuildings,
  verifiedBuildingSet,
  safeMappedPricing,
  provisionalBuildings,
} from "../data/buildings";
import {
  buildingMatchesSearch,
  matchCatalogBuilding,
  resolveDeepLinkLanding,
  resolveLandingBuilding,
} from "../lib/catalogBuilding";
import {
  buildResidentialBookQuery,
  captureLandingUtm,
  utmSafeForRecord,
  type UtmParams,
} from "../lib/batchUtm";
import { captureLeadTouch } from "../lib/leadAttribution";
import { trackBookingConversion } from "../lib/googleAds";
import { emitQuotePixel, type QuotePixelMoment } from "../lib/metaPixel";
import {
  FLYER_ASSETS,
  firstServicePrice,
  isIntroRequest,
  lineInteriorQuote,
  readFlyerLanding,
  setIntroSearch,
  type HolidayFlyerId,
} from "../lib/introPricing";
import { quotesByUnit, resolveUnitQuote, type PricedSource } from "../lib/lineResolver";
import { SCHEDULER_EXEC_URL } from "../lib/schedulerExec";
import {
  BUILDING_ACCESS_COPY,
  bookedServiceSummary,
  bookingChangesLine,
  buildingAccessEmail,
  splitVisitLabel,
} from "../lib/buildingAccess";
import { displayScheduleLabel } from "../lib/scheduleLabel";
import BrandLockup from "./BrandLockup";
import BuildingAccessCard from "./BuildingAccessCard";
import FallbackQuoteForm from "./FallbackQuoteForm";
import { usePublicLang } from "./LanguageProvider";
import HolidayFlyer from "./HolidayFlyer";
/**
 * Preppy Services — Luxury Quote Widget
 * =====================================
 *
 * URL PARAMETERS (all optional) — used for personalized SMS deep-links:
 *   ?b=Paraiso+Bay         Building name (case-insensitive, URL-encoded).
 *   ?building=paraiso-bay  Same match, including a slug where spaces, plus
 *                          signs, underscores, and hyphens are the same.
 *                          preppyservices.com posts this param (gran-paraiso).
 *                          A catalog match skips the landing card, locks that
 *                          building, and opens the line picker. Change building
 *                          returns to the landing flow. An unknown name keeps
 *                          the search empty and opens the fallback quote form.
 *                          An empty name keeps the search empty. Neither falls
 *                          back to 1000 Museum or the first catalog building.
 *   ?line=04               Unit line within the building (must exist in pricing).
 *                          A PH code such as PH4 quotes that penthouse line
 *                          when the building has it, and never the numeric line.
 *   ?unit=3204             Unit number. If line is omitted, a numeric unit
 *                          uses the last two digits. PH, UPH, LPH, and TH
 *                          codes never use that numeric line.
 *                          Neo Vertika and Chateau Beach price from the floor
 *                          plus the line, after an exact unit override.
 *   ?lead=A1042            Lead ID for conversion tracking (stored locally + forwarded)
 *   ?name=Alex             Customer first name for personalization
 *   ?interior=1            Pre-toggle interior add-on (requires a valid line)
 *   ?intro=1               First-service / new-customer balcony glass: 20% off
 *                          the regular line price, and the same 20% off the
 *                          interior-glass tier. Also accepts ?first=1 or
 *                          ?promo=intro. The resident can toggle it off.
 *   /november              Real Edgewater mirrored balcony card above the
 *                          calculator, with the 20% first-service rate already
 *                          applied. ?flyer=1, ?flyer=november, ?promo=november,
 *                          and ?promo=holiday do the same. ?view=daylight or
 *                          ?view=sunset swaps in the other real Edgewater photo.
 *   ?service=custom        Land on custom job mode
 *   ?lang=en|es|fr         Override display language. Falls back to navigator.language.
 *   ?utm_source=           Batch attribution. Also utm_medium, utm_campaign,
 *   ?utm_medium=           utm_content, and utm_term. Captured on landing,
 *   ?utm_campaign=         kept for this tab and for 14 days on this browser,
 *   ?utm_content=          and sent with the booking.
 *   ?utm_term=
 *   ?fbclid=               Meta click id. Same capture and the same booking
 *   ?gclid=                fields as the batch. Google click id.
 *
 * Example morning-text links:
 *   Glass:   https://preppyservices.com/?b=Paraiso+Bay&line=04&unit=3204&lead=A1042&name=Alex
 *   Intro:   https://quote.preppyservices.com/?b=Gran%20Paraiso&intro=1&line=01&name=Joe
 *   Custom:  https://preppyservices.com/?service=custom&b=Paraiso+Bay&unit=3204&lead=A1042&name=Alex
 *
 * DATA NOTES (for ChatGPT and future maintainers):
 *   1. The `pricing` object's keys MUST be unique inside the object literal.
 *      JS/TS silently overwrites duplicate keys — do not introduce duplicates.
 *   2. Buildings with empty `lines: {}` show "pending" state in the widget.
 *      Add lines as floor plans are verified. Status auto-updates.
 *   3. `verifiedBuildings` = floor plans confirmed. These show line selectors.
 *   4. `placeholderBuildings` = full research backlog reference list.
 *      Already-priced buildings are auto-filtered at runtime.
 *   5. FONT: Cormorant Garamond is loaded in the root layout with next/font.
 *
 * CHATGPT WORKFLOW — 10 buildings at a time:
 *   Paste this file + the instruction below into a new ChatGPT conversation:
 *   "Here is the Preppy Services widget. Audit the next 10 unverified buildings
 *   from the pricing object (those with empty `lines: {}` or missing from
 *   verifiedBuildings). For each: research the floor plan, add accurate line
 *   pricing, and add the building name to verifiedBuildings. Return ONLY the
 *   updated `pricing` object and `verifiedBuildings` array — nothing else."
 */

import { loadJobberBusy } from "../lib/jobberBusyClient";
import { BOOKING_WINDOW_MIN, BUSY_BUFFER_MIN, removeBusySlots } from "../lib/jobberBusy";
import { OFFER_COPY } from "../lib/offerCopy";
import { isBookableSlot, nextBookableSlot, reserveDecision } from "../lib/slotRules";
import { track } from "@vercel/analytics";
import * as React from "react";
import { motion, AnimatePresence } from "framer-motion";

type BuildingStatus = "raw" | "researched" | "mapped" | "priced" | "verified";
type ServiceType = "glass" | "custom";
type Lang = "en" | "es" | "fr";

function serviceBadgeKey(serviceType: ServiceType): "badge.glass" | "badge.custom" {
  switch (serviceType) {
    case "glass":
      return "badge.glass";
    case "custom":
      return "badge.custom";
    default: {
      const neverService: never = serviceType;
      return neverService;
    }
  }
}

const I18N: Record<Lang, Record<string, string>> = {
  en: {
    "brand.title": "Preppy Services",
    "brand.subtitle": "Balcony Glass Cleaning",
    "preparedFor": "Prepared for",
    "service.label": "Service",
    "service.glass.title": "Balcony Glass",
    "service.glass.sub": "Detailing",
    "service.custom.title": "Custom Job",
    "service.custom.sub": "Pics | Chat",
    "badge.glass": "Balcony Glass Detailing",
    "badge.custom": "Custom Job — Direct Quote",
    "selectResidence": "Select Residence",
    "building.change": "Change building",
    "search.placeholder": "Search your building.",
    "search.footer": "{count} residences · Type to filter",
    "unit.labelWithUnit": "Unit {unit} — Line",
    "unit.label": "Select Unit / Line",
    "unit.chooseLine": "Choose line",
    "unit.pending": "Share your unit for a quote",
    "unit.autoDetectedLast2": "Line {line} detected from unit {unit} — tap to change",
    "unit.autoDetectedExact": "Matched unit {unit} · Line {line}",
    "services.header": "Services",
    "glass.complete": "Complete Balcony Glass & Frame Detailing",
    "glass.exterior": "Exterior",
    "glass.included": "Included",
    "glass.interior": "Interior glass (sliders and windows)",
    "glass.addon": "Add-on",
    "glass.selectUnitFirst": "Select unit first",
    "custom.header": "Tell us what you need",
    "custom.placeholder":
      "Describe your job — install window treatments, change light fixtures, change out all light bulbs to a warmer color, sync smart home automations, pressure washing, floor polishing, specialty cleaning, post-construction detailing, maintenance scheduling while traveling, and more. Send pics and schedule an on-site walkthrough.",
    "custom.tappingSend": "Email opens with your building and unit already filled in.",
    "price.directQuote": "Direct quote",
    "price.directHeadline": "Send your details — we'll reply with a tailored quote.",
    "price.directSub": "Photos, floor plan, scope — whatever you have.",
    "price.residenceFinalizing": "We'll confirm line-specific pricing before you book.",
    "price.textPrivate": "Email us for a private quote.",
    "price.selectResidenceFirst": "Select your residence and unit line to view pricing",
    "price.enterUnit": "Enter your unit to view pricing",
    "price.call": "Call 305-414-0305",
    "unit.number": "Unit",
    "unit.numberPlaceholder": "2809 or PHI10",
    "unmatched.kicker": "Building not verified yet",
    "unmatched.body": "We don't have {building} verified yet. Preppy can still review your unit manually.",
    "unmatched.search": "Search above to find your building, or email us for a manual review.",
    "unmatched.cta": "Email us for a manual review.",
    "price.exterior": "Exterior detailing",
    "price.interiorAddon": "Interior glass (sliders and windows)",
    "price.estimated": "Estimated total",
    "price.nextOpening": "Next opening: {label}",
    "slots.inline": "Open times",
    "price.regular": "Regular",
    "price.firstService": "First service",
    "price.firstServiceNote": OFFER_COPY.en,
    "intro.toggle": "First service / new customer",
    "intro.toggle.sub": OFFER_COPY.en,
    "intro.on": "On",
    "intro.off": "Off",
    "discount.deal": OFFER_COPY.en,
    "discount.offer": "November Newsletter Offer · Glass · Floors · Frames · Railing",
    "discount.offerShort": "Glass · Floors · Frames · Railing",
    "discount.heading": "Select Your Property & Line for Price",
    "discount.viewFlyer": "View Holiday Flyer",
    "discount.hideFlyer": "Hide Holiday Flyer",
    "flyer.seePrice": "See Your Unit's Price Below ↓",
    "flyer.open": "Open the holiday flyer full screen",
    "flyer.tap": "Tap to enlarge",
    "flyer.close": "Close",
    "flyer.zoomIn": "Zoom in",
    "flyer.zoomOut": "Zoom out",
    "flyer.reset": "Fit",
    "flyer.hint": "Pinch or double-tap to zoom",
    "cta.sendImessage": "Email",
    "cta.checkAvailability": "Check Availability",
    "service.storefront.title": "Storefront",
    "service.storefront.sub": "Plan",
    "cta.pickBuilding": "Pick your building to see open times.",
    "cta.textSendPhoto": "Email info@preppyservices.com",
    "trust.whiteGlove": "White Glove",
    "trust.whiteGlove.sub": "Service",
    "trust.coverage": "Certificate of insurance on request",
    "trust.coverage.sub": "",
    "trust.sameWeek": "Same Week",
    "trust.sameWeek.sub": "Booking",
    "trust.strip.insured": "$2M Umbrella, General Liability & Workers' Comp Insured",
    "trust.strip.years": "24 Years Serving Miami Luxury Buildings & Local Museums",
    "trust.strip.coi": "Building COIs Ready",
    "footer.region": "Miami · Miami Beach",
    "support.title": "Email us a photo.",
    "support.sub": "For penthouses, custom layouts, or buildings that need a quick quote review. Send photos for a faster quote.",
    "support.copy": "Copy email",
    "support.close": "Close",
    "sched.title": "Choose your appointment",
    "sched.loading": "Loading available times…",
    "sched.none": "No open times in the next two weeks. Email us and we'll place you.",
    "sched.confirmTitle": "Confirm your appointment",
    "sched.namePlaceholder": "Your name",
    "sched.phonePlaceholder": "Phone",
    "sched.emailPlaceholder": "Email",
    "sched.unitPlaceholder": "Full unit / apt number",
    "sched.notesPlaceholder": "Notes or access instructions (optional)",
    "sched.signNote": "By confirming you reserve this time. No charge today.",
    "sched.reserve": "Confirm & Reserve",
    "sched.reserving": "Reserving…",
    "sched.back": "Back to times",
    "sched.retry": "Try again",
    "sched.afterHoursNote": "☾ Evening appointment, by arrangement.",
    "sched.successTitle": "You're booked",
    "sched.successBody": "We'll confirm your appointment details shortly, and we'll send arrival updates closer to your service time.",
    "sched.successConfirm": "We'll confirm your appointment details shortly.",
    "sched.takenMsg": "That time was just taken. Here are fresh times.",
    "sched.closedMsg": "That time just closed. Here are the latest open times.",
    "sched.errorMsg": "Could not reserve. Please try again, or email us.",
    "sched.emailBooking": "Email my booking to info@preppyservices.com",
    "sched.close": "Close",
  },
  es: {
    "brand.title": "Preppy Services",
    "brand.subtitle": "Limpieza de Cristal de Balcón",
    "preparedFor": "Preparado para",
    "service.label": "Servicio",
    "service.glass.title": "Cristal de Balcón",
    "service.glass.sub": "Detallado",
    "service.custom.title": "Trabajo a Medida",
    "service.custom.sub": "Fotos | Chat",
    "badge.glass": "Detallado de Cristal de Balcón",
    "badge.custom": "Trabajo a medida, cotización directa",
    "selectResidence": "Seleccione Residencia",
    "building.change": "Cambiar edificio",
    "search.placeholder": "Busque su edificio.",
    "search.footer": "{count} residencias · Escriba para filtrar",
    "unit.labelWithUnit": "Unidad {unit}, línea",
    "unit.label": "Seleccionar Unidad / Línea",
    "unit.chooseLine": "Elegir línea",
    "unit.pending": "Comparta su unidad para una cotización",
    "unit.autoDetectedLast2": "Línea {line} detectada de la unidad {unit}, toque para cambiar",
    "unit.autoDetectedExact": "Unidad {unit} coincidente · Línea {line}",
    "services.header": "Servicios",
    "glass.complete": "Detallado Completo de Cristal y Marco del Balcón",
    "glass.exterior": "Exterior",
    "glass.included": "Incluido",
    "glass.interior": "Cristal interior (correderas y ventanas)",
    "glass.addon": "Complemento",
    "glass.selectUnitFirst": "Seleccione unidad primero",
    "custom.header": "Cuéntenos qué necesita",
    "custom.placeholder": "Describa el trabajo, las habitaciones, las superficies, el estado y las fechas. Las fotos son bienvenidas por mensaje.",
    "custom.tappingSend": "El correo se abre con su edificio y unidad ya completados.",
    "price.directQuote": "Cotización directa",
    "price.directHeadline": "Envíenos los detalles, y le respondemos con una cotización personalizada.",
    "price.directSub": "Fotos, plano, alcance, lo que tenga.",
    "price.residenceFinalizing": "Confirmamos el precio por línea antes de reservar.",
    "price.textPrivate": "Escríbanos por correo para una cotización privada.",
    "price.selectResidenceFirst": "Seleccione residencia y línea de unidad para ver precios",
    "price.enterUnit": "Ingrese su unidad para ver el precio",
    "price.call": "Llame al 305-414-0305",
    "unit.number": "Unidad",
    "unit.numberPlaceholder": "2809 o PHI10",
    "unmatched.kicker": "Edificio aún no verificado",
    "unmatched.body": "Todavía no tenemos {building} verificado. Preppy puede revisar su unidad manualmente.",
    "unmatched.search": "Busque arriba para encontrar su edificio, o escríbanos por correo para una revisión manual.",
    "unmatched.cta": "Escríbanos por correo para una revisión manual.",
    "price.exterior": "Detallado exterior",
    "price.interiorAddon": "Cristal interior (correderas y ventanas)",
    "price.estimated": "Total estimado",
    "price.nextOpening": "Próximo horario: {label}",
    "slots.inline": "Horarios libres",
    "price.regular": "Regular",
    "price.firstService": "Primer servicio",
    "price.firstServiceNote": OFFER_COPY.es,
    "intro.toggle": "Primer servicio / cliente nuevo",
    "intro.toggle.sub": OFFER_COPY.es,
    "intro.on": "Sí",
    "intro.off": "No",
    "discount.deal": OFFER_COPY.es,
    "discount.offer": "Oferta del boletín de noviembre · Cristal · Pisos · Marcos · Barandal",
    "discount.offerShort": "Cristal · Pisos · Marcos · Barandal",
    "discount.heading": "Seleccione su propiedad y línea para ver el precio",
    "discount.viewFlyer": "Ver el folleto de temporada",
    "discount.hideFlyer": "Ocultar el folleto",
    "flyer.seePrice": "Vea el precio de su unidad abajo ↓",
    "flyer.open": "Abrir el folleto a pantalla completa",
    "flyer.tap": "Toque para ampliar",
    "flyer.close": "Cerrar",
    "flyer.zoomIn": "Acercar",
    "flyer.zoomOut": "Alejar",
    "flyer.reset": "Ajustar",
    "flyer.hint": "Pellizque o toque dos veces para ampliar",
    "cta.sendImessage": "Email",
    "cta.checkAvailability": "Ver Disponibilidad",
    "service.storefront.title": "Storefront",
    "service.storefront.sub": "Plan",
    "cta.pickBuilding": "Elija su edificio para ver los horarios libres.",
    "cta.textSendPhoto": "Email info@preppyservices.com",
    "trust.whiteGlove": "Cuidado fino",
    "trust.whiteGlove.sub": "Servicio",
    "trust.coverage": "Certificado de seguro a petición",
    "trust.coverage.sub": "",
    "trust.sameWeek": "Misma Semana",
    "trust.sameWeek.sub": "Reserva",
    "trust.strip.insured": "Cobertura de $2M Umbrella, Responsabilidad Civil y Compensación Laboral",
    "trust.strip.years": "24 Años Sirviendo Edificios de Lujo y Museos Locales en Miami",
    "trust.strip.coi": "COIs Listos para Su Edificio",
    "footer.region": "Miami · Miami Beach",
    "support.title": "Envíenos una foto por correo.",
    "support.sub": "Para penthouses, diseños a medida o edificios que necesitan una revisión rápida de cotización. Envíe fotos para una cotización más rápida.",
    "support.copy": "Copiar correo",
    "support.close": "Cerrar",
    "sched.title": "Elija su cita",
    "sched.loading": "Cargando horarios disponibles…",
    "sched.none": "No hay horarios en las próximas dos semanas. Escríbanos por correo y lo ubicamos.",
    "sched.confirmTitle": "Confirme su cita",
    "sched.namePlaceholder": "Su nombre",
    "sched.phonePlaceholder": "Teléfono",
    "sched.emailPlaceholder": "Correo",
    "sched.unitPlaceholder": "Unidad / número de apto",
    "sched.notesPlaceholder": "Notas o instrucciones de acceso (opcional)",
    "sched.signNote": "Al confirmar, reserva este horario. Sin cargo hoy.",
    "sched.reserve": "Confirmar y Reservar",
    "sched.reserving": "Reservando…",
    "sched.back": "Volver a horarios",
    "sched.retry": "Reintentar",
    "sched.afterHoursNote": "☾ Cita nocturna, por acuerdo.",
    "sched.successTitle": "Reservado",
    "sched.successBody": "Confirmaremos los detalles de su cita en breve, y le enviaremos avisos de llegada cuando se acerque la fecha de su servicio.",
    "sched.successConfirm": "Confirmaremos los detalles de su cita en breve.",
    "sched.takenMsg": "Ese horario se acaba de ocupar. Aquí hay nuevos horarios.",
    "sched.closedMsg": "Ese horario acaba de cerrar. Aquí están los horarios más recientes.",
    "sched.errorMsg": "No se pudo reservar. Intente de nuevo o escríbanos por correo.",
    "sched.emailBooking": "Enviar mi reserva por correo a info@preppyservices.com",
    "sched.close": "Cerrar",
  },
  fr: {
    "brand.title": "Preppy Services",
    "brand.subtitle": "Nettoyage de Verre de Balcon",
    "preparedFor": "Préparé pour",
    "service.label": "Service",
    "service.glass.title": "Verre de Balcon",
    "service.glass.sub": "Détaillage",
    "service.custom.title": "Travail Sur Mesure",
    "service.custom.sub": "Photos | Chat",
    "badge.glass": "Détaillage du Verre de Balcon",
    "badge.custom": "Travail Sur Mesure — Devis Direct",
    "selectResidence": "Sélectionner la Résidence",
    "building.change": "Changer de bâtiment",
    "search.placeholder": "Cherchez votre bâtiment.",
    "search.footer": "{count} résidences · Tapez pour filtrer",
    "unit.labelWithUnit": "Unité {unit} — Ligne",
    "unit.label": "Sélectionner Unité / Ligne",
    "unit.chooseLine": "Choisir la ligne",
    "unit.pending": "Indiquez votre unité pour un devis",
    "unit.autoDetectedLast2": "Ligne {line} détectée de l'unité {unit} — touchez pour changer",
    "unit.autoDetectedExact": "Unité {unit} correspondante · Ligne {line}",
    "services.header": "Services",
    "glass.complete": "Détaillage Complet du Verre et Cadre de Balcon",
    "glass.exterior": "Extérieur",
    "glass.included": "Inclus",
    "glass.interior": "Verre intérieur (baies coulissantes et fenêtres)",
    "glass.addon": "Option",
    "glass.selectUnitFirst": "Sélectionnez l'unité d'abord",
    "custom.header": "Dites-nous ce dont vous avez besoin",
    "custom.placeholder": "Décrivez le travail — pièces, surfaces, état, délais. Photos bienvenues par message.",
    "custom.tappingSend": "Le courriel s'ouvre avec votre bâtiment et votre unité déjà remplis.",
    "price.directQuote": "Devis direct",
    "price.directHeadline": "Envoyez vos détails — nous répondrons avec un devis sur mesure.",
    "price.directSub": "Photos, plan, portée — tout ce que vous avez.",
    "price.residenceFinalizing": "Nous confirmons le tarif par ligne avant votre réservation.",
    "price.textPrivate": "Envoyez un courriel pour un devis privé.",
    "price.selectResidenceFirst": "Sélectionnez votre résidence et ligne d'unité pour voir les tarifs",
    "price.enterUnit": "Saisissez votre unité pour voir le tarif",
    "price.call": "Appelez le 305-414-0305",
    "unit.number": "Unité",
    "unit.numberPlaceholder": "2809 ou PHI10",
    "unmatched.kicker": "Bâtiment pas encore vérifié",
    "unmatched.body": "Nous n'avons pas encore vérifié {building}. Preppy peut tout de même évaluer votre logement manuellement.",
    "unmatched.search": "Recherchez plus haut pour trouver votre bâtiment, ou envoyez un courriel pour une évaluation manuelle.",
    "unmatched.cta": "Envoyez un courriel pour une évaluation manuelle.",
    "price.exterior": "Détaillage extérieur",
    "price.interiorAddon": "Verre intérieur (baies coulissantes et fenêtres)",
    "price.estimated": "Total estimé",
    "price.nextOpening": "Prochain créneau: {label}",
    "slots.inline": "Horaires libres",
    "price.regular": "Tarif habituel",
    "price.firstService": "Premier service",
    "price.firstServiceNote": OFFER_COPY.fr,
    "intro.toggle": "Premier service / nouveau client",
    "intro.toggle.sub": OFFER_COPY.fr,
    "intro.on": "Oui",
    "intro.off": "Non",
    "discount.deal": OFFER_COPY.fr,
    "discount.offer": "Offre newsletter de novembre · Verre · Sols · Cadres · Garde-corps",
    "discount.offerShort": "Verre · Sols · Cadres · Garde-corps",
    "discount.heading": "Sélectionnez votre propriété et votre ligne pour le prix",
    "discount.viewFlyer": "Voir le flyer des fêtes",
    "discount.hideFlyer": "Masquer le flyer",
    "flyer.seePrice": "Voir le prix de votre unité ci-dessous ↓",
    "flyer.open": "Ouvrir le flyer en plein écran",
    "flyer.tap": "Touchez pour agrandir",
    "flyer.close": "Fermer",
    "flyer.zoomIn": "Zoom avant",
    "flyer.zoomOut": "Zoom arrière",
    "flyer.reset": "Ajuster",
    "flyer.hint": "Pincez ou touchez deux fois pour zoomer",
    "cta.sendImessage": "Email",
    "cta.checkAvailability": "Vérifier la Disponibilité",
    "service.storefront.title": "Storefront",
    "service.storefront.sub": "Plan",
    "cta.pickBuilding": "Choisissez votre bâtiment pour voir les horaires ouverts.",
    "cta.textSendPhoto": "Email info@preppyservices.com",
    "trust.whiteGlove": "Gant Blanc",
    "trust.whiteGlove.sub": "Service",
    "trust.coverage": "Attestation d'assurance sur demande",
    "trust.coverage.sub": "",
    "trust.sameWeek": "Même Semaine",
    "trust.sameWeek.sub": "Réservation",
    "trust.strip.insured": "$2M Umbrella, responsabilité civile et accidents du travail assurés",
    "trust.strip.years": "24 ans au service des immeubles de luxe et des musées locaux de Miami",
    "trust.strip.coi": "COIs prêts pour votre immeuble",
    "footer.region": "Miami · Miami Beach",
    "support.title": "Envoyez une photo par courriel.",
    "support.sub": "Pour les penthouses, agencements sur mesure ou bâtiments nécessitant une révision rapide de devis. Envoyez des photos pour un devis plus rapide.",
    "support.copy": "Copier le courriel",
    "support.close": "Fermer",
    "sched.title": "Choisissez votre rendez-vous",
    "sched.loading": "Chargement des horaires…",
    "sched.none": "Aucun créneau dans les deux prochaines semaines. Envoyez un courriel et nous vous placerons.",
    "sched.confirmTitle": "Confirmez votre rendez-vous",
    "sched.namePlaceholder": "Votre nom",
    "sched.phonePlaceholder": "Téléphone",
    "sched.emailPlaceholder": "E-mail",
    "sched.unitPlaceholder": "Unité / numéro d'appartement",
    "sched.notesPlaceholder": "Notes ou instructions d'accès (facultatif)",
    "sched.signNote": "En confirmant, vous réservez ce créneau. Sans frais aujourd'hui.",
    "sched.reserve": "Confirmer et Réserver",
    "sched.reserving": "Réservation…",
    "sched.back": "Retour aux horaires",
    "sched.retry": "Réessayer",
    "sched.afterHoursNote": "☾ Rendez-vous en soirée, sur arrangement.",
    "sched.successTitle": "C'est réservé",
    "sched.successBody": "Nous confirmerons les détails de votre rendez-vous sous peu, et nous vous enverrons des avis d'arrivée à l'approche de votre service.",
    "sched.successConfirm": "Nous confirmerons les détails de votre rendez-vous sous peu.",
    "sched.takenMsg": "Ce créneau vient d'être pris. Voici de nouveaux horaires.",
    "sched.closedMsg": "Ce créneau vient de fermer. Voici les derniers horaires ouverts.",
    "sched.errorMsg": "Réservation impossible. Réessayez ou envoyez un courriel.",
    "sched.emailBooking": "Envoyer ma réservation par courriel à info@preppyservices.com",
    "sched.close": "Fermer",
  },
};

const TRUST_STRIP_KEYS = ["trust.strip.insured", "trust.strip.years", "trust.strip.coi"] as const;

function translate(key: string, lang: Lang, vars?: Record<string, string | number>): string {
  const tmpl = I18N[lang]?.[key] ?? I18N.en[key] ?? key;
  if (!vars) return tmpl;
  return Object.entries(vars).reduce(
    (s, [k, v]) => s.replace(new RegExp(`\\{${k}\\}`, "g"), String(v)),
    tmpl
  );
}

type TrackData = Record<string, string | number | boolean | null>;

function safeTrack(name: string, data?: TrackData) {
  try {
    const result = track(name, data) as unknown;
    if (result && typeof (result as Promise<unknown>).catch === "function") {
      void (result as Promise<unknown>).catch(() => {});
    }
  } catch {
    // Analytics must never block a booking.
  }
}

function safeQuotePixel(moment: QuotePixelMoment, value: number | null = null) {
  if (typeof window === "undefined") return;
  try {
    emitQuotePixel(
      window,
      process.env.NEXT_PUBLIC_META_PIXEL_ID,
      moment,
      value,
      typeof document === "undefined" ? null : document
    );
  } catch {
    // A pixel must never block a quote.
  }
}

function bookFailureReason(err: unknown): "timeout" | "script-error" | "not-ok" {
  const message = err instanceof Error ? err.message : "";
  switch (message) {
    case "timeout":
      return "timeout";
    case "script-error":
      return "script-error";
    default:
      return "not-ok";
  }
}

function jobberStatusFor(reason: "timeout" | "script-error" | "not-ok"): "timeout" | "error" {
  switch (reason) {
    case "timeout":
      return "timeout";
    case "script-error":
    case "not-ok":
      return "error";
    default: {
      const neverReason: never = reason;
      return neverReason;
    }
  }
}

function notifyJobber(payload: Record<string, unknown>) {
  try {
    const pending = fetch("/api/booking/jobber", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    void pending.catch(() => {});
  } catch {
    // The visitor never sees a sync error.
  }
}

function reportQuoteEvent(
  event: "quote_start" | "booking_confirmed",
  buildingName: string,
  line: string
) {
  try {
    const body: {
      event: "quote_start" | "booking_confirmed";
      ts: string;
      building?: string;
      line?: string;
    } = {
      event,
      ts: new Date().toISOString(),
    };
    const buildingValue = buildingName.trim();
    const lineValue = line.trim();
    if (buildingValue) body.building = buildingValue;
    if (lineValue) body.line = lineValue;
    const pending = fetch("/api/events", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    void pending.catch(() => {});
  } catch {
    // A log failure must not block the booking.
  }
}

type WidgetLineSource = "none" | "url" | PricedSource;

// ── Shared scheduling engine (Apps Script). One calendar: info@preprock.com. ──
// JSONP because Apps Script sends no CORS headers, so a cross-origin fetch response
// is unreadable; a script-tag callback lets the widget READ ok / slot_taken.
function preppyJsonp(url: string, timeoutMs = 12000): Promise<any> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      reject(new Error("no-window"));
      return;
    }
    const cb = "__preppySched_" + Math.random().toString(36).slice(2);
    const sep = url.includes("?") ? "&" : "?";
    const script = document.createElement("script");
    let settled = false;
    const cleanup = () => {
      try {
        delete (window as any)[cb];
      } catch {
        /* ignore */
      }
      if (script.parentNode) script.parentNode.removeChild(script);
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("timeout"));
    }, timeoutMs);
    (window as any)[cb] = (data: any) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve(data);
    };
    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      reject(new Error("script-error"));
    };
    script.src = url + sep + "callback=" + cb + "&_=" + Date.now();
    document.body.appendChild(script);
  });
}

type SchedSlot = { start: string; label: string; afterHours: boolean };

// Group flat slots by day for display. Engine label = "EEE MMM d, h:mm a"
// e.g. "Wed Jun 3, 8:00 AM" -> day "Wed Jun 3", time "8:00 AM".
function groupSchedSlots(slots: SchedSlot[]) {
  const groups: Record<string, (SchedSlot & { time: string })[]> = {};
  for (const s of slots) {
    const parts = String(s.label || "").split(", ");
    const day = parts.length > 1 ? parts.slice(0, -1).join(", ") : s.label;
    const time = parts.length > 1 ? parts[parts.length - 1] : s.label;
    if (!groups[day]) groups[day] = [];
    groups[day].push({ ...s, time });
  }
  return groups;
}

const CALL_PHONE = "305-414-0305";

function CallLabel({ label }: { label: string }) {
  const at = label.indexOf(CALL_PHONE);
  if (at < 0) return label;
  return (
    <>
      {label.slice(0, at)}
      <span className="whitespace-nowrap">{CALL_PHONE}</span>
      {label.slice(at + CALL_PHONE.length)}
    </>
  );
}

export default function PreppyLuxuryWidget() {
  const fadeUp = {
    hidden: { opacity: 0, y: 16 },
    visible: (delay = 0) => ({
      opacity: 1,
      y: 0,
      transition: { duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] },
    }),
  };

  const heroReveal = {
    hidden: { opacity: 0, filter: "blur(8px)", color: "#F5F1EA" },
    visible: (delay = 0) => ({
      opacity: 1,
      filter: "blur(0px)",
      color: "#0D1B24",
      transition: { duration: 1.35, delay, ease: [0.19, 1, 0.22, 1] },
    }),
  };

  const INFO_EMAIL = "info@preppyservices.com";

  const sortLineLabels = (labels: string[]) => {
    const parseLabel = (label: string) => {
      const numMatch = label.match(/^(\d{2,4})(?:-?([A-Z]))?$/);
      if (numMatch) return { g: 0, n: parseInt(numMatch[1], 10), s: numMatch[2] || "" };
      if (/^TH-(\d{2})$/.test(label)) return { g: 1, n: parseInt(label.slice(3), 10), s: "" };
      if (/^PH(\d+)?$/.test(label)) return { g: 2, n: parseInt(label.slice(2) || "0", 10), s: "" };
      if (/^UPH(\d+)$/.test(label)) return { g: 3, n: parseInt(label.slice(3), 10), s: "" };
      if (/^LPH(\d+)$/.test(label)) return { g: 4, n: parseInt(label.slice(3), 10), s: "" };
      return { g: 9, n: 99999, s: label };
    };
    return [...labels].sort((a, b) => {
      const A = parseLabel(a);
      const B = parseLabel(b);
      if (A.g !== B.g) return A.g - B.g;
      if (A.n !== B.n) return A.n - B.n;
      return A.s.localeCompare(B.s);
    });
  };

  const buildings = Object.keys(pricing).sort((a, b) => a.localeCompare(b));

  const initialParams = React.useMemo(() => {
    if (typeof window === "undefined") {
      return {
        building: null as string | null,
        buildingParamRaw: "",
        buildingUnmatched: false,
        line: "",
        lineSource: "none" as WidgetLineSource,
        bandPrice: null as number | null,
        callForQuote: false,
        unit: null as string | null,
        lead: null as string | null,
        name: null as string | null,
        interior: false,
        intro: false,
        service: null as string | null,
        lang: "en" as Lang,
        flyerShow: false,
        flyerNewsletter: false,
        flyerImpliesIntro: false,
        flyerId: "mirrored" as HolidayFlyerId,
        deepLinkLocked: false,
      };
    }

    const p = new URLSearchParams(window.location.search);
    const picked = resolveLandingBuilding(
      buildings,
      window.location.search,
      (name, line) => pricing[name]?.lines[line] !== undefined
    );
    const buildingParamRaw = picked.buildingParamRaw;
    const matchedB = matchCatalogBuilding(buildings, picked.buildingParamRaw);
    // A building param that matches no priced building stays empty. An organic
    // visit also starts empty, so the first catalog building is never assumed.
    const buildingUnmatched = picked.buildingUnmatched;
    const rawLine = p.get("line") || p.get("l") || "";
    let resolvedLine = picked.line;
    let lineSource: WidgetLineSource = resolvedLine ? "url" : "none";
    let bandPrice: number | null = null;
    let callForQuote = false;

    if (!resolvedLine && matchedB && /^ph/i.test(rawLine.trim())) {
      const lineAttempt = resolveUnitQuote(matchedB, rawLine, pricing);
      if (lineAttempt.status === "priced") {
        resolvedLine = lineAttempt.line;
        const catalogHit = pricing[matchedB]?.lines[lineAttempt.line];
        if (catalogHit !== undefined) {
          lineSource = "url";
        } else {
          lineSource = lineAttempt.source;
          bandPrice = lineAttempt.regular;
        }
      }
    }

    const rawUnit = p.get("unit") || p.get("u");
    if (!resolvedLine && matchedB && rawUnit) {
      const attempt = resolveUnitQuote(matchedB, rawUnit, pricing);
      if (attempt.status === "priced") {
        resolvedLine = attempt.line;
        lineSource = attempt.source;
        const catalogHit = pricing[matchedB]?.lines[attempt.line];
        if (attempt.source === "override" || quotesByUnit(pricing[matchedB]) || catalogHit === undefined) {
          bandPrice = attempt.regular;
        }
      } else if (attempt.status === "call" && quotesByUnit(pricing[matchedB])) {
        callForQuote = true;
      }
    }

    const landing = readFlyerLanding(window.location.pathname, p);
    const intP = p.get("interior");

    return {
      building: matchedB,
      buildingParamRaw,
      buildingUnmatched,
      line: resolvedLine,
      lineSource,
      bandPrice,
      callForQuote,
      unit: rawUnit,
      lead: p.get("lead"),
      name: p.get("name"),
      interior: (intP === "1" || intP === "true") && !!resolvedLine,
      intro: isIntroRequest(p, window.location.pathname),
      service: p.get("service"),
      flyerShow: landing.showFlyer,
      flyerNewsletter: landing.newsletter,
      flyerImpliesIntro: landing.impliesIntro,
      flyerId: landing.flyerId,
      deepLinkLocked: resolveDeepLinkLanding(window.location.search, buildings).mode === "locked",
    };
  }, [buildings]);

  const resolvedService: ServiceType = initialParams.service === "custom" ? "custom" : "glass";

  const [serviceType, setServiceType] = React.useState<ServiceType>(resolvedService);
  const [buildingLocked, setBuildingLocked] = React.useState(initialParams.deepLinkLocked);
  // No catalog building is selected until the visitor picks one, or a deep
  // link names one. An unmatched param stays empty.
  const [building, setBuilding] = React.useState<string>(initialParams.building || "");
  const [unmatched, setUnmatched] = React.useState<boolean>(initialParams.buildingUnmatched);
  const [fallbackOpen, setFallbackOpen] = React.useState<boolean>(initialParams.buildingUnmatched);
  const unmatchedName = initialParams.buildingParamRaw.slice(0, 48);
  const [unitLine, setUnitLine] = React.useState<string>(initialParams.line);
  const [lineSource, setLineSource] = React.useState<WidgetLineSource>(initialParams.lineSource);
  const [bandPrice, setBandPrice] = React.useState<number | null>(initialParams.bandPrice);
  const [callForQuote, setCallForQuote] = React.useState(initialParams.callForQuote);
  const [unitDraft, setUnitDraft] = React.useState(initialParams.unit ?? "");
  const { lang } = usePublicLang();
  const [includeInterior, setIncludeInterior] = React.useState<boolean>(initialParams.interior);
  const [introPricing, setIntroPricing] = React.useState<boolean>(initialParams.intro);
  const [flyerPeek, setFlyerPeek] = React.useState(false);
  const showFlyer = initialParams.flyerShow || flyerPeek;
  const flyerAsset = FLYER_ASSETS[initialParams.flyerId];
  const [customDescription, setCustomDescription] = React.useState<string>("");
  const [showSupport, setShowSupport] = React.useState(false);
  const [buildingQuery, setBuildingQuery] = React.useState("");
  const [showBuildingDropdown, setShowBuildingDropdown] = React.useState(false);
  const buildingInputRef = React.useRef<HTMLInputElement>(null);
  const buildingDropdownRef = React.useRef<HTMLDivElement>(null);

  const unitNumber = initialParams.unit;
  const leadId = initialParams.lead;
  const customerName = initialParams.name;
  // First landing with UTM or click ids wins. A later load in this tab that
  // drops the query string still uses the session batch, then a 14 day copy.
  const [batchUtm] = React.useState<UtmParams>(() => {
    if (typeof window === "undefined") return {};
    try {
      let durable: Storage | null = null;
      try {
        durable = window.localStorage;
      } catch {
        durable = null;
      }
      return captureLandingUtm(window.location.search, window.sessionStorage, durable);
    } catch {
      return {};
    }
  });
  // First touch for this browser. A later visit does not replace the lead id
  // or the UTM values captured here.
  const [leadTouch] = React.useState(() => {
    if (typeof window === "undefined") return captureLeadTouch({ search: "", referrer: "", storage: null });
    try {
      let durable: Storage | null = null;
      try {
        durable = window.localStorage;
      } catch {
        durable = null;
      }
      return captureLeadTouch({
        search: window.location.search,
        referrer: document.referrer,
        storage: durable,
      });
    } catch {
      return captureLeadTouch({ search: "", referrer: "", storage: null });
    }
  });

  React.useEffect(() => {
    safeQuotePixel("page_load");
  }, []);

  // Building captured on first render, including a ?b= / ?building= deep link.
  // The line-sync effect must not clear that selection on mount.
  const deepLinkBuildingRef = React.useRef(building);

  const setIntroPricingAndUrl = React.useCallback((on: boolean) => {
    setIntroPricing(on);
    if (typeof window === "undefined") return;
    const next = setIntroSearch(
      new URLSearchParams(window.location.search),
      on,
      initialParams.flyerImpliesIntro
    );
    const qs = next.toString();
    const url = window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
    window.history.replaceState(window.history.state, "", url);
  }, [initialParams.flyerImpliesIntro]);

  // ── Inline residential scheduler — books against the shared /exec engine ──
  // Same calendar (info@preprock.com) and same contract as the commercial page.
  const [schedOpen, setSchedOpen] = React.useState(false);
  const [slotState, setSlotState] = React.useState<"idle" | "loading" | "loaded" | "error">("idle");
  const [slots, setSlots] = React.useState<SchedSlot[]>([]);
  const [chosenSlot, setChosenSlot] = React.useState<{ start: string; label: string } | null>(null);
  const [signer, setSigner] = React.useState<string>((initialParams.name || "").trim());
  const [contactEmail, setContactEmail] = React.useState<string>("");
  const [contactPhone, setContactPhone] = React.useState<string>("");
  const [bookState, setBookState] = React.useState<
    "idle" | "booking" | "done" | "taken" | "closed" | "error"
  >(
    "idle"
  );
  const [confirmedLabel, setConfirmedLabel] = React.useState<string>("");
  const [bookedServices, setBookedServices] = React.useState<string>("");
  const [bookedPrice, setBookedPrice] = React.useState<string>("");
  const trackedAdsBookings = React.useRef(new Set<string>());
  const [fullUnit, setFullUnit] = React.useState<string>((initialParams.unit || "").trim());
  const [notes, setNotes] = React.useState<string>("");
  const [buildingNotifyAck, setBuildingNotifyAck] = React.useState(false);

  const currentBuilding = pricing[building];
  const usesUnitQuote = quotesByUnit(currentBuilding);
  const activeUnit = usesUnitQuote ? unitDraft.trim() || null : unitNumber;
  const hasLines = currentBuilding ? Object.keys(currentBuilding.lines).length > 0 : false;
  const lineOptions = hasLines ? sortLineLabels(Object.keys(currentBuilding.lines)) : [];

  const t = React.useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(key, lang, vars),
    [lang]
  );

  React.useEffect(() => {
    if (!flyerPeek) return;
    document.getElementById("holiday-flyer")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [flyerPeek]);

  React.useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        buildingDropdownRef.current &&
        !buildingDropdownRef.current.contains(e.target as Node) &&
        buildingInputRef.current &&
        !buildingInputRef.current.contains(e.target as Node)
      ) {
        setShowBuildingDropdown(false);
      }
    };

    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const filteredBuildings = React.useMemo(() => {
    const q = buildingQuery.trim().toLowerCase();
    // An empty search stays empty. The catalog is not offered as a default,
    // so the first name (1000 Museum) is never a prefilled suggestion.
    if (!q) return [];
    return buildings.filter((n) => buildingMatchesSearch(n, q));
  }, [buildingQuery, buildings]);
  const searchMiss =
    showBuildingDropdown && buildingQuery.trim().length > 0 && filteredBuildings.length === 0;
  const fallbackProperty = searchMiss
    ? buildingQuery.trim()
    : unmatched && unmatchedName
      ? unmatchedName
      : building;

  React.useEffect(() => {
    if (usesUnitQuote) {
      const unit = unitDraft.trim();
      if (!unit) {
        setUnitLine("");
        setLineSource("none");
        setBandPrice(null);
        setCallForQuote(false);
        return;
      }
      const attempt = resolveUnitQuote(building, unit, pricing);
      if (attempt.status === "priced") {
        setUnitLine(attempt.line);
        setLineSource(attempt.source);
        setBandPrice(attempt.regular);
        setCallForQuote(false);
        return;
      }
      setUnitLine("");
      setLineSource("none");
      setBandPrice(null);
      setCallForQuote(attempt.status === "call");
      return;
    }

    // A typed unit maps the line, so the resident does not have to open the
    // line list. The URL unit still uses the path below.
    const typedUnit = unitDraft.trim();
    const urlUnit = (unitNumber || "").trim();
    if (typedUnit && typedUnit !== urlUnit) {
      const attempt = resolveUnitQuote(building, typedUnit, pricing);
      if (attempt.status === "priced") {
        setUnitLine(attempt.line);
        setLineSource(attempt.source);
        const catalogHit = pricing[building]?.lines[attempt.line];
        setBandPrice(attempt.source === "override" || catalogHit === undefined ? attempt.regular : null);
        setCallForQuote(false);
        return;
      }
    }

    // ?line= is applied as initial state. Clearing it on mount left
    // ?b=Gran%20Paraiso&line=01 with an empty quote. Re-sync only after the
    // resident changes building, or when a unit number can derive a line.
    if (building === deepLinkBuildingRef.current && !unitNumber) return;

    setBandPrice(null);
    setCallForQuote(false);
    setIncludeInterior(false);

    if (unitNumber) {
      const attempt = resolveUnitQuote(building, unitNumber, pricing);
      if (attempt.status === "priced") {
        setUnitLine(attempt.line);
        setLineSource(attempt.source);
        const catalogHit = pricing[building]?.lines[attempt.line];
        setBandPrice(attempt.source === "override" || catalogHit === undefined ? attempt.regular : null);
        return;
      }
    }

    setUnitLine("");
    setLineSource("none");
  }, [building, unitNumber, unitDraft, usesUnitQuote]);

  React.useEffect(() => {
    if (serviceType !== "glass") setIncludeInterior(false);
  }, [serviceType]);

  const catalogPrice =
    !usesUnitQuote && unitLine && currentBuilding && currentBuilding.lines[unitLine] !== undefined
      ? currentBuilding.lines[unitLine]
      : null;
  const regularPrice = usesUnitQuote || lineSource === "override" ? bandPrice : catalogPrice ?? bandPrice;
  const introPrice = regularPrice != null ? firstServicePrice(regularPrice) : null;
  // The 20% first-service rate applies to the balcony and to interior glass.
  const glassIntro = introPricing && serviceType === "glass";
  const chargedPrice = glassIntro && introPrice != null ? introPrice : regularPrice;
  const interiorAddOn =
    regularPrice != null ? lineInteriorQuote(currentBuilding, unitLine, regularPrice, glassIntro) : 0;
  const total =
    chargedPrice != null ? chargedPrice + (includeInterior ? interiorAddOn : 0) : null;
  const quoteLabel =
    total != null
      ? glassIntro
        ? `$${total} · ${t("price.firstService")}`
        : `$${total}`
      : "";

  React.useEffect(() => {
    if (!building) return;
    safeTrack("building_selected", { building });
  }, [building]);

  React.useEffect(() => {
    const next = unitDraft.trim();
    if (!next) return;
    setFullUnit(next);
  }, [unitDraft]);

  React.useEffect(() => {
    if (!building || total == null) return;
    safeTrack("price_shown", { building, line: unitLine || "", intro: glassIntro });
    if (unitLine) safeQuotePixel("price_shown", total);
  }, [building, unitLine, glassIntro, total]);

  const quoteStartKey = React.useRef("");
  React.useEffect(() => {
    if (serviceType !== "glass" || !building || total == null) return;
    const key = `${building}\n${unitLine}`;
    if (quoteStartKey.current === key) return;
    quoteStartKey.current = key;
    reportQuoteEvent("quote_start", building, unitLine);
  }, [serviceType, building, unitLine, total]);

  const unlockBuilding = React.useCallback(() => {
    setBuildingLocked(false);
    setBuildingQuery("");
    setShowBuildingDropdown(false);
  }, []);

  const buildCustomEmailURL = React.useCallback(() => {
    const parts: string[] = ["Hi Preppy."];
    const ctx: string[] = [];
    if (customerName) ctx.push(`this is ${customerName}`);
    if (building) ctx.push(`at ${building}`);
    if (activeUnit) ctx.push(`unit ${activeUnit}`);
    else if (unitLine) ctx.push(`line ${unitLine}`);
    if (ctx.length) parts.push(ctx.join(", ") + ".");
    parts.push(customDescription.trim() || "I'd like a custom quote. Details to follow.");
    const body = parts.join(" ");
    return `mailto:${INFO_EMAIL}?subject=${encodeURIComponent("Custom quote")}&body=${encodeURIComponent(body)}`;
  }, [INFO_EMAIL, customerName, building, activeUnit, unitLine, customDescription]);

  const handleBookingClick = React.useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const record = {
        t: Date.now(),
        lead: leadId,
        name: customerName,
        building,
        line: unitLine,
        unit: activeUnit,
        service: serviceType,
        quote: total,
        intro: glassIntro,
        interior: includeInterior,
        lang,
        ...utmSafeForRecord(batchUtm, [customerName]),
      };
      const existing = JSON.parse(window.localStorage.getItem("preppy_clicks") || "[]");
      existing.push(record);
      window.localStorage.setItem("preppy_clicks", JSON.stringify(existing.slice(-200)));
    } catch {
      // safe to ignore
    }
  }, [leadId, customerName, building, unitLine, activeUnit, serviceType, total, glassIntro, includeInterior, lang, batchUtm]);

  const slotRequest = React.useRef(0);

  const loadSlots = React.useCallback(async (notice?: "closed") => {
    const requestId = slotRequest.current + 1;
    slotRequest.current = requestId;
    setSlotState("loading");
    setSlots([]);
    setChosenSlot(null);
    setBookState(notice === "closed" ? "closed" : "idle");
    try {
      const [data, busyBlocks] = await Promise.all([
        preppyJsonp(SCHEDULER_EXEC_URL + "?mode=availability"),
        loadJobberBusy("/api/availability/busy"),
      ]);
      if (requestId !== slotRequest.current) return;
      if (data && data.ok && Array.isArray(data.slots)) {
        const offered = data.slots as SchedSlot[];
        setSlots(
          busyBlocks
            ? removeBusySlots(offered, busyBlocks, BOOKING_WINDOW_MIN, BUSY_BUFFER_MIN)
            : offered
        );
        setSlotState("loaded");
      } else {
        setSlotState("error");
      }
    } catch {
      if (requestId !== slotRequest.current) return;
      setSlotState("error");
    }
  }, [SCHEDULER_EXEC_URL]);

  const openScheduler = React.useCallback(() => {
    if (!building) return;
    safeTrack("check_availability", { building });
    setSchedOpen(true);
    setBuildingNotifyAck(false);
    setSigner((prev) => prev || customerName || "");
    setFullUnit((prev) => prev || activeUnit || "");
    handleBookingClick();
    if (slotState === "loaded") {
      setBookState("idle");
      setChosenSlot(null);
      return;
    }
    if (slotState === "loading") return;
    loadSlots();
  }, [building, customerName, activeUnit, handleBookingClick, loadSlots, slotState]);

  React.useEffect(() => {
    if (serviceType === "custom") return;
    if (!building || total == null) return;
    if (slotState !== "idle") return;
    void loadSlots();
  }, [serviceType, building, total, slotState, loadSlots]);

  // Required-contact validation before a residential booking is allowed.
  const phoneDigits = contactPhone.replace(/\D/g, "");
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim());
  const canBook =
    !!chosenSlot &&
    signer.trim().length >= 2 &&
    phoneDigits.length >= 10 &&
    emailOk &&
    fullUnit.trim().length >= 1 &&
    buildingNotifyAck;

  const reserveSlot = React.useCallback(async () => {
    if (!chosenSlot || !canBook) return;
    const decision = reserveDecision(building, chosenSlot.start, Date.now());
    switch (decision) {
      case "missing-building":
        setBookState("error");
        return;
      case "closed":
        void loadSlots("closed");
        return;
      case "send":
        break;
      default: {
        const neverDecision: never = decision;
        return neverDecision;
      }
    }
    setBookState("booking");
    const name = signer.trim();
    const unit = fullUnit.trim();
    const note = notes.trim();
    const email = contactEmail.trim();
    const phone = contactPhone.trim();
    // plan and service carry the operational fields the engine stores,
    // including the batch UTM values when this visit came from one.
    const p = buildResidentialBookQuery({
      start: chosenSlot.start,
      building,
      name,
      email,
      phone,
      unitLine,
      unit,
      total,
      glassIntro,
      note,
      serviceType,
      leadId,
      utm: batchUtm,
    });
    const jobberBase = {
      bookingId: null as string | null,
      start: chosenSlot.start,
      slot: chosenSlot.label,
      building,
      line: unitLine,
      unit,
      priceShown: total,
      intro: glassIntro,
      name,
      email,
      phone,
      notes: note,
      utm: batchUtm,
      lead_id: leadTouch.leadId,
      lead_source: leadTouch.utm.utm_source ?? "",
      lead_campaign: leadTouch.utm.utm_campaign ?? "",
      buildingNotifyAck: true,
    };
    safeTrack("booking_submitted");
    try {
      safeQuotePixel("book_sent");
      const res = await preppyJsonp(SCHEDULER_EXEC_URL + "?" + p.toString());
      if (res && res.ok) {
        const bookingId = typeof res.bookingId === "string" ? res.bookingId : "";
        safeTrack("booking_ok", { bookingId });
        reportQuoteEvent("booking_confirmed", building, unitLine);
        notifyJobber({
          ...jobberBase,
          bookingId: bookingId || null,
          status: "ok",
          slot: typeof res.label === "string" && res.label ? res.label : chosenSlot.label,
        });
        setConfirmedLabel(res.label || chosenSlot.label);
        setBookedServices(
          bookedServiceSummary({
            serviceType,
            intro: glassIntro,
            interior: includeInterior,
            labels: {
              exterior: t("price.exterior"),
              firstService: t("price.firstService"),
              interior: t("price.interiorAddon"),
              custom: t("service.custom.title"),
            },
          })
        );
        setBookedPrice(total != null ? `$${total}` : "");
        safeQuotePixel("book_confirmed", total);
        const adsKey = bookingId.trim() || `slot:${chosenSlot.start}`;
        if (!trackedAdsBookings.current.has(adsKey)) {
          trackedAdsBookings.current.add(adsKey);
          trackBookingConversion({ total, bookingId });
        }
        setBookState("done");
      } else if (res && res.reason === "slot_taken") {
        safeTrack("booking_taken");
        setBookState("taken");
        setChosenSlot(null);
        loadSlots();
      } else {
        safeTrack("booking_error", { reason: "not-ok" });
        notifyJobber({ ...jobberBase, status: "error" });
        setBookState("error");
      }
    } catch (err) {
      const reason = bookFailureReason(err);
      safeTrack("booking_error", { reason });
      notifyJobber({ ...jobberBase, status: jobberStatusFor(reason) });
      setBookState("error");
    }
  }, [
    chosenSlot,
    canBook,
    signer,
    fullUnit,
    notes,
    serviceType,
    building,
    unitLine,
    total,
    glassIntro,
    includeInterior,
    t,
    contactEmail,
    contactPhone,
    leadId,
    batchUtm,
    leadTouch,
    loadSlots,
    SCHEDULER_EXEC_URL,
  ]);

  const hasPersonalization = !!(customerName || activeUnit);
  const personalizationLabel = [customerName, activeUnit ? `${t("unit.number")} ${activeUnit}` : null]
    .filter(Boolean)
    .join(" · ");

  const showAutoDetectedHint =
    !!unitLine && lineSource !== "none" && lineSource !== "url";
  const visibleSlots = slots.filter((slot) => isBookableSlot(slot.start, Date.now()));
  const prefetchedOpening =
    serviceType === "glass" && building && total != null && slotState === "loaded"
      ? nextBookableSlot(slots, Date.now())
      : null;
  const nextOpening = prefetchedOpening && prefetchedOpening.label.trim() ? prefetchedOpening : null;
  const inlineSlots =
    serviceType === "glass" && building && total != null && slotState === "loaded"
      ? [...visibleSlots].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).slice(0, 8)
      : [];
  const nameOnFile = (customerName || "").trim().length >= 2;
  const unitFromEntry = unitDraft.trim().length >= 1 || (initialParams.unit || "").trim().length >= 1;
  const bookingMailto = `mailto:${INFO_EMAIL}?subject=${encodeURIComponent("Booking request")}&body=${encodeURIComponent(
    [
      `Slot: ${chosenSlot?.label || ""}`,
      `Building: ${building}`,
      `Line: ${unitLine}`,
      `Unit: ${fullUnit}`,
      `Price shown: ${total != null ? "$" + total : ""}`,
      `Name: ${signer}`,
      `Phone: ${contactPhone}`,
      `Email: ${contactEmail}`,
      `Notes: ${notes}`,
    ].join("\n")
  )}`;

  return (
    <div
      className={`relative min-h-screen overflow-x-clip bg-[#F5F1EA] px-4 text-[#0D1B24] ${
        showFlyer ? "py-3.5 md:py-8" : "py-7 md:py-9"
      }`}
      data-flyer-landing={showFlyer ? "open" : "closed"}
      data-intro-pricing={introPricing ? "on" : "off"}
      data-landing-mode={buildingLocked ? "line" : "landing"}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[360px]"
        style={{
          background:
            "radial-gradient(60% 70% at 50% 0%, rgba(197,165,114,0.14) 0%, rgba(197,165,114,0) 72%)",
        }}
      />

      <div className="relative mx-auto max-w-[460px]">
        {!showFlyer && (
        <div className="mb-6 text-left">
          <motion.div
            initial="hidden"
            animate="visible"
            custom={0.45}
            variants={heroReveal}
            className="leading-none"
          >
            <BrandLockup placement="hero" className="h-16 w-auto md:h-20" />
          </motion.div>

          <motion.div
            initial="hidden"
            animate="visible"
            custom={1.05}
            variants={heroReveal}
            className="mt-2.5 text-[22px] md:text-2xl font-medium tracking-tight text-[#243740]"
          >
            {t("brand.subtitle")}
          </motion.div>
        </div>
        )}

        {hasPersonalization && (
          <motion.div
            initial="hidden"
            animate="visible"
            custom={1.6}
            variants={fadeUp}
            className={`${showFlyer ? "mb-3" : "mb-5"} rounded-2xl border border-[#EAE1D7] bg-white/90 px-4 py-3 text-center shadow-[0_4px_18px_rgba(13,27,36,0.05)]`}
          >
            <div className="text-[11px] uppercase tracking-[0.22em] text-[#5A6972]">
              {t("preparedFor")}
            </div>
            <div className="mt-1 text-[16px] font-medium tracking-tight text-[#0D1B24]">
              {personalizationLabel}
            </div>
          </motion.div>
        )}

        {showFlyer && (
          <HolidayFlyer
            src={flyerAsset.src}
            alt={flyerAsset.alt}
            width={flyerAsset.width}
            height={flyerAsset.height}
            seePriceLabel={t("discount.heading")}
            openLabel={t("flyer.open")}
            tapLabel={t("flyer.tap")}
            closeLabel={t("flyer.close")}
            zoomInLabel={t("flyer.zoomIn")}
            zoomOutLabel={t("flyer.zoomOut")}
            resetLabel={t("flyer.reset")}
            hintLabel={t("flyer.hint")}
          />
        )}

        <div
          id="unit-price"
          className="scroll-mt-3 overflow-hidden rounded-[28px] border border-[#E8E0D6] bg-white shadow-[0_12px_40px_rgba(13,27,36,0.08)]"
        >
          <div className="relative h-2 overflow-hidden">
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(90deg, #A77C3B 0%, #C8A76A 16%, #F2E5BE 32%, #C5A572 50%, #8F6A34 68%, #D8BC85 84%, #A77C3B 100%)",
              }}
            />
            <div className="absolute inset-x-0 bottom-0 h-px bg-white/40" />
          </div>
          <div className="h-px bg-gradient-to-r from-transparent via-[#E7D6AE] to-transparent opacity-90" />

          {introPricing && (
            <div
              className="border-b border-[#C5A572]/35 bg-[#0C1E30] px-4 py-3.5 md:px-5"
              role="status"
              data-discount-banner={initialParams.flyerNewsletter ? "newsletter" : "november"}
            >
              <div className="flex items-start gap-3">
                <img
                  src="/brand/PREPPY-14-navy-square-icon.svg"
                  alt="Preppy Services"
                  width={195}
                  height={194}
                  data-brand-mark="icon"
                  className="h-12 w-12 shrink-0"
                />
                <div className="min-w-0">
                  <div className="inline-flex max-w-full items-center rounded-2xl border border-[#C5A572]/80 bg-[#1A1408] px-3 py-1.5">
                    <span className="text-left text-[13px] font-semibold leading-snug tracking-tight text-[#F2E5BE]">
                      {t("discount.deal")}
                    </span>
                  </div>
                  <p className="mt-2 text-[11px] leading-snug tracking-[0.04em] text-[#E7D6AE]">
                    {initialParams.flyerNewsletter
                      ? t("discount.offer")
                      : t("discount.offerShort")}
                  </p>
                  <p className="mt-1 text-[17px] font-semibold leading-snug tracking-tight text-white">
                    {t("discount.heading")}
                  </p>
                </div>
              </div>
              {!initialParams.flyerShow && !buildingLocked && (
                <button
                  type="button"
                  data-holiday-flyer="toggle"
                  onClick={() => setFlyerPeek((open) => !open)}
                  className="mt-2.5 text-[12px] font-semibold uppercase tracking-[0.16em] text-[#E7D6AE] underline decoration-[#C5A572]/70 underline-offset-4"
                >
                  {flyerPeek ? t("discount.hideFlyer") : t("discount.viewFlyer")}
                </button>
              )}
            </div>
          )}

          <div className="p-5 md:p-6">
            <div className="space-y-5">
              {!buildingLocked && (
                <div className="rounded-2xl border border-[#EAE1D7] bg-[#FCFAF7] px-4 py-3 text-left">
                  <div className="text-[11px] uppercase tracking-[0.22em] text-[#5A6972]">
                    {t(serviceBadgeKey(serviceType))}
                  </div>
                </div>
              )}

              {!buildingLocked && (
              <div data-service-tiles="visible">
                <label className="mb-2 block text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">
                  {t("service.label")}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { id: "glass" as const, label: t("service.glass.title"), sub: t("service.glass.sub") },
                    { id: "custom" as const, label: t("service.custom.title"), sub: t("service.custom.sub") },
                  ]).map((s) => {
                    const active = serviceType === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        data-service-tile={s.id}
                        onClick={() => setServiceType(s.id)}
                        className={`min-h-11 min-w-0 rounded-2xl border px-3 py-3 text-center transition ${
                          active
                            ? "border-[#0F7C82] bg-white shadow-[0_6px_20px_rgba(15,124,130,0.12)]"
                            : "border-[#E6DED4] bg-[#FBFAF8] hover:border-[#D8CEBF]"
                        }`}
                      >
                        <div
                          className={`text-[14px] font-semibold leading-tight tracking-tight ${
                            active ? "text-[#0D1B24]" : "text-[#4A5A64]"
                          }`}
                        >
                          {s.label}
                        </div>
                        <div
                          className={`mt-0.5 text-[10px] uppercase tracking-[0.18em] ${
                            active ? "text-[#0F7C82]" : "text-[#8B9399]"
                          }`}
                        >
                          {s.sub}
                        </div>
                      </button>
                    );
                  })}
                  <a
                    href="/storefront"
                    data-service-tile="storefront"
                    className="col-span-2 flex min-h-11 flex-col items-center justify-center rounded-2xl border border-[#E6DED4] bg-[#FBFAF8] px-3 py-3 text-center transition hover:border-[#D8CEBF]"
                  >
                    <div className="text-[14px] font-semibold tracking-tight text-[#4A5A64]">
                      {t("service.storefront.title")}
                    </div>
                    <div className="mt-0.5 text-[10px] uppercase tracking-[0.18em] text-[#8B9399]">
                      {t("service.storefront.sub")}
                    </div>
                  </a>
                </div>
              </div>
              )}

              {buildingLocked ? (
                <div data-building-lock="locked">
                  <div className="text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">
                    {t("selectResidence")}
                  </div>
                  <div
                    className="mt-2 text-[18px] font-semibold tracking-tight text-[#0D1B24]"
                    data-locked-building={building}
                  >
                    {building}
                  </div>
                  {currentBuilding?.address ? (
                    <div className="mt-1 text-[13px] text-[#5E6C75]" data-building-address={currentBuilding.address}>
                      {currentBuilding.address}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    data-change-building="true"
                    onClick={unlockBuilding}
                    className="mt-1.5 inline-flex min-h-11 items-center text-[13px] font-medium text-[#0F7C82] underline decoration-[#B7D6D4] underline-offset-4"
                  >
                    {t("building.change")}
                  </button>
                </div>
              ) : (
              <div className="relative">
                <label className="mb-2 block text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">
                  {t("selectResidence")}
                </label>
                <input
                  ref={buildingInputRef}
                  type="text"
                  data-residence-search="true"
                  value={showBuildingDropdown ? buildingQuery : building}
                  onChange={(e) => {
                    setBuildingQuery(e.target.value);
                    setShowBuildingDropdown(true);
                  }}
                  onFocus={() => {
                    setBuildingQuery("");
                    setShowBuildingDropdown(true);
                  }}
                  placeholder={t("search.placeholder")}
                  autoComplete="off"
                  className="w-full rounded-2xl border border-[#E6DED4] bg-[#FBFAF8] px-4 py-3 text-[16px] font-medium outline-none transition focus:border-[#0F7C82] focus:bg-white"
                />
                <AnimatePresence>
                  {showBuildingDropdown && filteredBuildings.length > 0 && (
                    <motion.div
                      ref={buildingDropdownRef}
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute z-50 mt-1.5 w-full overflow-hidden rounded-2xl border border-[#E8E0D6] bg-white shadow-[0_16px_40px_rgba(13,27,36,0.14)]"
                    >
                      <div className="max-h-[240px] overflow-y-auto overscroll-contain py-1.5">
                        {filteredBuildings.map((name) => (
                          <button
                            key={name}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setBuilding(name);
                              setUnmatched(false);
                              setBuildingQuery("");
                              setShowBuildingDropdown(false);
                            }}
                            className="flex w-full flex-col items-start px-4 py-2.5 text-left transition hover:bg-[#F7F3EE]"
                          >
                            <span className="text-[15px] font-medium text-[#0D1B24]">{name}</span>
                            {pricing[name]?.address ? (
                              <span className="text-[12px] text-[#5E6C75]">{pricing[name].address}</span>
                            ) : null}
                          </button>
                        ))}
                      </div>
                      {!buildingQuery && (
                        <div className="border-t border-[#F0EBE4] px-4 py-2 text-[11px] uppercase tracking-[0.2em] text-[#9BA6AF]">
                          {t("search.footer", { count: buildings.length })}
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
                {currentBuilding?.address && !showBuildingDropdown && (
                  <div className="mt-2 text-[13px] text-[#5E6C75]" data-building-address={currentBuilding.address}>
                    {currentBuilding.address}
                  </div>
                )}
              </div>
              )}

              <FallbackQuoteForm
                lang={lang}
                open={fallbackOpen || searchMiss}
                onOpen={() => setFallbackOpen(true)}
                prefillProperty={fallbackProperty}
                prefillUnit={unitDraft.trim()}
                utm={utmSafeForRecord(leadTouch.utm, [customerName, contactEmail, contactPhone, unitDraft])}
                leadId={leadTouch.leadId}
                referrerHost={leadTouch.referrerHost}
              />

              <div id="line-picker">
                {!usesUnitQuote && (
                  <>
                    <label className="mb-2 block text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">
                      {t("unit.number")}
                    </label>
                    <input
                      type="text"
                      value={unitDraft}
                      data-unit-entry="true"
                      autoComplete="off"
                      placeholder={t("unit.numberPlaceholder")}
                      onChange={(e) => setUnitDraft(e.target.value)}
                      className="mb-3 w-full rounded-2xl border border-[#E6DED4] bg-[#FBFAF8] px-4 py-3 text-[18px] font-medium outline-none focus:border-[#0F7C82]"
                    />
                  </>
                )}
                <label className="mb-2 block text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">
                  {usesUnitQuote
                    ? t("unit.number")
                    : unitNumber
                      ? t("unit.labelWithUnit", { unit: unitNumber })
                      : t("unit.label")}
                </label>
                {usesUnitQuote ? (
                  <input
                    type="text"
                    value={unitDraft}
                    data-unit-input="true"
                    data-line-picker="unit"
                    placeholder={t("unit.numberPlaceholder")}
                    onChange={(e) => setUnitDraft(e.target.value)}
                    className="w-full rounded-2xl border border-[#E6DED4] bg-[#FBFAF8] px-4 py-3 text-[18px] font-medium outline-none focus:border-[#0F7C82]"
                  />
                ) : (
                  <select
                    data-line-picker="line"
                    className="w-full rounded-2xl border border-[#E6DED4] bg-[#FBFAF8] px-4 py-3 text-[18px] font-medium outline-none focus:border-[#0F7C82]"
                    value={unitLine}
                    onChange={(e) => {
                      const next = e.target.value;
                      setUnitLine(next);
                      const catalogHit = next ? currentBuilding?.lines[next] : undefined;
                      if (catalogHit !== undefined) {
                        setLineSource("url");
                        setBandPrice(null);
                      } else if (next && currentBuilding?.penthouseDefault && /^PH/i.test(next)) {
                        setLineSource("ph-default");
                        setBandPrice(currentBuilding.penthouseDefault.regular);
                      } else {
                        setLineSource(next ? "url" : "none");
                        setBandPrice(null);
                      }
                    }}
                    disabled={!hasLines}
                  >
                    <option value="">{hasLines ? t("unit.chooseLine") : t("unit.pending")}</option>
                    {unitLine && !lineOptions.includes(unitLine) ? (
                      <option value={unitLine}>{unitLine}</option>
                    ) : null}
                    {lineOptions.map((line) => (
                      <option key={line} value={line}>
                        {line}
                      </option>
                    ))}
                  </select>
                )}
                {showAutoDetectedHint && (
                  <div className="mt-2 text-[11px] tracking-[0.02em] text-[#8B9399]">
                    {lineSource === "last2" || lineSource === "floor-band"
                      ? t("unit.autoDetectedLast2", { line: unitLine, unit: activeUnit || "" })
                      : t("unit.autoDetectedExact", { line: unitLine, unit: activeUnit || "" })}
                  </div>
                )}
              </div>

              {serviceType === "glass" ? (
                <div>
                  <div className="mb-2 block text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">
                    {t("services.header")}
                  </div>
                  <div className="rounded-2xl border border-[#ECE5DB] bg-[#FFFEFC] px-4 py-4">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="text-[18px] font-semibold">{t("glass.complete")}</div>
                        <div className="mt-1 text-[12px] uppercase tracking-[0.2em] text-[#6B7880]">
                          {t("glass.exterior")}
                        </div>
                      </div>
                      <div className="pt-1 text-[12px] font-semibold uppercase tracking-[0.18em] text-[#0F7C82]">
                        {t("glass.included")}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => unitLine && setIncludeInterior((v) => !v)}
                    data-interior-addon={regularPrice != null ? interiorAddOn : ""}
                    data-interior-mode={glassIntro ? "intro" : "regular"}
                    aria-pressed={includeInterior}
                    className={`mt-3 w-full rounded-2xl border px-4 py-4 text-left transition ${
                      !unitLine
                        ? "border-[#F0E9E0] bg-[#FBFAF8] opacity-60"
                        : includeInterior
                          ? "border-[#B6D9D8] bg-[#F3FBFB]"
                          : "border-[#ECE5DB] bg-[#FFFEFC]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="text-[18px] font-semibold">{t("glass.interior")}</div>
                        <div className="mt-1 text-[12px] uppercase tracking-[0.2em] text-[#6B7880]">
                          {t("glass.addon")}
                        </div>
                      </div>
                      <div className="pt-1 text-sm font-medium text-[#0F7C82]">
                        {regularPrice != null ? `+ $${interiorAddOn}` : t("glass.selectUnitFirst")}
                      </div>
                    </div>
                  </button>
                </div>
              ) : (
                <div>
                  <div className="mb-2 block text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">
                    {t("custom.header")}
                  </div>
                  <textarea
                    value={customDescription}
                    onChange={(e) => setCustomDescription(e.target.value)}
                    placeholder={t("custom.placeholder")}
                    rows={5}
                    className="w-full resize-none rounded-2xl border border-[#E6DED4] bg-[#FBFAF8] px-4 py-3 text-[15px] leading-relaxed outline-none transition focus:border-[#0F7C82] focus:bg-white"
                  />
                  <div className="mt-2 text-[11px] uppercase tracking-[0.2em] text-[#8B9399]">
                    {t("custom.tappingSend")}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="border-t border-[#EFE7DD] bg-[#FCFAF7] px-5 py-5 md:px-6">
            {serviceType === "custom" ? (
              <div className="rounded-2xl border border-[#ECE3D8] bg-white px-4 py-5 text-center shadow-sm">
                <div className="text-[13px] uppercase tracking-[0.22em] text-[#6B7880]">
                  {t("price.directQuote")}
                </div>
                <div className="mt-2 text-[22px] font-semibold tracking-tight leading-snug">
                  {t("price.directHeadline")}
                </div>
                <div className="mt-2 text-[13px] text-[#5E6C75]">{t("price.directSub")}</div>
              </div>
            ) : (
              <div className="rounded-2xl border border-[#ECE3D8] bg-white px-4 py-4 shadow-sm">
                {serviceType === "glass" && (
                  <button
                    type="button"
                    onClick={() => setIntroPricingAndUrl(!introPricing)}
                    aria-pressed={introPricing}
                    className={`mb-4 flex w-full items-start justify-between gap-4 rounded-2xl border px-4 py-3 text-left transition ${
                      introPricing
                        ? "border-[#B6D9D8] bg-[#F3FBFB]"
                        : "border-[#ECE5DB] bg-[#FFFEFC] hover:border-[#D8CEBF]"
                    }`}
                  >
                    <span>
                      <span className="block text-[15px] font-semibold tracking-tight text-[#0D1B24]">
                        {t("intro.toggle")}
                      </span>
                      <span className="mt-1 block text-[13px] leading-snug text-[#6B7880]">
                        {t("intro.toggle.sub")}
                      </span>
                    </span>
                    <span
                      className={`pt-0.5 text-[12px] font-semibold uppercase tracking-[0.18em] ${
                        introPricing ? "text-[#0F7C82]" : "text-[#8B9399]"
                      }`}
                    >
                      {introPricing ? t("intro.on") : t("intro.off")}
                    </span>
                  </button>
                )}
                {usesUnitQuote && callForQuote ? (
                  <div className="text-left" data-quote-call="true">
                    <a href="tel:+13054140305" className="text-[18px] font-semibold text-[#0F7C82]">
                      <CallLabel label={t("price.call")} />
                    </a>
                  </div>
                ) : usesUnitQuote && regularPrice == null ? (
                  <div className="text-left text-[16px] text-[#5E6C75]">{t("price.enterUnit")}</div>
                ) : building && !hasLines && !usesUnitQuote ? (
                  <div className="text-left">
                    <div className="text-[16px] text-[#5E6C75]">{t("price.residenceFinalizing")}</div>
                    <div className="mt-2 text-[14px] text-[#0F7C82]">{t("price.textPrivate")}</div>
                  </div>
                ) : !unitLine ? (
                  <div className="text-left text-[16px] text-[#5E6C75]">
                    {t("price.selectResidenceFirst")}
                  </div>
                ) : (
                  <div
                    className="space-y-3"
                    data-pricing-mode={glassIntro ? "intro" : "regular"}
                    data-quote-line={unitLine}
                    data-regular-price={regularPrice ?? ""}
                    data-charged-price={chargedPrice ?? ""}
                    data-interior-addon={interiorAddOn}
                    data-quote-amount={total ?? ""}
                    data-quote-unit={activeUnit ?? ""}
                  >
                    {glassIntro ? (
                      <>
                        <div className="flex items-baseline gap-2 text-[15px]">
                          <span className="text-[#5A6972]">{t("price.regular")}</span>
                          <span className="flex-1 translate-y-[-3px] border-b border-dotted border-[#D7CEC2]" />
                          <span className="font-medium text-[#8B9399] line-through">${regularPrice}</span>
                        </div>
                        <div className="flex items-baseline gap-2 text-[15px]">
                          <span className="text-[#0F7C82]">{t("price.firstService")}</span>
                          <span className="flex-1 translate-y-[-3px] border-b border-dotted border-[#D7CEC2]" />
                          <span className="font-semibold text-[#0D1B24]">${chargedPrice}</span>
                        </div>
                      </>
                    ) : (
                      <div className="flex items-baseline gap-2 text-[15px]">
                        <span className="text-[#5A6972]">{t("price.exterior")}</span>
                        <span className="flex-1 translate-y-[-3px] border-b border-dotted border-[#D7CEC2]" />
                        <span className="font-semibold text-[#0D1B24]">${chargedPrice}</span>
                      </div>
                    )}
                    {includeInterior && (
                      <div className="flex items-baseline gap-2 text-[15px]">
                        <span className="text-[#5A6972]">{t("price.interiorAddon")}</span>
                        <span className="flex-1 translate-y-[-3px] border-b border-dotted border-[#D7CEC2]" />
                        <span className="font-semibold text-[#0D1B24]">+ ${interiorAddOn}</span>
                      </div>
                    )}
                    <div className="h-px bg-[#EFE7DD]" />
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] uppercase tracking-[0.22em] text-[#6B7880]">
                        {t("price.estimated")}
                      </span>
                      <motion.span
                        key={total ?? "empty"}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                        className="text-[30px] font-semibold tracking-tight text-[#0D1B24]"
                      >
                        ${total}
                      </motion.span>
                    </div>
                    {glassIntro && (
                      <div className="text-[13px] leading-snug text-[#0F7C82]">
                        {t("price.firstServiceNote")}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {serviceType === "custom" ? (
              <a
                href={buildCustomEmailURL()}
                onClick={handleBookingClick}
                data-homepage-cta="primary"
                className="group relative mt-4 flex min-h-11 w-fit max-w-full items-center justify-start overflow-hidden rounded-full bg-[#103845] px-5 py-3 text-left text-[18px] font-semibold tracking-tight text-white shadow-[0_12px_28px_rgba(16,56,69,0.18)] transition duration-200 hover:bg-[#123F4D]"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3 top-0 h-px opacity-70"
                  style={{ background: "linear-gradient(90deg, transparent, #C5A572, transparent)" }}
                />
                {t("cta.sendImessage")}
              </a>
            ) : (
              <>
                {nextOpening ? (
                  <p data-next-slot={nextOpening.start} className="mt-4 text-left text-[14px] text-[#5E6C75]">
                    {t("price.nextOpening", { label: displayScheduleLabel(nextOpening.label, lang) })}
                  </p>
                ) : null}
                {inlineSlots.length > 0 ? (
                  <div data-open-slots="ready" className="mt-4 space-y-3">
                    <div className="text-left text-[12px] uppercase tracking-[0.18em] text-[#8B9399]">
                      {t("slots.inline")}
                    </div>
                    {Object.entries(groupSchedSlots(inlineSlots)).map(([day, daySlots]) => (
                      <div key={day}>
                        <div className="text-[11px] uppercase tracking-[0.18em] text-[#8B9399]">
                          {displayScheduleLabel(day, lang)}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {daySlots.map((s) => (
                            <button
                              key={s.start}
                              type="button"
                              onClick={() => {
                                if (!isBookableSlot(s.start, Date.now())) return;
                                safeTrack("slot_selected");
                                setSigner((prev) => prev || customerName || "");
                                setFullUnit((prev) => prev || unitDraft.trim() || activeUnit || "");
                                setBookState("idle");
                                setChosenSlot({ start: s.start, label: s.label });
                                setSchedOpen(true);
                              }}
                              className="inline-flex min-h-11 items-center rounded-xl border border-[#E7DED3] px-3 text-[13px] text-[#0D1B24] transition hover:border-[#C5A572]"
                            >
                              {s.time}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={openScheduler}
                  disabled={!building}
                  data-homepage-cta="primary"
                  className="group relative mt-4 flex min-h-11 w-fit max-w-full items-center justify-start overflow-hidden rounded-full bg-[#103845] px-5 py-3 text-left text-[18px] font-semibold tracking-tight text-white shadow-[0_12px_28px_rgba(16,56,69,0.18)] transition duration-200 hover:bg-[#123F4D] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-3 top-0 h-px opacity-70"
                    style={{ background: "linear-gradient(90deg, transparent, #C5A572, transparent)" }}
                  />
                  {t("cta.checkAvailability")}
                </button>
                {!building && (
                  <p className="mt-2 text-left text-[13px] text-[#5E6C75]">{t("cta.pickBuilding")}</p>
                )}
              </>
            )}

            <a
              href="mailto:info@preppyservices.com"
              data-homepage-cta="secondary"
              className="mt-3 flex min-h-11 w-fit max-w-full items-center justify-start gap-2 rounded-full border border-[#D8CEBF] bg-white px-5 py-3 text-left text-[15px] font-medium tracking-tight text-[#0D1B24] transition hover:border-[#C5A572] hover:bg-[#FDFCF9]"
            >
              <span className="text-[#0F7C82]">✉</span>
              {t("cta.textSendPhoto")}
            </a>
          </div>
        </div>

        <div className="mt-5 overflow-hidden rounded-2xl border border-[#E8E0D6] bg-white/80">
          <div className="h-px bg-gradient-to-r from-transparent via-[#C5A572] to-transparent opacity-70" />
          <div className="grid grid-cols-3 divide-x divide-[#EEE7DD] py-4">
            {[
              { key: "whiteGlove", label: t("trust.whiteGlove"), sub: t("trust.whiteGlove.sub") },
              { key: "coverage", label: t("trust.coverage"), sub: t("trust.coverage.sub") },
              { key: "sameWeek", label: t("trust.sameWeek"), sub: t("trust.sameWeek.sub") },
            ].map((item) => (
              <div
                key={item.key}
                className={`min-w-0 py-1 text-center ${item.key === "coverage" ? "px-1" : "px-3"}`}
              >
                <div
                  className={
                    item.key === "coverage"
                      ? "text-balance break-words text-[9px] font-semibold uppercase leading-snug tracking-[0.04em] sm:text-[10px]"
                      : "text-[11px] font-semibold uppercase tracking-[0.18em]"
                  }
                  style={{
                    background: "linear-gradient(135deg, #C5A572 0%, #A8884E 50%, #C5A572 100%)",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }}
                >
                  {item.label}
                </div>
                {item.sub ? (
                  <div className="mt-0.5 text-[10px] uppercase tracking-[0.16em] text-[#8B9399]">
                    {item.sub}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>

        <div className="pt-5 text-center">
          <BrandLockup placement="footer" className="mx-auto h-9 w-auto" />
          <div className="mt-3 text-[11px] uppercase tracking-[0.28em] text-[#9BA6AF]">
            {t("footer.region")}
          </div>
        </div>
      </div>

      <div className="relative mx-auto mt-7 w-full max-w-[28rem] min-[900px]:max-w-[860px]">
        <ul
          data-trust-strip
          className="flex w-full flex-col items-center min-[900px]:flex-row min-[900px]:items-stretch"
        >
          {TRUST_STRIP_KEYS.map((key, index) => (
            <li
              key={key}
              className={`flex w-full min-w-0 flex-col items-center justify-center min-[900px]:flex-1 min-[900px]:px-5 ${
                index > 0 ? "min-[900px]:border-l min-[900px]:border-[#E7DED3]" : ""
              }`}
            >
              {index > 0 ? (
                <span
                  aria-hidden="true"
                  className="py-2.5 text-[13px] leading-none text-[#C5A572] min-[900px]:hidden"
                >
                  ·
                </span>
              ) : null}
              <span
                data-trust-item
                className="block w-full max-w-full text-balance px-1 text-center text-[13px] font-medium leading-relaxed text-[#5E6C75]"
              >
                {t(key)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {showSupport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-sm rounded-[24px] bg-white p-6 shadow-2xl">
            <div
              className="text-3xl tracking-tight text-[#0D1B24]"
              style={{ fontFamily: "var(--font-cormorant), Georgia, serif", fontWeight: 400 }}
            >
              {t("support.title")}
            </div>
            <div className="mt-3 text-[#4E5C64]">{t("support.sub")}</div>
            <a
              href={`mailto:${INFO_EMAIL}`}
              className="mt-5 block rounded-2xl border border-[#E7DED3] bg-[#FAF8F4] px-4 py-3 text-center text-lg font-medium text-[#0D1B24]"
            >
              {INFO_EMAIL}
            </a>
            <div className="mt-5 flex gap-3">
              <button
                className="flex-1 rounded-2xl border border-[#E7DED3] px-4 py-3 font-medium"
                onClick={() => navigator.clipboard.writeText(INFO_EMAIL)}
              >
                {t("support.copy")}
              </button>
              <button
                className="flex-1 rounded-2xl bg-[#103845] px-4 py-3 font-medium text-white"
                onClick={() => setShowSupport(false)}
              >
                {t("support.close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {schedOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-sm rounded-[24px] bg-white p-6 shadow-2xl max-h-[88vh] overflow-y-auto">
            {bookState === "done" ? (
              <div>
                <BuildingAccessCard
                  lang={lang}
                  email={buildingAccessEmail(building)}
                  visit={{
                    building,
                    unit: fullUnit.trim(),
                    date: splitVisitLabel(confirmedLabel).date,
                    time: splitVisitLabel(confirmedLabel).time,
                    residentName: signer.trim(),
                  }}
                />
                <div className="mt-5 text-center">
                <div className="text-[34px] text-[#C5A572]">✓</div>
                <div
                  className="mt-1 text-3xl tracking-tight text-[#0D1B24]"
                  style={{ fontFamily: "var(--font-cormorant), Georgia, serif", fontWeight: 400 }}
                >
                  {t("sched.successTitle")}
                </div>
                <div className="mt-2 text-[15px] font-medium text-[#0D1B24]">
                  {displayScheduleLabel(confirmedLabel, lang)}
                </div>
                <div data-booking-receipt className="mt-3 text-[14px] leading-relaxed text-[#0D1B24]">
                  {bookedServices ? <div data-booked-services>{bookedServices}</div> : null}
                  {bookedPrice ? <div data-booked-price>{bookedPrice}</div> : null}
                  <div className="mt-2">{bookingChangesLine(lang)}</div>
                </div>
                <div className="mt-2 text-[13px] leading-relaxed text-[#5E6C75]">
                  {contactPhone.trim() ? t("sched.successBody") : t("sched.successConfirm")}
                </div>
                <button
                  type="button"
                  className="mt-5 w-full rounded-2xl bg-[#103845] px-4 py-3 font-medium text-white"
                  onClick={() => setSchedOpen(false)}
                >
                  {t("sched.close")}
                </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div
                    className="text-2xl tracking-tight text-[#0D1B24]"
                    style={{ fontFamily: "var(--font-cormorant), Georgia, serif", fontWeight: 400 }}
                  >
                    {t("sched.title")}
                  </div>
                  <button
                    type="button"
                    aria-label={t("sched.close")}
                    className="-mt-1 inline-flex min-h-11 min-w-11 items-center justify-center text-2xl leading-none text-[#9BA6AF] hover:text-[#5A6972]"
                    onClick={() => setSchedOpen(false)}
                  >
                    ×
                  </button>
                </div>

                {(building || activeUnit || total) && (
                  <div className="mt-1 text-[12px] text-[#6B7880]">
                    {[building, activeUnit ? `${t("unit.number")} ${activeUnit}` : "", quoteLabel]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                )}

                {bookState === "taken" && (
                  <div className="mt-3 rounded-xl bg-[#FBF1E7] px-3 py-2 text-[13px] text-[#9A5B2E]">
                    {t("sched.takenMsg")}
                  </div>
                )}
                {bookState === "closed" && (
                  <div className="mt-3 rounded-xl bg-[#FBF1E7] px-3 py-2 text-[13px] text-[#9A5B2E]">
                    {t("sched.closedMsg")}
                  </div>
                )}
                {bookState === "error" && (
                  <div className="mt-3 rounded-xl bg-[#FBE9E9] px-3 py-2 text-[13px] text-[#9A2E2E]">
                    <div>{t("sched.errorMsg")}</div>
                    <a
                      href={bookingMailto}
                      onClick={() => safeTrack("fallback_email_click")}
                      className="mt-2 flex min-h-11 w-full items-center justify-center rounded-xl border border-[#E4C8C8] bg-white px-3 text-center font-medium text-[#9A2E2E]"
                    >
                      {t("sched.emailBooking")}
                    </a>
                  </div>
                )}

                {!chosenSlot ? (
                  <div className="mt-4">
                    {slotState === "loading" && (
                      <div className="py-6 text-center text-[14px] text-[#5E6C75]">
                        {t("sched.loading")}
                      </div>
                    )}
                    {slotState === "error" && (
                      <div className="py-2">
                        <div className="text-[14px] text-[#5E6C75]">{t("sched.errorMsg")}</div>
                        <button
                          type="button"
                          className="mt-3 w-full rounded-2xl border border-[#D8CEBF] px-4 py-3 text-[14px] font-medium"
                          onClick={() => {
                            void loadSlots();
                          }}
                        >
                          {t("sched.retry")}
                        </button>
                      </div>
                    )}
                    {slotState === "loaded" && visibleSlots.length === 0 && (
                      <div className="py-4 text-center text-[14px] leading-relaxed text-[#5E6C75]">
                        {t("sched.none")}
                      </div>
                    )}
                    {slotState === "loaded" && visibleSlots.length > 0 && (
                      <div className="max-h-[46vh] space-y-4 overflow-y-auto pr-1">
                        {Object.entries(groupSchedSlots(visibleSlots)).map(([day, daySlots]) => (
                          <div key={day}>
                            <div className="text-[11px] uppercase tracking-[0.18em] text-[#8B9399]">
                              {displayScheduleLabel(day, lang)}
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {daySlots.map((s) => (
                                <button
                                  key={s.start}
                                  type="button"
                                  onClick={() => {
                                    if (!isBookableSlot(s.start, Date.now())) return;
                                    safeTrack("slot_selected");
                                    setBookState((current) => (current === "closed" ? "idle" : current));
                                    setChosenSlot({ start: s.start, label: s.label });
                                  }}
                                  className={
                                    "inline-flex min-h-11 items-center rounded-xl border px-3 text-[13px] transition " +
                                    (s.afterHours
                                      ? "border-dashed border-[#C5A572] text-[#0D1B24] hover:bg-[#FDFCF9]"
                                      : "border-[#E7DED3] text-[#0D1B24] hover:border-[#C5A572]")
                                  }
                                >
                                  {s.time}
                                  {s.afterHours ? " ☾" : ""}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                        <div className="text-[12px] italic text-[#9BA6AF]">
                          {t("sched.afterHoursNote")}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    className="mt-4 space-y-3"
                    data-booking-form
                    data-confirm-panel="true"
                  >
                    {total != null && (
                      <div
                        data-confirm-price={total}
                        className="text-[30px] font-semibold tracking-tight text-[#0D1B24]"
                      >
                        ${total}
                      </div>
                    )}
                    <div className="text-[11px] uppercase tracking-[0.18em] text-[#8B9399]">
                      {t("sched.confirmTitle")}
                    </div>
                    <div className="rounded-xl bg-[#FAF8F4] px-3 py-2 text-[14px] font-medium text-[#0D1B24]">
                      {displayScheduleLabel(chosenSlot.label, lang)}
                      {building && (
                        <span className="font-normal text-[#6B7880]">
                          {"  ·  "}
                          {building}
                        </span>
                      )}
                    </div>
                    {!nameOnFile && (
                      <input
                        value={signer}
                        onChange={(e) => setSigner(e.target.value)}
                        placeholder={t("sched.namePlaceholder")}
                        autoComplete="name"
                        className="w-full rounded-xl border border-[#E7DED3] px-3 py-2.5 text-[15px] outline-none focus:border-[#C5A572]"
                      />
                    )}
                    <input
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder={t("sched.phonePlaceholder")}
                      className="w-full rounded-xl border border-[#E7DED3] px-3 py-2.5 text-[15px] outline-none focus:border-[#C5A572]"
                    />
                    <input
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      placeholder={t("sched.emailPlaceholder")}
                      className="w-full rounded-xl border border-[#E7DED3] px-3 py-2.5 text-[15px] outline-none focus:border-[#C5A572]"
                    />
                    {!unitFromEntry && (
                      <input
                        value={fullUnit}
                        onChange={(e) => setFullUnit(e.target.value)}
                        inputMode="text"
                        placeholder={t("sched.unitPlaceholder")}
                        className="w-full rounded-xl border border-[#E7DED3] px-3 py-2.5 text-[15px] outline-none focus:border-[#C5A572]"
                      />
                    )}
                    <textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      rows={2}
                      placeholder={t("sched.notesPlaceholder")}
                      className="w-full resize-none rounded-xl border border-[#E7DED3] px-3 py-2.5 text-[15px] outline-none focus:border-[#C5A572]"
                    />
                    <div className="text-[12px] leading-relaxed text-[#8B9399]">
                      {t("sched.signNote")}
                    </div>
                    <label
                      data-building-notify
                      htmlFor="building-notify-ack"
                      className="flex min-h-11 items-center gap-3 text-left text-[14px] leading-snug text-[#0D1B24]"
                    >
                      <input
                        id="building-notify-ack"
                        type="checkbox"
                        required
                        checked={buildingNotifyAck}
                        onChange={(event) => setBuildingNotifyAck(event.target.checked)}
                        className="h-11 w-11 shrink-0 accent-[#103845]"
                      />
                      <span>{BUILDING_ACCESS_COPY[lang].notify}</span>
                    </label>
                    <button
                      type="button"
                      disabled={bookState === "booking" || !canBook}
                      onClick={reserveSlot}
                      className="w-full rounded-2xl bg-[#103845] px-5 py-3.5 text-[16px] font-semibold text-white transition hover:bg-[#123F4D] disabled:opacity-50"
                    >
                      {bookState === "booking" ? t("sched.reserving") : t("sched.reserve")}
                    </button>
                    <button
                      type="button"
                      className="w-full rounded-2xl border border-[#D8CEBF] px-5 py-3 text-[14px] font-medium"
                      onClick={() => {
                        setChosenSlot(null);
                        setBookState("idle");
                      }}
                    >
                      {t("sched.back")}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}