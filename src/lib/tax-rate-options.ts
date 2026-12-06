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
 * Vorgabe für neue Produkte: Schweiz = Normalsatz der API (v1: 8,1 %),
 * sonst wie bisher 0 (Vereine sind überwiegend nicht steuerpflichtig).
 */
export function defaultProductTaxRate(country: string | null | undefined, rates: TaxRateOption[]): number {
  if ((country ?? '').toUpperCase() !== 'CH') return 0;
  return rates.find((option) => option.labelKey === 'standard')?.rate ?? 0;
}

/**
 * Pfand trägt in der Schweiz keine Umsatzsteuer (Pfand ist kein Entgelt):
 * das Formular blendet den Satz aus und sendet kein `vatRate`.
 */
export function pfandSendsVatRate(country: string | null | undefined): boolean {
  return (country ?? '').toUpperCase() !== 'CH';
}
