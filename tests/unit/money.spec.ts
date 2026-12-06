import { currencyFromOrg, EUR_FALLBACK } from '@/lib/money/currencies';
import { cumulativeSplitParts } from '@/lib/money/cumulative-split';
import { formatMoney } from '@/lib/money/format-money';
import { isOnStep, roundToStep } from '@/lib/money/rounding';
import vectors from '@/lib/money/rounding-vectors.json';
import type { CurrencyDefinition } from '@/lib/money/types';
import { expect, test } from '@playwright/test';

/*
 * Geld-Kern: Formatierung, Rundung und kumulative Teilzahlung. Die Vektoren
 * sind eine 1:1-Kopie aus der API und muessen dort wie hier bestehen.
 */

const CHF: CurrencyDefinition = {
  code: 'CHF',
  minorUnits: 2,
  symbol: 'CHF',
  short: 'Fr.',
  ascii: 'CHF',
  roundingStep: 0.05,
  format: { decimalSeparator: '.', groupSeparator: "'", symbolFirst: true },
};

test.describe('roundToStep vectors', () => {
  for (const [amount, step, expected] of vectors.roundToStep) {
    test(`${amount} @ ${step} -> ${expected}`, () => {
      expect(roundToStep(amount, step)).toBe(expected);
    });
  }
});

test.describe('cumulativeSplit vectors', () => {
  // Vektorform: [itemSums, step, roundingAmount, expectedParts]
  for (const [itemSums, step, roundingAmount, expected] of vectors.cumulativeSplit as [
    number[],
    number,
    number,
    number[],
  ][]) {
    test(`${JSON.stringify(itemSums)} step ${step} rounding ${roundingAmount}`, () => {
      expect(cumulativeSplitParts(itemSums, roundingAmount, step)).toEqual(expected);
    });
  }
});

test('isOnStep prueft Vielfache des Schritts', () => {
  expect(isOnStep(12.35, 0.05)).toBe(true);
  expect(isOnStep(12.34, 0.05)).toBe(false);
  expect(isOnStep(12.34, 0.01)).toBe(true);
});

test.describe('formatMoney', () => {
  test('EUR mit Punkt-Gruppierung und nachgestelltem Symbol', () => {
    expect(formatMoney(1234.5, EUR_FALLBACK)).toBe('1.234,50 €');
  });
  test('CHF mit Apostroph und vorangestelltem Symbol', () => {
    expect(formatMoney(1234.5, CHF)).toBe("CHF 1'234.50");
  });
  test('negativer CHF-Betrag', () => {
    expect(formatMoney(-3.6, CHF)).toBe('CHF -3.60');
  });
  test('Kurzform', () => {
    expect(formatMoney(12.5, CHF, 'short')).toBe('Fr. 12.50');
  });
  test('String-Betrag und ascii', () => {
    expect(formatMoney('12.5', EUR_FALLBACK, 'ascii')).toBe('12,50 EUR');
  });
  test('kein -0,00', () => {
    expect(formatMoney(-0.001, EUR_FALLBACK)).toBe('0,00 €');
  });
});

test.describe('currencyFromOrg', () => {
  test('Fallback auf EUR ohne Waehrung', () => {
    expect(currencyFromOrg(null)).toBe(EUR_FALLBACK);
    expect(currencyFromOrg(undefined)).toBe(EUR_FALLBACK);
    expect(currencyFromOrg({})).toBe(EUR_FALLBACK);
    expect(currencyFromOrg({ currency: null })).toBe(EUR_FALLBACK);
  });
  test('nutzt Waehrung der Organisation', () => {
    expect(currencyFromOrg({ currency: CHF })).toBe(CHF);
  });
});
