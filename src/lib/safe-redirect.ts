/**
 * Ziel nach dem Anmelden (`?redirect=…`) auf Pfade der eigenen Seite
 * beschraenken.
 *
 * Der Wert kommt aus der Adresszeile, also von jedem, der einen Link
 * verschickt. Ungeprueft in `window.location.href` fuehrte er auf fremde
 * Seiten (`https://…`, `//…`) oder fuehrte mit `javascript:…` Code in der
 * gerade angemeldeten Sitzung aus.
 */
export const DEFAULT_REDIRECT = '/dashboard';

// Nur zum Aufloesen; der Host kommt im Ergebnis nie vor.
const BASE = 'https://redirect.invalid';

export function safeRedirectPath(
  value: string | null | undefined,
  fallback: string = DEFAULT_REDIRECT,
): string {
  if (!value) return fallback;

  // AuthGuard kodiert den Pfad; `searchParams.get` hat schon einmal dekodiert.
  let target: string;
  try {
    target = decodeURIComponent(value);
  } catch {
    return fallback;
  }

  // Browser ueberlesen Tab/Zeilenumbruch in Adressen und lesen `\` als `/`.
  if (!target.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(target)) return fallback;

  let url: URL;
  try {
    url = new URL(target, BASE);
  } catch {
    return fallback;
  }
  // `/x/..//evil.example` wird beim Aufloesen zu `//evil.example`.
  if (url.origin !== BASE || url.pathname.startsWith('//')) return fallback;

  return `${url.pathname}${url.search}${url.hash}`;
}
