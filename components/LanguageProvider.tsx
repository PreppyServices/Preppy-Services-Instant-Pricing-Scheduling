"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { LANG_COOKIE, LANG_STORAGE_KEY, parsePublicLang, type PublicLang } from "../lib/publicLang";

type LanguageContextValue = {
  lang: PublicLang;
  setLang: (lang: PublicLang) => void;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

function writeCookie(lang: PublicLang) {
  document.cookie = `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

function writeStored(lang: PublicLang) {
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Private browsing can block storage. The cookie and the URL still carry the choice.
  }
}

function readStored(): PublicLang | null {
  try {
    return parsePublicLang(window.localStorage.getItem(LANG_STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeLangQuery(lang: PublicLang) {
  const url = new URL(window.location.href);
  url.searchParams.set("lang", lang);
  const next = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(window.history.state, "", next);
}

export function LanguageProvider({
  initialLang,
  children,
}: {
  initialLang: PublicLang;
  children: ReactNode;
}) {
  const [lang, setLangState] = useState<PublicLang>(initialLang);

  const applyLang = useCallback((next: PublicLang, updateQuery: boolean) => {
    setLangState(next);
    document.documentElement.lang = next;
    writeStored(next);
    writeCookie(next);
    if (updateQuery) writeLangQuery(next);
  }, []);

  useEffect(() => {
    const fromQuery = parsePublicLang(new URLSearchParams(window.location.search).get("lang"));
    if (fromQuery) {
      applyLang(fromQuery, false);
      return;
    }
    const stored = readStored();
    if (stored && stored !== initialLang) {
      applyLang(stored, true);
      return;
    }
    document.documentElement.lang = initialLang;
    writeStored(initialLang);
  }, [applyLang, initialLang]);

  const setLang = useCallback(
    (next: PublicLang) => {
      applyLang(next, true);
    },
    [applyLang]
  );

  return <LanguageContext.Provider value={{ lang, setLang }}>{children}</LanguageContext.Provider>;
}

export function usePublicLang(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (value) return value;
  return { lang: "en", setLang: () => {} };
}
