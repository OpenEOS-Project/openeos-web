import { expect, test } from '@playwright/test';

import { buildTotalRows } from '@/utils/order-totals-view';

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
});
