"use client";

import { track } from "@vercel/analytics";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { usePublicLang } from "./LanguageProvider";
import type { UtmParams } from "../lib/batchUtm";
import { displayScheduleLabel } from "../lib/scheduleLabel";
import { loadJobberBusy } from "../lib/jobberBusyClient";
import { BOOKING_WINDOW_MIN, BUSY_BUFFER_MIN, removeBusySlots } from "../lib/jobberBusy";
import { bookFailureReason, preppyJsonp } from "../lib/preppyJsonp";
import { SCHEDULER_EXEC_URL } from "../lib/schedulerExec";
import {
  buildStorefrontBookQuery,
  isStorefrontEmail,
  isStorefrontPhone,
  storefrontMailto,
  type StorefrontBookInput,
} from "../lib/storefrontBooking";
import {
  STOREFRONT_TIER_LIST,
  storefrontCardName,
  storefrontCardPriceLabel,
  storefrontFormProblems,
  storefrontReserveLabel,
  storefrontTierById,
  storefrontTierDetail,
  storefrontUi,
  type StorefrontTierId,
} from "../lib/storefrontCopy";
import {
  STOREFRONT_BUSINESS_TYPES,
  businessTypeDisplay,
  businessTypeLabel,
  storefrontText,
  type StorefrontBusinessType,
  type StorefrontPrefill,
} from "../lib/storefrontPrefill";
import {
  isStorefrontSlot,
  splitStorefrontSlotWindow,
  storefrontSlotsFromAvailability,
  type StorefrontSlot,
} from "../lib/slotRules";

type TrackData = Record<string, string | number | boolean | null>;
type Phase = "form" | "done";

function groupStorefrontDays(list: StorefrontSlot[]) {
  const rows: { day: string; slots: StorefrontSlot[] }[] = [];
  for (const slot of list) {
    const last = rows[rows.length-1];
    if (!last || last.day !== slot.day) rows.push({ day: slot.day, slots: [slot] });
    else last.slots.push(slot);
  }
  return rows;
}

function SlotDays({
  groups,
  chosenStart,
  onChoose,
  lang,
}: {
  groups: { day: string; slots: StorefrontSlot[] }[];
  chosenStart: string | null;
  onChoose: (slot: StorefrontSlot) => void;
  lang: "en" | "es" | "fr";
}) {
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.day}>
          <p className="text-base font-medium text-[#5A6972]">{displayScheduleLabel(group.day, lang)}</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {group.slots.map((slot) => {
              const selected = chosenStart === slot.start;
              return (
                <button
                  key={slot.start}
                  type="button"
                  data-slot-start={slot.start}
                  aria-pressed={selected}
                  onClick={() => onChoose(slot)}
                  className={`min-h-11 rounded-xl border px-3 text-base font-medium ${
                    selected
                      ? "border-[#0F7C82] bg-[#0F7C82] text-white"
                      : "border-[#E7DED3] bg-[#FBFAF8] text-[#0D1B24]"
                  }`}
                >
                  {slot.time}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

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

function Field({
  label,
  value,
  onChange,
  type,
  autoComplete,
  inputMode,
  maxLength,
  name,
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "email" | "tel";
  autoComplete: string;
  inputMode?: "text" | "email" | "tel";
  maxLength?: number;
  name: string;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-base text-[#5A6972]">{label}</span>
      <input
        name={name}
        type={type ?? "text"}
        inputMode={inputMode}
        autoComplete={autoComplete}
        maxLength={maxLength}
        required={required}
        aria-required={required || undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 w-full max-w-full rounded-2xl border border-[#E6DED4] bg-[#FBFAF8] px-4 py-3 text-base text-[#0D1B24] outline-none focus:border-[#0F7C82] focus:bg-white"
      />
    </label>
  );
}

function TierPrice({
  onDark,
  centered = false,
  priceLabel,
  visits,
}: {
  onDark: boolean;
  centered?: boolean;
  priceLabel: string;
  visits: string;
}) {
  return (
    <div className={`mt-3 ${centered ? "text-center" : ""}`}>
      <span data-storefront-price className="block text-[32px] font-semibold leading-none">
        {priceLabel}
      </span>
      <span
        data-storefront-visits
        className={`mt-2 inline-block max-w-full rounded-2xl px-3 py-2 text-lg font-bold leading-snug ${
          onDark ? "bg-white text-[#0B5E63]" : "bg-[#103845] text-white"
        }`}
      >
        {visits}
      </span>
    </div>
  );
}

function scrollToStorefrontForm() {
  const form = document.getElementById("storefront-booking");
  if (!form) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  form.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  if (form instanceof HTMLElement) form.focus({ preventScroll: true });
}

export default function StorefrontBooking({
  prefill,
  utm,
}: {
  prefill: StorefrontPrefill;
  utm: UtmParams;
}) {
  const { lang } = usePublicLang();
  const STOREFRONT_COPY = storefrontUi(lang);
  const [businessType, setBusinessType] = useState<StorefrontBusinessType | "">(prefill.businessType);
  const [detailsOpen, setDetailsOpen] = useState(prefill.businessType !== "");
  const [tierId, setTierId] = useState<StorefrontTierId | "">(prefill.size);
  const [yourName, setYourName] = useState("");
  const [businessName, setBusinessName] = useState(prefill.business);
  const [address, setAddress] = useState(prefill.address);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [slotState, setSlotState] = useState<"loading" | "loaded" | "error">("loading");
  const [slots, setSlots] = useState<StorefrontSlot[]>([]);
  const [slotNowMs, setSlotNowMs] = useState<number | null>(null);
  const [showLaterTimes, setShowLaterTimes] = useState(false);
  const [chosen, setChosen] = useState<StorefrontSlot | null>(null);
  const [phase, setPhase] = useState<Phase>("form");
  const [sending, setSending] = useState(false);
  const [showError, setShowError] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [failedInput, setFailedInput] = useState<StorefrontBookInput | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (document.getElementById("preppy-cormorant")) return;
    const link = document.createElement("link");
    link.id = "preppy-cormorant";
    link.rel = "stylesheet";
    link.href =
      "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;0,600;1,300;1,400&display=swap";
    document.head.appendChild(link);
  }, []);

  const loadSlots = useCallback(async () => {
    setSlotState("loading");
    setSlots([]);
    setChosen(null);
    setShowLaterTimes(false);
    try {
      const nowMs = Date.now();
      const [data, busyBlocks] = await Promise.all([
        preppyJsonp(SCHEDULER_EXEC_URL + "?mode=availability"),
        loadJobberBusy("/api/availability/busy"),
      ]);
      const read = storefrontSlotsFromAvailability(data, nowMs);
      if (read.state === "error") {
        setSlotNowMs(null);
        setSlotState("error");
        return;
      }
      setSlotNowMs(nowMs);
      setSlots(
        busyBlocks
          ? removeBusySlots(read.slots, busyBlocks, BOOKING_WINDOW_MIN, BUSY_BUFFER_MIN)
          : read.slots
      );
      setSlotState("loaded");
    } catch {
      setSlotState("error");
    }
  }, []);

  useEffect(() => {
    safeTrack("storefront_view");
    void loadSlots();
  }, [loadSlots]);

  const slotWindow = useMemo(
    () => (slotNowMs == null ? { visible: slots, later: [] as StorefrontSlot[] } : splitStorefrontSlotWindow(slots, slotNowMs)),
    [slots, slotNowMs]
  );
  const groups = useMemo(() => groupStorefrontDays(slotWindow.visible), [slotWindow.visible]);
  const laterGroups = useMemo(() => groupStorefrontDays(slotWindow.later), [slotWindow.later]);

  const formProblems = storefrontFormProblems(
    {
      tierId,
      hasSlot: Boolean(chosen),
      name: yourName,
      business: businessName,
      address,
      email,
      phone,
    },
    lang
  );

  const draft = (): StorefrontBookInput | null => {
    if (formProblems.length > 0 || !chosen || !tierId) return null;
    if (!isStorefrontEmail(email) || !isStorefrontPhone(phone)) return null;
    return {
      start: chosen.start,
      slotLabel: chosen.label,
      business: storefrontText(businessName),
      businessType: businessTypeLabel(businessType),
      address: storefrontText(address),
      name: storefrontText(yourName),
      email: email.trim(),
      phone: phone.trim(),
      tierId,
      utm,
    };
  };

  const problems = attempted ? formProblems : [];
  const fallback = draft() ?? failedInput;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    setShowError(false);
    const input = draft();
    if (!input || !chosen) return;
    if (!isStorefrontSlot(input.start, Date.now())) {
      setFailedInput(input);
      setChosen(null);
      setShowError(true);
      safeTrack("storefront_error", { reason: "not-ok" });
      void loadSlots();
      return;
    }
    setSending(true);
    safeTrack("storefront_submit");
    try {
      const res = (await preppyJsonp(
        `${SCHEDULER_EXEC_URL}?${buildStorefrontBookQuery(input).toString()}`
      )) as { ok?: boolean } | null;
      if (res && res.ok) {
        safeTrack("storefront_success");
        setPhase("done");
      } else {
        setFailedInput(input);
        safeTrack("storefront_error", { reason: "not-ok" });
        setShowError(true);
      }
    } catch (err) {
      const reason = bookFailureReason(err);
      setFailedInput(input);
      safeTrack("storefront_error", { reason });
      setShowError(true);
    } finally {
      setSending(false);
    }
  }

  const selectedTier = tierId ? storefrontTierById(tierId) : null;

  if (phase === "done" && chosen && selectedTier) {
    return (
      <main className="min-h-screen overflow-x-clip bg-[#F5F1EA] px-4 py-8 text-base text-[#0D1B24]">
        <div className="mx-auto w-full max-w-[760px]">
          <p
            className="text-center text-4xl text-[#0D1B24]"
            style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontWeight: 400 }}
          >
            {STOREFRONT_COPY.brand}
          </p>
          <div
            data-storefront-confirmation
            className="mt-6 rounded-[28px] border border-[#E8E0D6] bg-white px-5 py-8 text-center shadow-[0_12px_40px_rgba(13,27,36,0.08)]"
          >
            <p className="text-[22px] leading-snug text-[#0D1B24]">{STOREFRONT_COPY.confirmation}</p>
            <p className="mt-4 text-base font-medium">{displayScheduleLabel(chosen.day, lang)}</p>
            <p className="mt-1 text-base font-medium">{chosen.time}</p>
            <p className="mt-4 text-base font-medium text-[#243740]">{storefrontCardName(selectedTier.id, lang)}</p>
            {storefrontTierDetail(selectedTier, lang) ? (
              <p className="mt-2 text-base text-[#243740]">{storefrontTierDetail(selectedTier, lang)}</p>
            ) : null}
            <div className="text-[#0D1B24]">
              <TierPrice
                onDark={false}
                centered
                priceLabel={storefrontCardPriceLabel(selectedTier, lang)}
                visits={STOREFRONT_COPY.cardVisits}
              />
            </div>
            <p className="mt-4 text-base font-semibold leading-snug text-[#0D1B24]">{STOREFRONT_COPY.firstVisitMix}</p>
            <p className="mt-2 text-base font-semibold leading-snug text-[#0D1B24]">{STOREFRONT_COPY.ongoingVisits}</p>
            <p className="mt-4 text-base text-[#243740]">{STOREFRONT_COPY.insured}</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main
      className={`min-h-screen overflow-x-clip bg-[#F5F1EA] px-4 py-4 text-base text-[#0D1B24] ${
        selectedTier ? "pb-28" : ""
      }`}
    >
      <div className="mx-auto w-full max-w-[760px]">
        <header className="mb-4">
          <figure className="overflow-hidden rounded-2xl bg-[#E7DED3]">
            <picture>
              <source srcSet="/storefront-glass-1200.webp" type="image/webp" />
              <img
                src="/storefront-glass-1200.jpg"
                alt={STOREFRONT_COPY.photoAlt}
                width={1600}
                height={2844}
                fetchPriority="high"
                className="h-24 w-full object-cover object-[center_32%]"
              />
            </picture>
          </figure>
          <h1
            data-storefront-headline
            className="mt-3 text-center font-sans text-[32px] font-extrabold leading-[1.1] tracking-tight text-[#0D1B24] md:text-[40px]"
            style={{
              fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
              fontWeight: 800,
            }}
          >
            {STOREFRONT_COPY.headline}
          </h1>
          <p
            data-storefront-callout
            className="mt-2 text-center font-sans text-[22px] font-bold leading-tight text-[#0D1B24]"
            style={{
              fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
              fontWeight: 700,
            }}
          >
            {STOREFRONT_COPY.callout}
          </p>
        </header>

        <fieldset data-storefront-plan>
          <legend className="sr-only">{STOREFRONT_COPY.sizeLabel}</legend>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2" role="radiogroup" aria-label={STOREFRONT_COPY.sizeLabel}>
            {STOREFRONT_TIER_LIST.map((tier) => {
              const selected = tierId === tier.id;
              return (
                <label
                  key={tier.id}
                  data-storefront-tier={tier.id}
                  className={`flex min-h-11 cursor-pointer flex-col rounded-2xl border-2 px-4 py-4 ${
                    tier.id === "walkby" ? "md:col-span-2 " : ""
                  }${
                    selected
                      ? "border-[#0B5E63] bg-[#0F7C82] text-white"
                      : "border-[#E6DED4] bg-white text-[#0D1B24]"
                  }`}
                >
                  <input
                    className="sr-only"
                    type="radio"
                    name="storefrontSize"
                    value={tier.id}
                    checked={selected}
                    onChange={() => {
                      setTierId(tier.id);
                      setShowError(false);
                    }}
                  />
                  <span className="block text-base font-medium leading-snug">{storefrontCardName(tier.id, lang)}</span>
                  {storefrontTierDetail(tier, lang) ? (
                    <span className="mt-1 block text-base leading-snug">{storefrontTierDetail(tier, lang)}</span>
                  ) : null}
                  <TierPrice
                    onDark={selected}
                    priceLabel={storefrontCardPriceLabel(tier, lang)}
                    visits={STOREFRONT_COPY.cardVisits}
                  />
                </label>
              );
            })}
          </div>
        </fieldset>
        <p
          data-storefront-photo-note
          className="mt-3 text-center text-base font-medium leading-snug text-[#243740]"
        >
          {STOREFRONT_COPY.photoNote}
        </p>

        <form
          id="storefront-booking"
          tabIndex={-1}
          data-storefront-form
          onSubmit={onSubmit}
          className="mt-6 space-y-5 overflow-hidden rounded-[28px] border border-[#E8E0D6] bg-white p-5 shadow-[0_12px_40px_rgba(13,27,36,0.08)] outline-none"
          noValidate
        >
          <fieldset>
            <legend className="text-base font-semibold text-[#0D1B24]">{STOREFRONT_COPY.firstVisit}</legend>
            <p className="mt-2 text-base font-semibold leading-snug text-[#0D1B24]">{STOREFRONT_COPY.slotHint}</p>
            <p className="mt-2 text-base font-semibold leading-snug text-[#0D1B24]">{STOREFRONT_COPY.firstVisitMix}</p>
            <p className="mt-2 text-base font-semibold leading-snug text-[#0D1B24]">{STOREFRONT_COPY.ongoingVisits}</p>
            {slotState === "error" ? (
              <div className="mt-3">
                <p className="text-base leading-relaxed text-[#5E6C75]">{STOREFRONT_COPY.error}</p>
                <button
                  type="button"
                  onClick={() => {
                    void loadSlots();
                  }}
                  className="mt-3 min-h-11 w-full rounded-2xl border border-[#D8CEBF] px-4 py-3 text-base font-medium"
                >
                  {STOREFRONT_COPY.retry}
                </button>
              </div>
            ) : slotState === "loaded" && groups.length === 0 && laterGroups.length === 0 ? (
              <p className="mt-3 text-base leading-relaxed text-[#5E6C75]">{STOREFRONT_COPY.noSlots}</p>
            ) : slotState === "loaded" ? (
              <div className="mt-3 space-y-4">
                <SlotDays
                  lang={lang}
                  groups={groups}
                  chosenStart={chosen?.start ?? null}
                  onChoose={(slot) => {
                    setChosen(slot);
                    setShowError(false);
                    safeTrack("storefront_slot_selected");
                  }}
                />
                {laterGroups.length > 0 && !showLaterTimes ? (
                  <button
                    type="button"
                    onClick={() => setShowLaterTimes(true)}
                    className="min-h-11 w-full rounded-2xl border border-[#D8CEBF] px-4 py-3 text-base font-medium"
                  >
                    {STOREFRONT_COPY.moreTimes}
                  </button>
                ) : null}
                {showLaterTimes ? (
                  <SlotDays
                    lang={lang}
                    groups={laterGroups}
                    chosenStart={chosen?.start ?? null}
                    onChoose={(slot) => {
                      setChosen(slot);
                      setShowError(false);
                      safeTrack("storefront_slot_selected");
                    }}
                  />
                ) : null}
              </div>
            ) : null}
          </fieldset>

          <Field
            label={STOREFRONT_COPY.yourName}
            name="name"
            autoComplete="name"
            maxLength={120}
            value={yourName}
            onChange={setYourName}
            required
          />
          <Field
            label={STOREFRONT_COPY.businessName}
            name="business"
            autoComplete="organization"
            maxLength={120}
            value={businessName}
            onChange={setBusinessName}
            required
          />
          <Field
            label={STOREFRONT_COPY.phone}
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={20}
            value={phone}
            onChange={setPhone}
            required
          />
          <Field
            label={STOREFRONT_COPY.email}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            maxLength={120}
            value={email}
            onChange={setEmail}
            required
          />
          <Field
            label={STOREFRONT_COPY.businessAddress}
            name="address"
            autoComplete="street-address"
            maxLength={120}
            value={address}
            onChange={setAddress}
            required={tierId === "walkby"}
          />

          <div>
            <button
              type="button"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((open) => !open)}
              className="min-h-11 rounded-full border border-[#E6DED4] bg-[#FBFAF8] px-4 text-base font-medium text-[#243740]"
            >
              {STOREFRONT_COPY.addDetails}
            </button>
            {detailsOpen ? (
              <fieldset className="mt-3">
                <legend className="mb-2 text-base text-[#5A6972]">{STOREFRONT_COPY.businessTypeLabel}</legend>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={STOREFRONT_COPY.businessTypeLabel}>
                  {STOREFRONT_BUSINESS_TYPES.map((type) => {
                    const selected = businessType === type.value;
                    return (
                      <label
                        key={type.value}
                        className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-4 text-base font-medium ${
                          selected
                            ? "border-[#0F7C82] bg-[#0F7C82] text-white"
                            : "border-[#E6DED4] bg-[#FBFAF8] text-[#4A5A64]"
                        }`}
                      >
                        <input
                          className="sr-only"
                          type="radio"
                          name="businessType"
                          value={type.value}
                          checked={selected}
                          onChange={() => setBusinessType(type.value)}
                        />
                        {businessTypeDisplay(type.value, lang)}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}
          </div>

          {problems.length > 0 && (
            <div className="rounded-xl bg-[#FBF6EC] px-3 py-3 text-base leading-relaxed text-[#0D1B24]">
              {problems.map((problem) => (
                <p key={problem}>{problem}</p>
              ))}
            </div>
          )}

          {showError && (
            <div className="rounded-xl bg-[#FBE9E9] px-3 py-3 text-base leading-relaxed text-[#9A2E2E]">
              <p>{STOREFRONT_COPY.error}</p>
              {fallback && (
                <a
                  href={storefrontMailto(fallback)}
                  className="mt-2 flex min-h-11 w-full items-center justify-center rounded-xl border border-[#E4C8C8] bg-white px-3 text-center font-medium text-[#9A2E2E]"
                >
                  {STOREFRONT_COPY.emailFallback}
                </a>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={sending}
            className="min-h-11 w-full rounded-2xl bg-[#103845] px-5 py-3.5 text-base font-semibold text-white disabled:opacity-50"
          >
            {sending ? STOREFRONT_COPY.sending : STOREFRONT_COPY.submit}
          </button>
        </form>
        <p className="mt-4 text-center text-base text-[#243740]">{STOREFRONT_COPY.insured}</p>
      </div>
      {selectedTier ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#E6DED4] bg-[#F5F1EA] px-4 py-3">
          <div className="mx-auto w-full max-w-[760px]">
            <button
              type="button"
              data-storefront-reserve
              onClick={scrollToStorefrontForm}
              className="min-h-11 w-full rounded-2xl bg-[#103845] px-4 py-3 text-base font-semibold leading-snug text-white"
            >
              {storefrontReserveLabel(selectedTier, lang)}
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
}
