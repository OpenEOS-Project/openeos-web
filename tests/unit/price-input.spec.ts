import { expect, test } from '@playwright/test';

import { EUR_FALLBACK } from '@/lib/money/currencies';
import { checkPriceInput, formatPriceInput, parsePriceInput } from '@/lib/money/price-input';
import type { CurrencyDefinition } from '@/lib/money/types';

const CHF: CurrencyDefinition = {
  code: 'CHF',
  minorUnits: 2,
  symbol: 'CHF',
  short: 'Fr.',
  ascii: 'CHF',
  roundingStep: 0.05,
  format: { decimalSeparator: '.', groupSeparator: "'", symbolFirst: true },
};

test.describe('formatPriceInput', () => {
  test('uses the decimal separator of the currency', () => {
    expect(formatPriceInput(4.5, EUR_FALLBACK)).toBe('4,50');
    expect(formatPriceInput(4.5, CHF)).toBe('4.50');
  });

  test('no group separators while editing, empty for non-numbers', () => {
    expect(formatPriceInput(1234.5, EUR_FALLBACK)).toBe('1234,50');
    expect(formatPriceInput('x', CHF)).toBe('');
    expect(formatPriceInput('3,5', EUR_FALLBACK)).toBe('3,50');
  });
});

test.describe('parsePriceInput', () => {
  test('accepts comma and dot as decimal separator', () => {
    expect(parsePriceInput('4,35', EUR_FALLBACK)).toBe(4.35);
    expect(parsePriceInput('4.35', EUR_FALLBACK)).toBe(4.35);
    expect(parsePriceInput('4,35', CHF)).toBe(4.35);
  });

  test('strips group separators, the last separator is the decimal one', () => {
    expect(parsePriceInput("1'234.50", CHF)).toBe(1234.5);
    expect(parsePriceInput('1’234.50', CHF)).toBe(1234.5);
    expect(parsePriceInput('1 234,50', EUR_FALLBACK)).toBe(1234.5);
    expect(parsePriceInput('1.234,50', EUR_FALLBACK)).toBe(1234.5);
    expect(parsePriceInput('1,234.50', EUR_FALLBACK)).toBe(1234.5);
    expect(parsePriceInput('1.234', EUR_FALLBACK)).toBe(1234);
  });

  test('returns null for unparseable input', () => {
    expect(parsePriceInput('', EUR_FALLBACK)).toBeNull();
    expect(parsePriceInput('abc', EUR_FALLBACK)).toBeNull();
    expect(parsePriceInput('1,2,3x', CHF)).toBeNull();
  });

  test('CHF rejects off-step amounts, accepts the 0.05 step', () => {
    expect(parsePriceInput('4.33', CHF)).toBeNull();
    expect(parsePriceInput('4.35', CHF)).toBe(4.35);
    expect(checkPriceInput('4.33', CHF)).toEqual({ ok: false, error: 'notOnStep', value: 4.33 });
    expect(checkPriceInput('abc', CHF)).toEqual({ ok: false, error: 'invalid' });
    expect(checkPriceInput('4.35', CHF)).toEqual({ ok: true, value: 4.35 });
  });

  test('ignores the currency label in front of or behind the amount', () => {
    expect(parsePriceInput('4,50 €', EUR_FALLBACK)).toBe(4.5);
    expect(parsePriceInput('€4.50', EUR_FALLBACK)).toBe(4.5);
    expect(parsePriceInput('CHF 4.50', CHF)).toBe(4.5);
    expect(parsePriceInput('Fr. 4.50', CHF)).toBe(4.5);
    expect(parsePriceInput('4.50 Fr.', CHF)).toBe(4.5);
  });

  test('EUR accepts every cent', () => {
    expect(parsePriceInput('4,33', EUR_FALLBACK)).toBe(4.33);
  });
});

test.describe('lenient price notation', () => {
  test('EUR: trailing dash and currency words', () => {
    expect(parsePriceInput('5,-', EUR_FALLBACK)).toBe(5);
    expect(parsePriceInput('5.-', EUR_FALLBACK)).toBe(5);
    expect(parsePriceInput('5.\u2013', EUR_FALLBACK)).toBe(5);
    expect(parsePriceInput('4,50 Euro', EUR_FALLBACK)).toBe(4.5);
  });

  test('CHF: Fr. and dash notation', () => {
    expect(parsePriceInput('5.-', CHF)).toBe(5);
    expect(parsePriceInput('Fr. 5.-', CHF)).toBe(5);
  });

  test('garbage stays invalid', () => {
    expect(checkPriceInput('abc', EUR_FALLBACK)).toEqual({ ok: false, error: 'invalid' });
    expect(checkPriceInput('-', EUR_FALLBACK)).toEqual({ ok: false, error: 'invalid' });
  });
});
