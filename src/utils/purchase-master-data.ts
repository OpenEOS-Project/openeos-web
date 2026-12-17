import { checkoutIncludesTse } from '@/utils/event-tse';

import { isValidVatId, normalizeVatId } from '@/lib/dsfinvk';
import {
  isValidWIdNr,
  isWellFormedGermanTaxNumber,
  parseGermanTaxNumber,
} from '@/lib/german-tax-number';

import type {
  EventTseTerms,
  PurchaseMasterDataField,
  PurchaseMasterDataStatus,
  PurchaseMasterDataValues,
} from '@/types/billing';
import type {
  ProviderNotice,
  TaxOfficeNotificationsOverview,
} from '@/types/tax-office-notifications';

const FIELDS: readonly PurchaseMasterDataField[] = [
  'legalName',
  'street',
  'zip',
  'city',
  'taxNumber',
  'taxState',
  'vatId',
  'transmissionMandate',
];

/**
 * Was vor dem Bezahlen fehlt — mit der aktuellen Wahl zur Cloud-TSE.
 * Ältere API-Stände liefern nichts: dann gilt alles als vorhanden.
 */
export function missingForCheckout(
  masterData: PurchaseMasterDataStatus | undefined,
  tse: EventTseTerms | undefined,
  answer: boolean | null
): PurchaseMasterDataField[] {
  if (!masterData) return [];
  return checkoutIncludesTse(tse, answer) ? masterData.missingWithTse : masterData.missing;
}

/** `params.missing` aus `PURCHASE_MASTER_DATA_REQUIRED` (kommagetrennt). */
export function parseMissingParam(value: unknown): PurchaseMasterDataField[] {
  if (typeof value !== 'string') return [];
  const parts = value.split(',').map((part) => part.trim());
  return FIELDS.filter((field) => parts.includes(field));
}

export type MasterDataErrorKey =
  | 'required'
  | 'taxRequired'
  | 'taxNumberRequired'
  | 'taxNumberInvalid'
  | 'stateRequired'
  | 'stateMismatch'
  | 'vatIdInvalid'
  | 'vatIdInvalidCh'
  | 'wIdNrInvalid';

/**
 * Prüft das Formular wie die API: Name und Anschrift immer; mit Cloud-TSE
 * in Deutschland die Steuernummer (USt-IdNr. ersetzt sie nicht, 2026-11-30)
 * mit Bundesland beim Länderformat, sonst Steuernummer oder USt-IdNr.
 * (Format nach Land: DE, CH). Eingetragene Nummern (auch W-IdNr.) müssen
 * immer stimmen.
 */
export function validatePurchaseMasterData(
  values: PurchaseMasterDataValues,
  options: { withTse: boolean; country: string | null }
): Partial<Record<keyof PurchaseMasterDataValues, MasterDataErrorKey>> {
  const errors: Partial<Record<keyof PurchaseMasterDataValues, MasterDataErrorKey>> = {};
  for (const key of ['legalName', 'street', 'zip', 'city'] as const) {
    if (!values[key].trim()) errors[key] = 'required';
  }
  const german = (options.country ?? 'DE').toUpperCase() === 'DE';
  const taxNumber = values.taxNumber.trim();
  const vatId = normalizeVatId(values.vatId, options.country);
  if (taxNumber && german && !isWellFormedGermanTaxNumber(taxNumber))
    errors.taxNumber = 'taxNumberInvalid';
  if (vatId && !isValidVatId(vatId, options.country)) {
    errors.vatId = (options.country ?? '').trim().toUpperCase() === 'CH' ? 'vatIdInvalidCh' : 'vatIdInvalid';
  }
  const wIdNr = (values.wIdNr ?? '').trim();
  if (wIdNr && !isValidWIdNr(wIdNr)) errors.wIdNr = 'wIdNrInvalid';
  if (options.withTse && german) {
    if (!taxNumber) errors.taxNumber = 'taxNumberRequired';
    else if (!errors.taxNumber) {
      const parsed = parseGermanTaxNumber(taxNumber, values.taxState || null);
      if (parsed.problem === 'state_required') errors.taxState = 'stateRequired';
      else if (parsed.problem === 'state_mismatch') errors.taxState = 'stateMismatch';
    }
  } else if (options.withTse && !taxNumber && !vatId) {
    errors.taxNumber = 'taxRequired';
  }
  return errors;
}

/** Festort-Formular: „Nein, an: …“ braucht Name und vollständige Anschrift. */
export function validateVenue(
  venue: { name: string; street: string; zip: string; city: string },
  elsewhere: boolean
): Partial<Record<'name' | 'street' | 'zip' | 'city', 'required'>> {
  if (!elsewhere) return {};
  const errors: Partial<Record<'name' | 'street' | 'zip' | 'city', 'required'>> = {};
  for (const key of ['name', 'street', 'zip', 'city'] as const) {
    if (!venue[key].trim()) errors[key] = 'required';
  }
  return errors;
}

/**
 * Übermittelt OpenEOS die Mitteilung ans Finanzamt automatisch? Ohne
 * Angabe (ältere API) wie bisher: ja.
 */
export function isKassenmeldungAutomatic(status: PurchaseMasterDataStatus | undefined): boolean {
  return status?.kassenmeldung?.automatic !== false;
}

/**
 * Muss der Dialog den Auftrag zur Übermittlung abfragen? DE + TSE, die
 * automatische Kassenmeldung ist eingerichtet und der Auftrag ist nicht
 * erteilt — nie erteilt oder widerrufen (seit 2026-12-01 fragt jeder Kauf
 * mit Cloud-TSE nach einem Widerruf erneut).
 */
export function needsMandate(status: PurchaseMasterDataStatus, withTse: boolean): boolean {
  if (!isKassenmeldungAutomatic(status)) return false;
  const german = (status.country ?? 'DE').toUpperCase() === 'DE';
  const mandate = status.mandate?.status;
  return withTse && german && (mandate === 'none' || mandate === 'revoked');
}

/** Was die Kassenmeldung außer den Pflichtangaben vom Kauf braucht. */
export interface KassenmeldungPurchaseGaps {
  /** Rechtsform fehlt. */
  legalForm: boolean;
  /** Hinweise der Steuerverwaltung (Datenschutz, ERiC), noch nicht bestätigt. */
  notices: ProviderNotice[];
}

/**
 * Rechtsform und Datenschutz-Hinweise der Steuerverwaltung fragt der
 * Kaufdialog mit dem Auftrag ab, damit die Mitteilung nicht später auf
 * Angaben wartet (Entscheidung 2026-12-18). Nur mit automatischer
 * Kassenmeldung; ohne Stand (lädt, Fehler) fehlt nichts.
 */
export function kassenmeldungPurchaseGaps(
  overview: Pick<TaxOfficeNotificationsOverview, 'mode' | 'legalForm' | 'notices'> | undefined
): KassenmeldungPurchaseGaps {
  if (!overview || overview.mode !== 'automatic') return { legalForm: false, notices: [] };
  return {
    legalForm: !overview.legalForm,
    notices: overview.notices.filter((n) => n.requiresAcknowledgement && !n.acknowledged),
  };
}

export function hasKassenmeldungGaps(gaps: KassenmeldungPurchaseGaps): boolean {
  return gaps.legalForm || gaps.notices.length > 0;
}
