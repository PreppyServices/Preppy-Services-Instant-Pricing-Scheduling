// Shared language for the quote site. Query wins, then the saved choice,
// then the browser language. French stays available on ?lang=fr. The header
// toggle only offers English and Spanish.

export type PublicLang = "en" | "es" | "fr";

export const LANG_COOKIE = "preppy_lang";
export const LANG_STORAGE_KEY = "preppy.lang";
export const LANG_HEADER = "x-preppy-lang";

export function parsePublicLang(raw: string | null | undefined): PublicLang | null {
  if (!raw) return null;
  const token = raw.trim().toLowerCase().replace(/_/g, "-").split("-")[0];
  switch (token) {
    case "en":
    case "es":
    case "fr":
      return token;
    default:
      return null;
  }
}

export function langFromAcceptLanguage(header: string | null): PublicLang | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const [tag, ...params] = part.trim().split(";");
    const quality = params.find((item) => item.trim().toLowerCase().startsWith("q="));
    if (quality && Number(quality.trim().slice(2)) === 0) continue;
    const lang = parsePublicLang(tag);
    if (lang) return lang;
  }
  return null;
}

export function resolveRequestLang(input: {
  query: string | null;
  cookie: string | null;
  acceptLanguage: string | null;
}): PublicLang {
  return (
    parsePublicLang(input.query) ??
    parsePublicLang(input.cookie) ??
    langFromAcceptLanguage(input.acceptLanguage) ??
    "en"
  );
}

/** `/quote` and `/quote/` open the quote home. `/quote/vendor` is left alone. */
export function quoteHomeRedirect(url: URL): URL | null {
  if (url.pathname !== "/quote" && url.pathname !== "/quote/") return null;
  const dest = new URL(url.href);
  dest.pathname = "/";
  return dest;
}
