import { orderSplitItemSum, splitPartFor } from '@/lib/money/split-parts';
import vectors from '@/lib/money/rounding-vectors.json';
import { isCashReceivedValid, splitSheetRules } from '@/app/[locale]/device/pos/utils/checkout-money';
import { EUR_FALLBACK } from '@/lib/money/currencies';
import type { CurrencyDefinition } from '@/lib/money/types';
import { expect, test } from '@playwright/test';

/* Teilzahlung nach Positionen: jeder Teil entspricht dem, was die API bucht. */

const item = (id: string, unitPrice: number, quantity = 1, paidQuantity = 0) => ({
  id,
  quantity,
  paidQuantity,
  unitPrice,
  optionsPrice: 0,
  status: 'pending',
});

test.describe('splitPartFor (only cash is rounded)', () => {
  for (const [sums, methods, step, amounts] of vectors.splitParts as [number[], string[], number, number[]][]) {
    test(`Vektor ${sums.join('/')} ${methods.join('/')} @ ${step}`, () => {
      sums.forEach((sum, i) => expect(splitPartFor(sum, methods[i], step)).toBe(amounts[i]));
    });
  }

  test('test_cash rounds like cash, card/SumUp/tokens stay exact', () => {
    expect(splitPartFor(4.33, 'test_cash', 0.05)).toBe(4.35);
    for (const method of ['card', 'sumup_terminal', 'test_card', 'tokens']) {
      expect(splitPartFor(4.33, method, 0.05)).toBe(4.33);
    }
  });
});

test.describe('orderSplitItemSum', () => {
  test('exact sum of the selected items, whatever was paid before', () => {
    const order = (paid: [number, number, number]) => ({
      items: [item('a', 4.32, 1, paid[0]), item('b', 4.32, 1, paid[1]), item('c', 3.68, 1, paid[2])],
    });
    expect(orderSplitItemSum(order([0, 0, 0]), { a: 1 })).toBe(4.32);
    expect(orderSplitItemSum(order([1, 0, 0]), { b: 1 })).toBe(4.32);
    expect(orderSplitItemSum(order([1, 1, 0]), { c: 1 })).toBe(3.68);
    expect(orderSplitItemSum(order([0, 0, 0]), { a: 1, b: 1, c: 1 })).toBe(12.32);
  });

  test('quantity and options price, cancelled items do not count', () => {
    const order = {
      items: [
        { id: 'a', quantity: 3, unitPrice: 4.3, optionsPrice: 0.03, status: 'pending', paidQuantity: 0 },
        { ...item('x', 9.99), status: 'cancelled' },
      ],
    };
    expect(orderSplitItemSum(order, { a: 3, x: 1 })).toBe(12.99);
  });
});

test.describe('isCashReceivedValid', () => {
  const CHF = { roundingStep: 0.05 } as CurrencyDefinition;
  const EUR = { roundingStep: 0.01 } as CurrencyDefinition;
  test('CHF: nur Vielfache von 0.05', () => {
    expect(isCashReceivedValid(10.05, CHF)).toBe(true);
    expect(isCashReceivedValid(10.02, CHF)).toBe(false);
  });
  test('EUR: jeder Cent', () => {
    expect(isCashReceivedValid(10.02, EUR)).toBe(true);
  });
});

test.describe('split sheet rules', () => {
  const SWISS: CurrencyDefinition = {
    code: 'CHF',
    minorUnits: 2,
    symbol: 'CHF',
    short: 'Fr.',
    ascii: 'CHF',
    roundingStep: 0.05,
    format: { decimalSeparator: '.', groupSeparator: "'", symbolFirst: true },
  };

  test('EUR as before: tip offered on card, no zero-part block, clear only with an amount', () => {
    // eine Bestellung nur mit Gratis-Artikeln gewählt (Teil 0) neben einer bezahlten
    expect(splitSheetRules({ parts: [0, 4.5], selectedTotal: 4.5, hasSelection: true }, EUR_FALLBACK)).toEqual({
      allowTip: true,
      hasZeroPart: false,
      canClear: true,
    });
    expect(splitSheetRules({ parts: [0], selectedTotal: 0, hasSelection: true }, EUR_FALLBACK)).toEqual({
      allowTip: true,
      hasZeroPart: false,
      canClear: false,
    });
  });

  test('with rounding (CHF): no tip, a zero part blocks, clear with any selection', () => {
    expect(splitSheetRules({ parts: [0, 4.5], selectedTotal: 4.5, hasSelection: true }, SWISS)).toEqual({
      allowTip: false,
      hasZeroPart: true,
      canClear: true,
    });
    expect(splitSheetRules({ parts: [0], selectedTotal: 0, hasSelection: true }, SWISS).canClear).toBe(true);
    expect(splitSheetRules({ parts: [4.5], selectedTotal: 4.5, hasSelection: true }, SWISS).hasZeroPart).toBe(false);
  });

  test('CHF without the rounding capability (step 0.01) behaves like EUR', () => {
    const plain = { ...SWISS, roundingStep: 0.01 };
    expect(splitSheetRules({ parts: [0, 4.5], selectedTotal: 4.5, hasSelection: true }, plain)).toEqual({
      allowTip: true,
      hasZeroPart: false,
      canClear: true,
    });
  });
});
