/**
 * Steuerstatus (Kleinunternehmer nach § 19 UStG ↔ umsatzsteuerpflichtig):
 * Wechsel mit Cloud-TSE und Hinweis auf die Umsatzgrenzen
 * (Steuerberater 2026-11-10, Fragen 9/10).
 */
import { countryTaxRates } from '@/lib/legacy-tax-rates';
import type { TaxRateOption } from '@/lib/money/types';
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

export interface VatDialogTextKeys {
  title: string;
  effect: string;
  confirm: string;
  /** `null`: kein Hinweis auf Grenzen (Länder ohne geprüften Text). */
  limits: string | null;
}

/**
 * Textschlüssel (unter `settings.organizationGeneral.vatStatus`) des
 * Steuerstatus-Dialogs. Die Sätze stehen nie fest im Text, sondern kommen
 * als `{rates}` (`vatRatesText`):
 * - Schweiz: eigene Texte (MWST), ohne die deutschen Grenzen.
 * - Sonst wie bisher: „ab jetzt mit {rates}“, solange Sätze bekannt sind,
 *   sonst neutral; die Grenzen nach § 19 UStG nur für Deutschland und den
 *   Bestand ohne Land.
 */
export function vatDialogTextKeys(
  direction: 'toLiable' | 'toExempt',
  country: string | null | undefined,
  hasRates: boolean,
): VatDialogTextKeys {
  if ((country ?? '').trim().toUpperCase() === 'CH') {
    return {
      title: `${direction}Ch.title`,
      effect: hasRates ? `${direction}Ch.effect` : `${direction}Ch.effectNeutral`,
      confirm: `${direction}.confirm`,
      limits: 'limitsCh',
    };
  }
  return {
    title: `${direction}.title`,
    effect: direction === 'toLiable' && !hasRates ? 'toLiable.effectNeutral' : `${direction}.effect`,
    confirm: `${direction}.confirm`,
    limits: smallBusinessLimitsApply((country ?? '').trim()) ? 'limits' : null,
  };
}

/**
 * Die Sätze, mit denen eine steuerpflichtige Organisation des Landes bucht
 * (ohne 0 % und ohne Sondersatz), aufsteigend. Mit der Fähigkeit `tax-rates` die Sätze des
 * Landes von der API (`GET …/tax-rates?scope=country`, unabhängig vom
 * Steuerstatus); ohne (ältere API) wie bisher die feste Liste, Bestand ohne
 * Land als Deutschland.
 */
export function vatDialogRates(input: {
  capable: boolean;
  apiRates: readonly TaxRateOption[] | undefined;
  country: string | null | undefined;
}): number[] {
  const options = input.capable ? (input.apiRates ?? []) : (countryTaxRates(input.country || 'DE') ?? []);
  return options
    // Der Sondersatz (CH Beherbergung) gilt nicht für Produkte einer Kasse (productRateOptions).
    .filter((option) => option.labelKey !== 'special')
    .map((option) => option.rate)
    .filter((rate) => rate > 0)
    .sort((a, b) => a - b);
}

/**
 * Sätze als Liste für `{rates}`, z. B. „7 % oder 19 %“ (de-DE), „2.6 % oder
 * 8.1 %“ (de-CH). `locale`: Intl-Locale mit dem Land der Organisation
 * (`useOrgCurrency().intlLocale`). `null` ohne Sätze — dann bleibt der Text
 * neutral.
 */
export function vatRatesText(rates: readonly number[], locale: string): string | null {
  if (rates.length === 0) return null;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  return new Intl.ListFormat(locale, { style: 'long', type: 'disjunction' }).format(
    rates.map((rate) => `${number.format(rate)} %`),
  );
}
