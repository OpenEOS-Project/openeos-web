import { expect, test } from '@playwright/test';

import { doneRounding, openRoundingOf } from '@/app/[locale]/device/pos/utils/checkout-money';
import { buildTotalRows, reviewMismatchOf } from '@/utils/order-totals-view';

const labels = {
  subtotal: 'Zwischensumme',
  discount: 'Rabatt',
  pfand: 'Pfand',
  tip: 'Trinkgeld',
  rounding: 'Rundung',
  total: 'Gesamt',
};
const fmt = (n: number) => n.toFixed(2);

test.describe('order totals view', () => {
  test('CHF order with rounding has a Rundung row between tip and total', () => {
    const rows = buildTotalRows({ subtotal: 12.33, tipAmount: 1, roundingAmount: 0.02, total: 13.35 }, labels, fmt);
    expect(rows.map((r) => r.label)).toEqual(['Zwischensumme', 'Trinkgeld', 'Rundung', 'Gesamt']);
    expect(rows.find((r) => r.key === 'rounding')?.value).toBe('0.02');
    expect(rows.at(-1)).toMatchObject({ key: 'total', value: '13.35', strong: true });
  });

  test('order {subtotal 12.33, rounding 0.02, total 12.35} includes a Rundung row', () => {
    const rows = buildTotalRows({ subtotal: 12.33, roundingAmount: 0.02, total: 12.35 }, labels, fmt);
    expect(rows.map((r) => r.label)).toEqual(['Zwischensumme', 'Rundung', 'Gesamt']);
  });

  test('negative rounding keeps its sign', () => {
    const rows = buildTotalRows({ subtotal: 12.32, roundingAmount: -0.02, total: 12.3 }, labels, fmt);
    expect(rows.find((r) => r.key === 'rounding')?.value).toBe('-0.02');
  });

  test('no rounding row when roundingAmount is 0 or missing (EUR)', () => {
    expect(buildTotalRows({ subtotal: 12.33, roundingAmount: 0, total: 12.33 }, labels, fmt).map((r) => r.key)).toEqual([
      'subtotal',
      'total',
    ]);
    expect(buildTotalRows({ subtotal: 12.33, total: 12.33 }, labels, fmt).some((r) => r.key === 'rounding')).toBe(false);
  });

  test('discount (with reason), pfand and tip keep their order', () => {
    const rows = buildTotalRows(
      { subtotal: 10, discountAmount: 2, discountReason: 'Helfer', pfandTotal: 1, tipAmount: 0.5, total: 9.5 },
      labels,
      fmt,
    );
    expect(rows.map((r) => r.key)).toEqual(['subtotal', 'discount', 'pfand', 'tip', 'total']);
    expect(rows[1]).toMatchObject({ label: 'Rabatt (Helfer)', value: '-2.00', negative: true });
  });

  test('doneRounding: booked value wins over the local estimate, open orders add up', () => {
    expect(doneRounding({ fresh: 0.02, open: [] })).toBe(0.02);
    expect(doneRounding({ fresh: 0.02, booked: '0.03', open: [] })).toBe(0.03);
    expect(doneRounding({ fresh: 0.02, booked: 0, open: [] })).toBe(0);
    expect(doneRounding({ fresh: 0, open: [0.02, -0.01, undefined, '0.01'] })).toBe(0.02);
    expect(doneRounding({ fresh: 0, open: [] })).toBe(0);
  });

  test('openRoundingOf: response orders (re-rounded by the API) win over pre-payment orders', () => {
    const local = [{ id: 'a', roundingAmount: 0.02 }];
    const response = [
      { id: 'a', roundingAmount: -0.01 },
      { id: 'b', roundingAmount: 0.03 },
      { id: 'new', roundingAmount: 0.04 },
    ];
    expect(openRoundingOf({ response, local, localIds: ['a'], excludeId: 'new' })).toEqual([-0.01, 0.03]);
    // no response: fall back to the pre-payment open orders only
    expect(openRoundingOf({ response: [], local: [...local, { id: 'x', roundingAmount: 1 }], localIds: ['a'] })).toEqual([0.02]);
  });

  test('reviewMismatchOf reads the API totalMismatch shape', () => {
    expect(
      reviewMismatchOf({ reviewRequired: true, totalMismatch: { expected: 4, due: 4.3, charged: 4, batchId: 'b1' } }),
    ).toEqual({ expected: 4, due: 4.3, charged: 4 });
    expect(reviewMismatchOf({ reviewRequired: true })).toBeNull();
    expect(reviewMismatchOf(undefined)).toBeNull();
    expect(reviewMismatchOf({ totalMismatch: { due: 4.3 } })).toEqual({ expected: null, due: 4.3, charged: null });
  });
});
