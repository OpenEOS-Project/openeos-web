import { expect, test } from '@playwright/test';

import {
  TAX_RATES_BY_COUNTRY,
  defaultPfandVatRateFor,
  pfandVatRateOptions,
  taxRatesFor,
} from '@/lib/legacy-tax-rates';

/**
 * Dieselbe Liste steht in openeos-api `src/common/constants/tax-rates.spec.ts`:
 * ändert sich ein Satz, müssen beide Repos mitgehen.
 */
const EXPECTED_RATES: Record<string, number[]> = {
  AT: [20, 10, 0],
  BE: [21, 12, 6, 0],
  BG: [20, 0],
  CH: [8.1, 2.6, 0],
  CZ: [21, 12, 0],
  DE: [19, 7, 0],
  DK: [25, 0],
  EE: [24, 0],
  ES: [21, 10, 0],
  FI: [25.5, 13.5, 0],
  FR: [20, 10, 5.5, 0],
  HU: [27, 18, 5, 0],
  IT: [22, 10, 0],
  LT: [21, 0],
  LU: [17, 3, 0],
  NL: [21, 9, 0],
  PL: [23, 8, 0],
  SE: [25, 12, 6, 0],
  SI: [22, 9.5, 0],
  SK: [23, 19, 5, 0],
};

test.describe('TAX_RATES_BY_COUNTRY', () => {
  test('matches the reviewed list (kept in sync with openeos-api)', () => {
    const actual = Object.fromEntries(
      Object.entries(TAX_RATES_BY_COUNTRY).map(([country, options]) => [
        country,
        options.map((o) => o.rate),
      ])
    );
    expect(actual).toEqual(EXPECTED_RATES);
  });

  test('every country: standard first, reduced rates descending, 0 last', () => {
    for (const options of Object.values(TAX_RATES_BY_COUNTRY)) {
      expect(options[0].labelKey).toBe('standard');
      expect(options[options.length - 1]).toEqual({ rate: 0, labelKey: 'zeroNotTaxable' });
      const rates = options.map((o) => o.rate);
      expect([...rates].sort((a, b) => b - a)).toEqual(rates);
      for (const option of options.slice(1, -1)) expect(option.labelKey).toBe('reduced');
    }
  });
});

test.describe('taxRatesFor', () => {
  test('offers the Dutch rates to a VAT-liable organization in NL', () => {
    expect(taxRatesFor('NL', false).map((o) => o.rate)).toEqual([21, 9, 0]);
    expect(taxRatesFor('nl', false).map((o) => o.rate)).toEqual([21, 9, 0]);
  });

  test('keeps decimals (CH)', () => {
    expect(taxRatesFor('CH', false).map((o) => o.rate)).toEqual([8.1, 2.6, 0]);
  });

  test('exempt organizations and unknown countries get only 0', () => {
    expect(taxRatesFor('NL', true)).toEqual([{ rate: 0, labelKey: 'zero' }]);
    expect(taxRatesFor('NL', undefined)).toEqual([{ rate: 0, labelKey: 'zero' }]);
    expect(taxRatesFor('US', false)).toEqual([{ rate: 0, labelKey: 'zero' }]);
    expect(taxRatesFor(undefined, false)).toEqual([{ rate: 0, labelKey: 'zero' }]);
  });
});

test.describe('pfand rates', () => {
  test('derive from the country like the API', () => {
    expect(pfandVatRateOptions('DE').map((o) => o.rate)).toEqual([19, 7, 0]);
    expect(pfandVatRateOptions('NL').map((o) => o.rate)).toEqual([21, 9, 0]);
    expect(pfandVatRateOptions('US').map((o) => o.rate)).toEqual([0]);
    expect(pfandVatRateOptions(null).map((o) => o.rate)).toEqual([0]);
    expect(defaultPfandVatRateFor('DE')).toBe(19);
    expect(defaultPfandVatRateFor('CH')).toBe(8.1);
    expect(defaultPfandVatRateFor(undefined)).toBe(0);
  });
});
