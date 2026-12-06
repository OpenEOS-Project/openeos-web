import type { TaxRateOption } from '@/lib/money/types';

/**
 * Sätze für die Auswahl im Produktformular. Der Sondersatz (CH 3,8 %,
 * Beherbergung) gilt für Leistungen, nicht für Verkaufsartikel einer
 * Kasse — er wird Produkten nicht angeboten.
 */
export function productRateOptions(rates: TaxRateOption[]): TaxRateOption[] {
  return rates.filter((option) => option.labelKey !== 'special');
}

/**
 * Pfand trägt in der Schweiz keine Umsatzsteuer (Pfand ist kein Entgelt):
 * das Formular blendet den Satz aus und sendet kein `vatRate`.
 */
export function pfandSendsVatRate(country: string | null | undefined): boolean {
  return (country ?? '').toUpperCase() !== 'CH';
}
