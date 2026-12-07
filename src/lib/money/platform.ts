import { formatCurrency } from '@/utils/format';

/** Was OpenEOS einer Organisation berechnet (Freischaltung, Rechnungen), ist immer EUR. */
export const PLATFORM_CURRENCY = 'EUR';

/**
 * Betrag der Plattform-Abrechnung. `payloadCurrency` ist die Waehrung, die das
 * Abrechnungs-Payload selbst mitliefert (Rechnung, Storno-Vorschau); fehlt sie,
 * gilt PLATFORM_CURRENCY. Die Waehrung der Organisation spielt nie eine Rolle,
 * deshalb gibt es hier auch kein Land: Ausgabe ist die UI-Sprache wie bisher.
 */
export function formatPlatformMoney(amount: number | string, uiLocale: string, payloadCurrency?: string | null): string {
  return formatCurrency(amount, uiLocale, payloadCurrency || PLATFORM_CURRENCY);
}

/**
 * Waehrung des Umsatzes einer Veranstaltung in der Admin-Liste. Das ist der
 * Umsatz der Veranstalter-Organisation, keine Plattform-Abrechnung; nie die
 * Waehrung des betrachtenden Admins verwenden.
 * TODO: AdminEventListItem liefert (noch) kein `currency`-Feld der API; bis
 * dahin EUR.
 */
export function adminEventRevenueCurrency(row: { currency?: string }): string {
  return row.currency ?? 'EUR';
}
