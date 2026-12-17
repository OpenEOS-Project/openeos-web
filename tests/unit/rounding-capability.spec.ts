import { expect, test } from '@playwright/test';

import {
  cashAmount,
  isCashReceivedValid,
  isManualDiscountValid,
  methodDue,
} from '@/app/[locale]/device/pos/utils/checkout-money';
import { mergeOpenTables } from '@/app/[locale]/device/pos/utils/tables';
import { hasCapability } from '@/lib/api-capabilities';
import { effectiveCurrency, EUR_FALLBACK } from '@/lib/money/currencies';
import { splitPartFor } from '@/lib/money/split-parts';
import { checkPriceInput } from '@/lib/money/price-input';
import type { CurrencyDefinition } from '@/lib/money/types';
import type { ParkedCart } from '@/stores/cart-store';

/*
 * Rundung nur mit der Fähigkeit `rounding`: eine API ohne Rundung (oder ein
 * Rollback dorthin) bucht centgenau. Die Oberfläche rechnet dann mit dem
 * Schritt 0.01, und alle Rundungs- und Schrittprüfungen sind wirkungslos.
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

const withRounding = { currency: CHF, capabilities: ['currency', 'tax-rates', 'rounding'] };
const withoutRounding = { currency: CHF, capabilities: ['currency', 'tax-rates'] };

test.describe('effectiveCurrency', () => {
  test('keeps the currency step when the API reports rounding', () => {
    expect(hasCapability(withRounding, 'rounding')).toBe(true);
    expect(effectiveCurrency(withRounding)).toBe(CHF);
  });

  test('falls back to 0.01 without the capability, everything else stays', () => {
    for (const org of [withoutRounding, { currency: CHF }, { currency: CHF, capabilities: null }]) {
      const currency = effectiveCurrency(org);
      expect(currency).toEqual({ ...CHF, roundingStep: 0.01 });
    }
    // der Deskriptor der Organisation bleibt unverändert
    expect(CHF.roundingStep).toBe(0.05);
  });

  test('EUR and missing organizations are the fallback as before', () => {
    expect(effectiveCurrency(null)).toBe(EUR_FALLBACK);
    expect(effectiveCurrency(undefined)).toBe(EUR_FALLBACK);
    expect(effectiveCurrency({})).toBe(EUR_FALLBACK);
    expect(effectiveCurrency({ currency: EUR_FALLBACK, capabilities: [] })).toBe(EUR_FALLBACK);
  });
});

test.describe('without the capability the till computes as before', () => {
  const plain = effectiveCurrency(withoutRounding);

  test('cash is not rounded, open tables are exact', () => {
    expect(methodDue([12.33], 0, 'cash', plain)).toBe(12.33);
    expect(methodDue([12.33], 0, 'cash', CHF)).toBe(12.35);
    expect(cashAmount(12.33, plain)).toBe(12.33);
    const parked = {
      'ev:togo': {
        context: { kind: 'togo' },
        updatedAt: 1,
        appliedVouchers: [],
        pfandReturns: [],
        items: [{ id: 'i', quantity: 1, unitPrice: 12.33, pfandType: null, refillCount: 0 }],
      },
    } as unknown as Record<string, ParkedCart>;
    expect(mergeOpenTables([], parked, 'ev', false, plain)[0].amount).toBe(12.33);
  });

  test('no step checks for prices, cash and discount', () => {
    expect(checkPriceInput('4.33', plain)).toEqual({ ok: true, value: 4.33 });
    expect(isCashReceivedValid(4.33, plain)).toBe(true);
    expect(isManualDiscountValid(2.33, plain)).toBe(true);
  });

  test('cash split parts are the sum of the selected items', () => {
    expect(splitPartFor(4.33, 'cash', plain.roundingStep)).toBe(4.33);
    expect(splitPartFor(4.33, 'cash', CHF.roundingStep)).toBe(4.35);
  });
});
