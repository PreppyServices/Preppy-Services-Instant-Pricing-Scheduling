"use client";

import BrandLockup from "./BrandLockup";
import { usePublicLang } from "./LanguageProvider";
import type { PublicLang } from "../lib/publicLang";

const TOGGLE_LANGS = ["en", "es"] as const;

function pressed(current: PublicLang, choice: (typeof TOGGLE_LANGS)[number]): boolean {
  return current === choice;
}

export default function SiteHeader() {
  const { lang, setLang } = usePublicLang();
  return (
    <header className="sticky top-0 z-[80] h-16 border-b border-[#E7DED3] bg-[#F4EFE6]">
      <div className="mx-auto flex h-full max-w-[760px] items-center justify-between gap-3 px-3">
        <a href="/" className="inline-flex min-w-0 items-center">
          <BrandLockup placement="header" priority className="h-11 w-auto" />
        </a>
        <div className="inline-flex items-center gap-2" data-lang-toggle role="group" aria-label="Language">
          {TOGGLE_LANGS.map((choice, index) => {
            const active = pressed(lang, choice);
            return (
              <span key={choice} className="inline-flex items-center gap-2">
                {index > 0 ? (
                  <span aria-hidden="true" className="text-[13px] text-[#8B9399]">
                    |
                  </span>
                ) : null}
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLang(choice)}
                  className={`inline-flex min-h-11 min-w-11 items-center justify-center bg-transparent px-2 text-[13px] font-semibold uppercase tracking-[0.16em] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C5A572] ${
                    active ? "text-[#0D1B24] opacity-100" : "text-[#0D1B24] opacity-60"
                  }`}
                >
                  {choice.toUpperCase()}
                </button>
              </span>
            );
          })}
        </div>
      </div>
    </header>
  );
}
