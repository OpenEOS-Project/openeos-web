import { currencyFromOrg, EUR_FALLBACK } from '@/lib/money/currencies';
import { cashAmount } from '@/app/[locale]/device/pos/utils/checkout-money';
import { splitPaymentAmounts } from '@/lib/money/split-parts';
import { formatDevicePrice, formatMoney, needsDescriptorFormat } from '@/lib/money/format-money';
import { isOnStep, roundToStep } from '@/lib/money/rounding';
import vectors from '@/lib/money/rounding-vectors.json';
import type { CurrencyDefinition } from '@/lib/money/types';
import { expect, test } from '@playwright/test';

/*
 * Geld-Kern: Formatierung, Rundung (nur Bargeld) und Teilzahlung. Die Vektoren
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

test.describe('splitParts vectors (only cash is rounded)', () => {
  // Vektorform: [itemSums, methods, step, expectedAmounts]
  for (const [itemSums, methods, step, expected] of vectors.splitParts as [number[], string[], number, number[]][]) {
    test(`${JSON.stringify(itemSums)} ${methods.join('/')} step ${step}`, () => {
      expect(splitPaymentAmounts(itemSums, methods, step)).toEqual(expected);
    });
  }
});

test.describe('cashDue vectors', () => {
  // Vektorform: [remaining, step, cashAmount]
  for (const [remaining, step, expected] of vectors.cashDue) {
    test(`${remaining} @ ${step} -> ${expected}`, () => {
      expect(cashAmount(remaining, { roundingStep: step })).toBe(expected);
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

/*
 * Geraeteansichten (useFormatPrice): Euro folgt der Sprache der Oberflaeche
 * wie seit 3122c4d, nur andere Waehrungen nach ihrem Deskriptor.
 */
test.describe('formatDevicePrice', () => {
  test('EUR follows the UI language, as before', () => {
    expect(formatDevicePrice(3.5, EUR_FALLBACK, 'en')).toBe('€3.50');
    expect(formatDevicePrice(3.5, EUR_FALLBACK, 'de')).toBe('3,50\u00a0€');
    expect(formatDevicePrice('1234.5', EUR_FALLBACK, 'en')).toBe('€1,234.50');
    // Unveraendert gegenueber dev: dieselbe Intl-Ausgabe wie formatCurrency(x, locale).
    expect(formatDevicePrice(12, EUR_FALLBACK, 'de')).toBe(
      new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(12),
    );
  });

  test('CHF uses its descriptor in every UI language', () => {
    expect(formatDevicePrice(3.5, CHF, 'en')).toBe('CHF 3.50');
    expect(formatDevicePrice(1234.5, CHF, 'de')).toBe("CHF 1'234.50");
  });

  test('only non-EUR currencies need the descriptor format', () => {
    expect(needsDescriptorFormat(EUR_FALLBACK)).toBe(false);
    expect(needsDescriptorFormat(CHF)).toBe(true);
  });
});
