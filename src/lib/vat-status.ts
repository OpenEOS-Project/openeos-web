/**
 * Steuerstatus (Kleinunternehmer nach § 19 UStG ↔ umsatzsteuerpflichtig):
 * Wechsel mit Cloud-TSE und Hinweis auf die Umsatzgrenzen
 * (Steuerberater 2026-11-10, Fragen 9/10).
 */
import { countryTaxRates } from '@/lib/tax-rates';
import { ApiException } from '@/types/api';
import type { Organization } from '@/types/organization';
import type { SmallBusinessStatus } from '@/types/report';

/** 409 der API, wenn der Steuerstatus nur über einen Kassenabschluss wechseln darf. */
export const VAT_STATUS_CLOSING_REASON = 'VAT_STATUS_CHANGE_REQUIRES_CLOSING';

/**
 * Wechsel nur über `POST …/vat-status` (Kassenabschluss vorher)? Sobald die
 * Organisation eine Cloud-TSE hat oder hatte, gibt es TSE-Vorgänge — dann
 * lehnt die API den einfachen Schalter ab. Ohne TSE bleibt der Schalter;
 * meldet die API trotzdem 409, greift `isVatStatusClosingError`.
 */
export function vatStatusNeedsClosing(
  organization: Pick<Organization, 'tseActive' | 'tse'> | null | undefined,
): boolean {
  if (!organization) return false;
  if (organization.tseActive === true || organization.tse?.active === true) return true;
  const state = organization.tse?.state;
  return state === 'active' || state === 'deactivated';
}

export function isVatStatusClosingError(error: unknown): boolean {
  return error instanceof ApiException && error.reason === VAT_STATUS_CLOSING_REASON;
}

/**
 * Gelten die deutschen Kleinunternehmer-Grenzen (§ 19 UStG: 25.000 € im
 * Vorjahr, 100.000 € im laufenden Jahr)? Nur für deutsche Organisationen —
 * und für den Bestand ohne Land, der aus Deutschland stammt (wie der
 * Hinweis am Schalter „Keine Umsatzsteuer“).
 */
export function smallBusinessLimitsApply(country: string | null | undefined): boolean {
  return (country || 'DE').toUpperCase() === 'DE';
}

/**
 * Die Sätze, mit denen eine umsatzsteuerpflichtige Organisation dieses
 * Landes bucht (ohne 0 %), aufsteigend und als Liste formatiert, z. B.
 * „7 % oder 19 %“. `null` für ein Land ohne geprüfte Sätze — dann bleibt
 * der Text neutral.
 */
export function vatRatesText(country: string | null | undefined, locale: string): string | null {
  const rates = (countryTaxRates(country || 'DE') ?? [])
    .map((option) => option.rate)
    .filter((rate) => rate > 0)
    .sort((a, b) => a - b);
  if (rates.length === 0) return null;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  return new Intl.ListFormat(locale, { style: 'long', type: 'disjunction' }).format(
    rates.map((rate) => `${number.format(rate)} %`),
  );
}

export interface SmallBusinessNotice {
  kind: 'approaching' | 'exceeded';
  /** Welche Grenze: 100.000 € im laufenden oder 25.000 € im Vorjahr. */
  basis: 'current' | 'previous';
  /** Umsatz in OpenEOS (Euro) des maßgeblichen Jahres. */
  revenue: number;
  /** Grenze in Euro. */
  limit: number;
  /** Anteil an der Grenze in Prozent (gerundet). */
  percent: number;
}

/**
 * Hinweis im Dashboard für Kleinunternehmer, `null` ohne Warnung. Bei
 * „überschritten“ zählt zuerst das laufende Jahr, sonst das Vorjahr.
 */
export function smallBusinessNotice(status: SmallBusinessStatus | null | undefined): SmallBusinessNotice | null {
  if (!status || !status.vatExempt || !status.warning) return null;
  const previousExceeded =
    status.warning === 'exceeded' &&
    status.currentYearRevenue <= status.limitCurrentYear &&
    status.previousYearRevenue > status.limitPreviousYear;
  const revenue = previousExceeded ? status.previousYearRevenue : status.currentYearRevenue;
  const limit = previousExceeded ? status.limitPreviousYear : status.limitCurrentYear;
  return {
    kind: status.warning,
    basis: previousExceeded ? 'previous' : 'current',
    revenue,
    limit,
    percent: limit > 0 ? Math.floor((revenue / limit) * 100) : 0,
  };
}
