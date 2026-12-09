import { orderSplitPart, splitPartAmount } from '@/lib/money/cumulative-split';
import vectors from '@/lib/money/rounding-vectors.json';
import { isCashReceivedValid } from '@/app/[locale]/device/pos/utils/checkout-money';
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

test.describe('splitPartAmount', () => {
  for (const [sums, step, rounding, parts] of vectors.cumulativeSplit as [
    number[],
    number,
    number,
    number[],
  ][]) {
    test(`Vektor ${sums.join('/')} @ ${step}`, () => {
      const allItems = sums.reduce((a, b) => a + b, 0);
      let before = 0;
      sums.forEach((sum, i) => {
        const part = splitPartAmount({
          paidBefore: before,
          current: sum,
          allItems,
          roundingAmount: rounding,
          step,
          settles: i === sums.length - 1,
        });
        expect(part).toBeCloseTo(parts[i], 10);
        before += sum;
      });
    });
  }
});

test.describe('orderSplitPart', () => {
  test('CHF: 4.32, 4.32, 3.68 (Rundung -0.02) einzeln bezahlt -> 4.30, 4.30, 3.70', () => {
    const order = (paid: [number, number, number]) => ({
      roundingAmount: -0.02,
      items: [item('a', 4.32, 1, paid[0]), item('b', 4.32, 1, paid[1]), item('c', 3.68, 1, paid[2])],
    });
    expect(orderSplitPart(order([0, 0, 0]), { a: 1 }, 0.05)).toBe(4.3);
    expect(orderSplitPart(order([1, 0, 0]), { b: 1 }, 0.05)).toBe(4.3);
    expect(orderSplitPart(order([1, 1, 0]), { c: 1 }, 0.05)).toBe(3.7);
  });

  test('EUR: Teil ist die Summe der Positionen', () => {
    const order = { roundingAmount: 0, items: [item('a', 4.32), item('b', 4.32), item('c', 3.68)] };
    expect(orderSplitPart(order, { a: 1 }, 0.01)).toBe(4.32);
    expect(orderSplitPart(order, { a: 1, b: 1 }, 0.01)).toBe(8.64);
    expect(orderSplitPart(order, { a: 1, b: 1, c: 1 }, 0.01)).toBe(12.32);
  });

  test('Mehrfachmenge: 3 x 4.33 (Preis + Optionen), Stueck fuer Stueck', () => {
    // Summe 12.99, gerundet 13.00 -> Rundung +0.01; Teile 4.30 + 4.35 + 4.35 = 13.00
    const base = { id: 'a', quantity: 3, unitPrice: 4.3, optionsPrice: 0.03, status: 'pending' };
    const parts = [0, 1, 2].map((paid) =>
      orderSplitPart({ roundingAmount: 0.01, items: [{ ...base, paidQuantity: paid }] }, { a: 1 }, 0.05),
    );
    expect(parts).toEqual([4.3, 4.35, 4.35]);
    expect(parts.reduce((x, y) => x + y, 0)).toBeCloseTo(13, 10);
  });

  test('stornierte Positionen zaehlen nicht', () => {
    // Summe 4.32 + 1.01 = 5.33, gerundet 5.35 -> Rundung +0.02
    const order = {
      roundingAmount: 0.02,
      items: [item('a', 4.32), { ...item('x', 9.99), status: 'cancelled' }, item('b', 1.01)],
    };
    expect(orderSplitPart(order, { a: 1 }, 0.05)).toBe(4.3);
    expect(orderSplitPart({ ...order, items: [{ ...order.items[0], paidQuantity: 1 }, order.items[1], order.items[2]] }, { b: 1 }, 0.05)).toBe(1.05);
    expect(orderSplitPart(order, { a: 1, b: 1 }, 0.05)).toBe(5.35);
  });

  test('Teil 0: Auswahl erreicht keine Rundungsstufe (nicht abschliessend)', () => {
    const order = { roundingAmount: 0, items: [item('a', 0.02), item('b', 9.98)] };
    expect(orderSplitPart(order, { a: 1 }, 0.05)).toBe(0);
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
