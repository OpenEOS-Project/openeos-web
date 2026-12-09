/**
 * Steuerstatus (Kleinunternehmer nach § 19 UStG ↔ umsatzsteuerpflichtig):
 * Wechsel mit Cloud-TSE und Hinweis auf die Umsatzgrenzen
 * (Steuerberater 2026-11-10, Fragen 9/10).
 */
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
 * Steuerstatus-Dialogs je Land:
 * - Deutschland und Bestand ohne Land: 7 % bzw. 19 %, Grenzen nach § 19 UStG.
 * - Schweiz: 8.1 % bzw. 2.6 % MWST, ohne die deutschen Grenzen.
 * - Andere Länder: neutral, ohne Sätze und ohne Grenzen. Die Sätze des
 *   Landes liefert die API nur für umsatzsteuerpflichtige Organisationen
 *   (`GET …/tax-rates`), der Wechsel dorthin startet aber als Kleinunternehmer.
 */
export function vatDialogTextKeys(
  direction: 'toLiable' | 'toExempt',
  country: string | null | undefined,
): VatDialogTextKeys {
  if ((country ?? '').trim().toUpperCase() === 'CH') {
    return {
      title: `${direction}Ch.title`,
      effect: `${direction}Ch.effect`,
      confirm: `${direction}.confirm`,
      limits: 'limitsCh',
    };
  }
  const germany = smallBusinessLimitsApply((country ?? '').trim());
  return {
    title: `${direction}.title`,
    effect: direction === 'toLiable' && !germany ? 'toLiable.effectNeutral' : `${direction}.effect`,
    confirm: `${direction}.confirm`,
    limits: germany ? 'limits' : null,
  };
}
