"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import type { UtmParams } from "../lib/batchUtm";
import {
  FALLBACK_CADENCES,
  FALLBACK_MAX_PHOTO_BYTES,
  FALLBACK_MAX_PHOTOS,
  FALLBACK_PHONE_TEL,
  FALLBACK_SERVICE_TYPES,
  fallbackContactKind,
  fallbackCopy,
  fallbackPhotoFilename,
  isFallbackPhotoMime,
  type FallbackCadence,
  type FallbackCopy,
  type FallbackPhotoMime,
  type FallbackService,
} from "../lib/fallbackQuoteCopy";
import type { PublicLang } from "../lib/publicLang";

type ClientReason = "property" | "contact" | "service" | "cadence" | "photos" | "save" | "rate";

type FallbackQuoteFormProps = {
  lang: PublicLang;
  open: boolean;
  onOpen: () => void;
  prefillProperty: string;
  prefillUnit: string;
  utm: UtmParams;
  leadId?: string | null;
  referrerHost?: string | null;
};

function errorText(reason: ClientReason, copy: FallbackCopy): string {
  switch (reason) {
    case "property":
      return copy.errProperty;
    case "contact":
      return copy.errContact;
    case "service":
      return copy.errService;
    case "cadence":
      return copy.errCadence;
    case "photos":
      return copy.errPhotos;
    case "save":
      return copy.errSave;
    case "rate":
      return copy.errRate;
    default: {
      const neverReason: never = reason;
      return neverReason;
    }
  }
}

function mimeForFile(file: File): FallbackPhotoMime | null {
  const raw = file.type.toLowerCase() === "image/jpg" ? "image/jpeg" : file.type.toLowerCase();
  if (isFallbackPhotoMime(raw)) return raw;
  const name = file.name.toLowerCase();
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".heif")) return "image/heif";
  if (name.endsWith(".heic")) return "image/heic";
  return null;
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export default function FallbackQuoteForm({
  lang,
  open,
  onOpen,
  prefillProperty,
  prefillUnit,
  utm,
  leadId = null,
  referrerHost = null,
}: FallbackQuoteFormProps) {
  const copy = fallbackCopy(lang);
  const [service, setService] = useState<FallbackService | "">("");
  const [property, setProperty] = useState(prefillProperty.trim().slice(0, 200));
  const [unit, setUnit] = useState(prefillUnit.trim().slice(0, 40));
  const [cadence, setCadence] = useState<FallbackCadence | "">("");
  const [contact, setContact] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [website, setWebsite] = useState("");
  const [available, setAvailable] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<"editing" | "saving" | "saved">("editing");
  const [error, setError] = useState<ClientReason | null>(null);
  const [photoNote, setPhotoNote] = useState(false);
  const propertyTouched = useRef(false);
  const unitTouched = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/quote-request")
      .then((response) => response.json())
      .then((data: { available?: boolean }) => {
        if (!cancelled) setAvailable(data.available !== false);
      })
      .catch(() => {
        if (!cancelled) setAvailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (propertyTouched.current) return;
    const next = prefillProperty.trim().slice(0, 200);
    if (!next) return;
    setProperty(next);
  }, [prefillProperty]);

  useEffect(() => {
    if (unitTouched.current) return;
    const next = prefillUnit.trim().slice(0, 40);
    if (!next) return;
    setUnit(next);
  }, [prefillUnit]);

  async function uploadAll(requestId: string, pending: File[]) {
    let failed = false;
    for (const file of pending) {
      const mime = mimeForFile(file);
      if (!mime) {
        failed = true;
        continue;
      }
      try {
        const meta = await fetch("/api/quote-request/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId,
            filename: fallbackPhotoFilename(file.name, mime),
            mime,
            size: file.size,
          }),
          signal: AbortSignal.timeout(20000),
        });
        const data = (await meta.json().catch(() => null)) as {
          ok?: boolean;
          uploadUrl?: string;
          token?: string;
        } | null;
        if (!meta.ok || !data?.ok || !data.uploadUrl || !isHttpsUrl(data.uploadUrl)) {
          failed = true;
          continue;
        }
        const headers: Record<string, string> = { "Content-Type": mime };
        if (data.token) headers.Authorization = `Bearer ${data.token}`;
        const put = await fetch(data.uploadUrl, {
          method: "PUT",
          headers,
          body: file,
          signal: AbortSignal.timeout(20000),
        });
        if (!put.ok) failed = true;
      } catch {
        failed = true;
      }
    }
    if (failed) {
      try {
        await fetch("/api/quote-request/photo-status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId }),
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        // The saved confirmation stays either way.
      }
      setPhotoNote(true);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase !== "editing") return;
    if (!service) {
      setError("service");
      return;
    }
    if (!property.trim()) {
      setError("property");
      return;
    }
    if (!cadence) {
      setError("cadence");
      return;
    }
    if (!fallbackContactKind(contact)) {
      setError("contact");
      return;
    }
    if (files.length > FALLBACK_MAX_PHOTOS || files.some((file) => file.size > FALLBACK_MAX_PHOTO_BYTES || !mimeForFile(file))) {
      setError("photos");
      return;
    }
    setError(null);
    setPhase("saving");
    const pending = files.slice();
    try {
      const response = await fetch("/api/quote-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          service_type: service,
          property_name_or_address: property.trim(),
          unit_number: unit.trim(),
          cadence,
          contact_value: contact.trim(),
          has_photos: pending.length > 0,
          website,
          lang,
          source_path: window.location.pathname,
          utm,
          gclid: utm.gclid ?? "",
          fbclid: utm.fbclid ?? "",
          utm_source: utm.utm_source ?? "",
          utm_medium: utm.utm_medium ?? "",
          utm_campaign: utm.utm_campaign ?? "",
          utm_content: utm.utm_content ?? "",
          utm_term: utm.utm_term ?? "",
          ...(leadId ? { lead_id: leadId } : {}),
          ...(referrerHost ? { referrer_host: referrerHost } : {}),
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; id?: string; reason?: string } | null;
      if (response.status === 503 && data?.reason === "storage_unconfigured") {
        setAvailable(false);
        setPhase("editing");
        return;
      }
      if (response.status === 429) {
        setPhase("editing");
        setError("rate");
        return;
      }
      if (!response.ok || !data?.ok || typeof data.id !== "string") {
        setPhase("editing");
        setError("save");
        return;
      }
      setPhase("saved");
      if (pending.length) void uploadAll(data.id, pending);
    } catch {
      setPhase("editing");
      setError("save");
    }
  }

  function onPhotos(event: ChangeEvent<HTMLInputElement>) {
    setFiles(event.target.files ? Array.from(event.target.files) : []);
  }

  const pillClass = (active: boolean) =>
    `min-h-11 rounded-full border px-3 py-2 text-left text-[13px] font-medium leading-tight transition ${
      active
        ? "border-[#0F7C82] bg-white text-[#0D1B24] shadow-[0_6px_20px_rgba(15,124,130,0.12)]"
        : "border-[#E6DED4] bg-[#FBFAF8] text-[#4A5A64] hover:border-[#D8CEBF]"
    }`;

  if (available !== true) {
    if (available === false) {
      return (
        <p data-fallback-unavailable="true" className="text-[15px] font-medium leading-relaxed text-[#0D1B24]">
          <a href={FALLBACK_PHONE_TEL} className="underline decoration-[#B7D6D4] underline-offset-4">
            {copy.unavailable}
          </a>
        </p>
      );
    }
    return <div data-fallback-quote="pending" />;
  }

  return (
    <div data-fallback-quote="true">
      <button
        type="button"
        data-fallback-quote-trigger="true"
        aria-expanded={open}
        onClick={onOpen}
        className="w-full rounded-2xl border border-[#E7D2A8] bg-[#FBF6EC] px-4 py-3 text-left text-[14px] font-medium leading-snug text-[#0D1B24] transition hover:border-[#C5A572]"
      >
        {copy.trigger}
      </button>
      {open ? (
        <form data-fallback-quote-form="true" noValidate onSubmit={onSubmit} className="mt-3 rounded-2xl border border-[#E7D2A8] bg-[#FBF6EC] px-4 py-4">
          {phase === "saved" ? (
            <div>
              <p data-fallback-confirmation="true" role="status" className="text-[15px] leading-relaxed text-[#0D1B24]">
                {copy.confirmation}
              </p>
              {photoNote ? (
                <p data-fallback-photo-note="true" className="mt-3 text-[13px] leading-relaxed text-[#5E6C75]">
                  {copy.photoNote}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              <label className="sr-only" aria-hidden="true">
                Website
                <input
                  name="website"
                  value={website}
                  tabIndex={-1}
                  autoComplete="off"
                  onChange={(event) => setWebsite(event.target.value)}
                />
              </label>
              <div className="text-[15px] font-semibold text-[#0D1B24]">{copy.title}</div>
              <fieldset>
                <legend className="mb-2 text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">{copy.serviceLabel}</legend>
                <div className="flex flex-wrap gap-2">
                  {FALLBACK_SERVICE_TYPES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      data-fallback-service={item}
                      aria-pressed={service === item}
                      onClick={() => setService(item)}
                      className={pillClass(service === item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="block">
                <span className="mb-2 block text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">{copy.propertyLabel}</span>
                <input
                  id="fallback-property"
                  data-fallback-property="true"
                  value={property}
                  maxLength={200}
                  autoComplete="street-address"
                  placeholder={copy.propertyPlaceholder}
                  onChange={(event) => {
                    propertyTouched.current = true;
                    setProperty(event.target.value);
                  }}
                  className="w-full rounded-2xl border border-[#E6DED4] bg-white px-4 py-3 text-[16px] font-medium outline-none focus:border-[#0F7C82]"
                />
              </label>
              <label className="block">
                <span className="mb-2 block text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">{copy.unitLabel}</span>
                <input
                  data-fallback-unit="true"
                  value={unit}
                  maxLength={40}
                  autoComplete="off"
                  onChange={(event) => {
                    unitTouched.current = true;
                    setUnit(event.target.value);
                  }}
                  className="w-full rounded-2xl border border-[#E6DED4] bg-white px-4 py-3 text-[16px] font-medium outline-none focus:border-[#0F7C82]"
                />
              </label>
              <fieldset>
                <legend className="mb-2 text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">{copy.cadenceLabel}</legend>
                <div className="flex flex-wrap gap-2">
                  {FALLBACK_CADENCES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      data-fallback-cadence={item}
                      aria-pressed={cadence === item}
                      onClick={() => setCadence(item)}
                      className={pillClass(cadence === item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="block">
                <span className="mb-2 block text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">{copy.contactLabel}</span>
                <input
                  data-fallback-contact="true"
                  value={contact}
                  inputMode="email"
                  autoComplete="tel"
                  maxLength={160}
                  placeholder={copy.contactPlaceholder}
                  onChange={(event) => setContact(event.target.value)}
                  className="w-full rounded-2xl border border-[#E6DED4] bg-white px-4 py-3 text-[16px] font-medium outline-none focus:border-[#0F7C82]"
                />
              </label>
              <label className="block">
                <span className="mb-2 block text-[12px] uppercase tracking-[0.22em] text-[#5A6972]">{copy.photosLabel}</span>
                <input
                  data-fallback-photos="true"
                  type="file"
                  accept="image/*,image/heic,image/heif,.heic,.heif"
                  multiple
                  onChange={onPhotos}
                  className="block w-full text-[13px] text-[#4A5A64] file:mr-3 file:rounded-full file:border file:border-[#E6DED4] file:bg-white file:px-3 file:py-2 file:text-[13px] file:font-medium file:text-[#0D1B24]"
                />
                <span className="mt-1 block text-[12px] text-[#8B9399]">{copy.photosHint}</span>
              </label>
              {error ? (
                <p role="alert" className="text-[13px] leading-relaxed text-[#8A4B2F]">
                  {errorText(error, copy)}
                </p>
              ) : null}
              <button
                type="submit"
                data-fallback-submit="true"
                disabled={phase === "saving"}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-2xl bg-[#0F7C82] px-5 py-3 text-[15px] font-semibold text-white transition disabled:opacity-60"
              >
                {phase === "saving" ? copy.submitting : copy.submit}
              </button>
            </div>
          )}
        </form>
      ) : null}
    </div>
  );
}
