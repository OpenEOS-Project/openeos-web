import { expect, test } from '@playwright/test';

import {
  capReduces,
  cappedPriceOf,
  hasMonthlyCap,
  monthCapRows,
  monthLabel,
  showMonthRows,
} from '@/utils/monthly-cap';

const cap = 149;

test.describe('Monatsdeckel (Kaufdialog)', () => {
  test('ältere API ohne Deckel: nichts anzeigen, voller Preis', () => {
    const price = { price: 300 };
    expect(hasMonthlyCap(price)).toBe(false);
    expect(cappedPriceOf(price)).toBe(300);
    expect(capReduces(price)).toBe(false);
    expect(monthCapRows(price)).toEqual([]);
    expect(showMonthRows(price)).toBe(false);
  });

  test('3 Tage: kein Deckel erreicht, keine Monatszeilen nötig', () => {
    const price = {
      price: 75,
      monthlyCap: cap,
      cappedPrice: 75,
      months: [{ month: '2026-12', days: 3, base: 75, charged: 75 }],
    };
    expect(capReduces(price)).toBe(false);
    expect(monthCapRows(price)[0].state).toBe('full');
    expect(showMonthRows(price)).toBe(false);
  });

  test('12 Tage im Dezember: 149 € (Monatsdeckel)', () => {
    const price = {
      price: 300,
      monthlyCap: cap,
      cappedPrice: 149,
      months: [{ month: '2026-12', days: 12, base: 300, charged: 149 }],
    };
    expect(capReduces(price)).toBe(true);
    expect(cappedPriceOf(price)).toBe(149);
    expect(monthCapRows(price)).toEqual([
      { month: '2026-12', days: 12, base: 300, charged: 149, state: 'capped', paidElsewhere: 0 },
    ]);
    expect(showMonthRows(price)).toBe(true);
  });

  test('anderes Fest im Monat schon bezahlt: Rest bis zum Deckel bzw. nichts', () => {
    const rows = monthCapRows({
      price: 150,
      monthlyCap: cap,
      cappedPrice: 24,
      months: [
        { month: '2026-12', days: 3, base: 75, charged: 24 },
        { month: '2027-01', days: 3, base: 75, charged: 0 },
      ],
    });
    expect(rows.map((r) => [r.state, r.paidElsewhere])).toEqual([
      ['shared', 125],
      ['free', 149],
    ]);
  });

  test('Monatsnamen je Sprache', () => {
    expect(monthLabel('2026-12', 'de')).toBe('Dezember 2026');
    expect(monthLabel('2026-12', 'de-DE')).toBe('Dezember 2026');
    expect(monthLabel('2027-03', 'en')).toBe('March 2027');
  });
});
