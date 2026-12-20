import type { NextResponse } from 'next/server';

/** Name of the cookie in which next-intl remembers the chosen language. */
export const LOCALE_COOKIE_NAME = 'NEXT_LOCALE';

/**
 * Marks the language cookie set by the next-intl middleware as `Secure`
 * when the page itself was delivered over TLS.
 *
 * Not unconditionally: a self-hosted installation in a club network may
 * run without TLS, and browsers drop `Secure` cookies on plain http — the
 * chosen language would then be forgotten on every request.
 */
export function secureLocaleCookie(response: NextResponse, encrypted: boolean): void {
  if (!encrypted) return;
  const cookie = response.cookies.get(LOCALE_COOKIE_NAME);
  if (!cookie || cookie.secure) return;
  response.cookies.set({ ...cookie, secure: true });
}

/**
 * Same rule for the browser: next-intl rewrites the cookie client-side on
 * a language switch with the attributes from the routing configuration.
 * On the server (no `window`) the middleware decides per request.
 */
export function localeCookieSecureInBrowser(): boolean {
  return typeof window !== 'undefined' && window.location.protocol === 'https:';
}
