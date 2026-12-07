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

/** Eintrag der Pfandsatz-Auswahl; `labelKey: null` = nur die Zahl zeigen. */
export interface PfandRateOption {
  rate: number;
  labelKey: 'standard' | 'reduced' | 'zero' | null;
}

/**
 * Pfandsätze einer umsatzsteuerpflichtigen Organisation: die Sätze der API
 * (`GET …/tax-rates` — dieselben Sätze des Landes, die die API für Pfand
 * annimmt). 0 % heißt im Pfandformular immer „nicht steuerbar“; ein Satz
 * ohne eigenen Pfandtext (Sondersatz) steht nur als Zahl da. Ein
 * gespeicherter Satz, den die Liste nicht (mehr) führt, bleibt wählbar,
 * damit das Formular ihn nicht still ändert (die API nimmt ihn unverändert an).
 */
export function pfandRateOptions(rates: TaxRateOption[], storedRate: number | null): PfandRateOption[] {
  const options = rates.map((option): PfandRateOption => ({
    rate: option.rate,
    labelKey:
      option.labelKey === 'standard' || option.labelKey === 'reduced'
        ? option.labelKey
        : option.labelKey === 'special'
          ? null
          : 'zero',
  }));
  return storedRate !== null && !options.some((option) => option.rate === storedRate)
    ? [...options, { rate: storedRate, labelKey: null }]
    : options;
}

/** Voreingestellter Pfandsatz: Regelsatz aus der Liste der API, sonst 0 (wie die API). */
export function defaultPfandVatRate(rates: TaxRateOption[]): number {
  return rates.find((option) => option.labelKey === 'standard')?.rate ?? 0;
}
