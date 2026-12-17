/**
 * Umsatzsteuersätze für die Auswahl im Produktformular — nur noch der
 * Rückfall für eine API ohne die Fähigkeit `tax-rates`
 * (src/lib/api-capabilities.ts). Meldet die API sie, kommen die Sätze von
 * `GET /organizations/:id/tax-rates` (src/hooks/use-tax-rates.ts). Kann
 * entfallen, sobald jede API die Fähigkeit meldet.
 *
 * Spiegelt `tax-rates.ts` in openeos-api (dort stehen auch die Quellen je
 * Land, geprüft am 2026-12-03). Maßgeblich ist der Server: er weist einen
 * Satz zurück, den die Organisation nicht führen darf. Hier steht die
 * Liste nur, damit das Formular gar nicht erst etwas anbietet, was
 * hinterher abgelehnt würde. Ändert sich die Liste dort, muss sie hier
 * mitgehen — `tests/unit/tax-rates.spec.ts` prüft dieselben Sätze wie der
 * Test der API.
 *
 * Nur Regelsatz und die für Speisen und Getränke ermäßigten Sätze, dazu 0.
 * Länder ohne Eintrag bekommen nur 0: ein Satz, den niemand geprüft hat,
 * ist schlimmer als kein Satz — er sieht richtig aus und landet auf einem
 * Beleg.
 */
export interface TaxRateOption {
  rate: number;
  /**
   * `zero`: 0 % bei Organisationen ohne Umsatzsteuer (Kleinunternehmer,
   * § 19 UStG) — steuerfrei, DSFinV-K-Schlüssel 6. `zeroNotTaxable`: 0 %
   * bei steuerpflichtigen Organisationen — nicht steuerbar, Schlüssel 5
   * (so bucht es der DSFinV-K-Export der API).
   */
  labelKey: 'standard' | 'reduced' | 'zero' | 'zeroNotTaxable';
}

export const TAX_RATES_BY_COUNTRY: Record<string, TaxRateOption[]> = {
  DE: [
    { rate: 19, labelKey: 'standard' },
    { rate: 7, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  AT: [
    { rate: 20, labelKey: 'standard' },
    { rate: 10, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  BE: [
    { rate: 21, labelKey: 'standard' },
    { rate: 12, labelKey: 'reduced' },
    { rate: 6, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  BG: [
    { rate: 20, labelKey: 'standard' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  CH: [
    { rate: 8.1, labelKey: 'standard' },
    { rate: 2.6, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  CZ: [
    { rate: 21, labelKey: 'standard' },
    { rate: 12, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  DK: [
    { rate: 25, labelKey: 'standard' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  EE: [
    { rate: 24, labelKey: 'standard' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  ES: [
    { rate: 21, labelKey: 'standard' },
    { rate: 10, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  FI: [
    { rate: 25.5, labelKey: 'standard' },
    { rate: 13.5, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  FR: [
    { rate: 20, labelKey: 'standard' },
    { rate: 10, labelKey: 'reduced' },
    { rate: 5.5, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  HU: [
    { rate: 27, labelKey: 'standard' },
    { rate: 18, labelKey: 'reduced' },
    { rate: 5, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  IT: [
    { rate: 22, labelKey: 'standard' },
    { rate: 10, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  LT: [
    { rate: 21, labelKey: 'standard' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  LU: [
    { rate: 17, labelKey: 'standard' },
    { rate: 3, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  NL: [
    { rate: 21, labelKey: 'standard' },
    { rate: 9, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  PL: [
    { rate: 23, labelKey: 'standard' },
    { rate: 8, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  SE: [
    { rate: 25, labelKey: 'standard' },
    { rate: 12, labelKey: 'reduced' },
    { rate: 6, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  SI: [
    { rate: 22, labelKey: 'standard' },
    { rate: 9.5, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
  SK: [
    { rate: 23, labelKey: 'standard' },
    { rate: 19, labelKey: 'reduced' },
    { rate: 5, labelKey: 'reduced' },
    { rate: 0, labelKey: 'zeroNotTaxable' },
  ],
};

const EXEMPT: TaxRateOption[] = [{ rate: 0, labelKey: 'zero' }];

/** Sätze eines Landes ohne Blick auf `vatExempt`; `undefined` = nicht hinterlegt. */
export function countryTaxRates(country: string | null | undefined): TaxRateOption[] | undefined {
  return TAX_RATES_BY_COUNTRY[(country || '').toUpperCase()];
}

/**
 * Welche Sätze darf diese Organisation wählen?
 *
 * Ohne ausdrücklich gesetzte Steuerpflicht bleibt es bei 0 — die
 * Organisationen hier sind überwiegend Vereine, und ein voreingestellter
 * Steuersatz wäre für sie schlicht falsch.
 */
export function taxRatesFor(
  country: string | undefined,
  vatExempt: boolean | undefined,
): TaxRateOption[] {
  if (vatExempt !== false) return EXEMPT;
  return countryTaxRates(country) ?? EXEMPT;
}

/**
 * Sätze für eine Pfandart: alle Sätze des Landes (die API prüft dieselbe
 * Liste). Der Satz wird auch bei steuerbefreiten Organisationen
 * festgehalten, wirkt dort aber nicht. Unbekanntes Land: nur 0.
 */
export function pfandVatRateOptions(country: string | null | undefined): TaxRateOption[] {
  return countryTaxRates(country) ?? [{ rate: 0, labelKey: 'zeroNotTaxable' }];
}

/** Voreingestellter Pfandsatz: Regelsatz des Landes, sonst 0 (wie die API). */
export function defaultPfandVatRateFor(country: string | null | undefined): number {
  return countryTaxRates(country)?.find((o) => o.labelKey === 'standard')?.rate ?? 0;
}
