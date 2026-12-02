import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { LANG_COOKIE, LANG_HEADER, quoteHomeRedirect, resolveRequestLang } from "./lib/publicLang";

export function middleware(request: NextRequest) {
  const redirectTo = quoteHomeRedirect(request.nextUrl);
  if (redirectTo) return NextResponse.redirect(redirectTo, 307);

  const lang = resolveRequestLang({
    query: request.nextUrl.searchParams.get("lang"),
    cookie: request.cookies.get(LANG_COOKIE)?.value ?? null,
    acceptLanguage: request.headers.get("accept-language"),
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(LANG_HEADER, lang);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  const queryLang = request.nextUrl.searchParams.get("lang");
  if (queryLang && request.cookies.get(LANG_COOKIE)?.value !== lang) {
    response.cookies.set(LANG_COOKIE, lang, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\..*).*)"],
};
