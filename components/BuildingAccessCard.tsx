"use client";

import * as React from "react";
import {
  BUILDING_ACCESS_COPY,
  buildingAccessMailto,
  buildingAccessMessage,
  type BuildingAccessLang,
  type BuildingAccessVisit,
} from "../lib/buildingAccess";

type BuildingAccessCardProps = {
  lang: BuildingAccessLang;
  visit: BuildingAccessVisit;
  email: string | null;
};

export default function BuildingAccessCard({ lang, visit, email }: BuildingAccessCardProps) {
  const copy = BUILDING_ACCESS_COPY[lang];
  const message = buildingAccessMessage(visit, lang);
  const mailto = buildingAccessMailto(email, visit, lang);
  const messageRef = React.useRef<HTMLParagraphElement>(null);
  const [copied, setCopied] = React.useState(false);

  const copyMessage = React.useCallback(async () => {
    let wrote = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
        wrote = true;
      }
    } catch {
      wrote = false;
    }
    if (wrote) {
      setCopied(true);
      return;
    }
    const node = messageRef.current;
    if (!node) return;
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
    setCopied(false);
  }, [message]);

  return (
    <section
      data-building-access-card
      className="rounded-2xl border border-[#C5A572] bg-[#FBF7F0] px-4 py-4 text-left shadow-[0_8px_24px_rgba(197,165,114,0.18)]"
    >
      <h2
        className="text-[26px] leading-tight tracking-tight text-[#0D1B24]"
        style={{ fontFamily: "var(--font-cormorant), Georgia, serif", fontWeight: 500 }}
      >
        {copy.title}
      </h2>
      <p className="mt-2 text-[14px] leading-relaxed text-[#243740]">{copy.body}</p>
      <div data-building-access-rules className="mt-2 space-y-1 text-[14px] leading-relaxed text-[#243740]">
        <p>{copy.arrival}</p>
        <p>{copy.clearance}</p>
      </div>
      {mailto ? (
        <a
          href={mailto}
          data-building-access-mailto
          className="mt-3 flex w-full items-center justify-center rounded-2xl bg-[#103845] px-4 py-3 text-[15px] font-semibold text-white"
        >
          {copy.emailBuilding}
        </a>
      ) : null}
      <p
        ref={messageRef}
        data-building-access-message
        className="mt-3 select-text rounded-xl bg-white px-3 py-3 text-[13px] leading-relaxed text-[#0D1B24]"
      >
        {message}
      </p>
      <button
        type="button"
        data-building-access-copy
        onClick={() => {
          void copyMessage();
        }}
        className="mt-3 w-full rounded-2xl border border-[#D8CEBF] bg-white px-4 py-3 text-[14px] font-medium text-[#0D1B24]"
      >
        {copied ? copy.copied : copy.copyMessage}
      </button>
    </section>
  );
}
