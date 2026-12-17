import { formatCurrency } from '@/utils/format';

import type { CurrencyDefinition, MoneyForm } from './types';

function formatNumber(value: number, currency: CurrencyDefinition): string {
  const fixed = Math.abs(value).toFixed(currency.minorUnits);
  const [intPart, fracPart] = fixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, currency.format.groupSeparator);
  const number = fracPart ? `${grouped}${currency.format.decimalSeparator}${fracPart}` : grouped;
  return value < 0 && Number(fixed) !== 0 ? `-${number}` : number;
}

/** Betrag ohne Waehrungszeichen, mit Trennzeichen der Waehrung (EUR "12,50", CHF "12.50"). */
export function formatAmount(amount: number | string, currency: CurrencyDefinition): string {
  return formatNumber(Number(amount), currency);
}

/** Formatiert ohne Intl (identisch zur API), Waehrung ist Pflicht. */
export function formatMoney(
  amount: number | string,
  currency: CurrencyDefinition,
  form: MoneyForm = 'symbol',
): string {
  const signed = formatNumber(Number(amount), currency);
  const label = currency[form];
  return currency.format.symbolFirst ? `${label} ${signed}` : `${signed} ${label}`;
}

/**
 * Braucht die Waehrung die Formatierung nach ihrem Deskriptor (wie auf dem
 * Beleg)? EUR nicht: Geraeteansichten zeigen Euro nach der Sprache der
 * Oberflaeche (englische Kasse `€3.50`, deutsche `3,50 €`, seit 3122c4d).
 */
export function needsDescriptorFormat(currency: CurrencyDefinition): boolean {
  return currency.code !== 'EUR';
}

/**
 * Betrag auf Geraeteansichten (Kasse, Kundenanzeige, Station): Euro nach
 * der Sprache der Oberflaeche (`locale` wie von next-intl), andere
 * Waehrungen nach ihrem Deskriptor.
 */
export function formatDevicePrice(amount: number | string, currency: CurrencyDefinition, locale: string): string {
  return needsDescriptorFormat(currency) ? formatMoney(amount, currency) : formatCurrency(amount, locale, 'EUR');
}
