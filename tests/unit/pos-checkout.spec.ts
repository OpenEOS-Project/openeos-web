import { expect, test } from '@playwright/test';

import {
  cartDiscount,
  cartDue,
  cashAmount,
  cashRounding,
  checkoutDue,
  checkoutParts,
  isCashReceivedValid,
  isManualDiscountValid,
  discountSplit,
  discountLimit,
  methodDue,
  moneyPartsAfterTokens,
  parseCustomTip,
  tabDue,
} from '@/app/[locale]/device/pos/utils/checkout-money';
import { mergeOpenTables } from '@/app/[locale]/device/pos/utils/tables';
import { cartPayable, type CartContents, type ParkedCart } from '@/stores/cart-store';
import { EUR_FALLBACK } from '@/lib/money/currencies';
import type { CurrencyDefinition } from '@/lib/money/types';

/*
 * Kasse: Zahlbetrag, den die API bucht. Nur Bargeld wird in CHF auf 0.05
 * gerundet (je Bestellung), Karte und alles andere genau. Reine
 * Hilfsfunktionen; die React-Teile (Pay-Sheet) rufen sie nur auf.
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

test.describe('checkoutDue (exact, whatever the currency)', () => {
  test('goods + pfand - discount + tip, to the cent', () => {
    expect(checkoutDue({ goods: 12.33 })).toBe(12.33);
    expect(checkoutDue({ goods: 10, pfand: 2.33 })).toBe(12.33);
    expect(checkoutDue({ goods: 14.33, discount: 2 })).toBe(12.33);
    expect(checkoutDue({ goods: 12.33, tip: 1 })).toBe(13.33);
  });

  test('never below zero', () => {
    expect(checkoutDue({ goods: 1, discount: 5 })).toBe(0);
  });
});

test.describe('cash vs card due', () => {
  test('cash rounds to 0.05 per order, card is exact (CHF)', () => {
    expect(methodDue([12.33], 0, 'cash', CHF)).toBe(12.35);
    expect(methodDue([12.32], 0, 'cash', CHF)).toBe(12.3);
    expect(methodDue([12.33], 0, 'test_cash', CHF)).toBe(12.35);
    for (const method of ['card', 'sumup_terminal', 'test_card', 'tokens']) {
      expect(methodDue([12.33], 0, method, CHF)).toBe(12.33);
    }
    // je Bestellung gerundet, nicht die Summe: 7.32 -> 7.30, 4.33 -> 4.35
    expect(methodDue([7.32, 4.33], 0, 'cash', CHF)).toBe(11.65);
    expect(methodDue([7.32, 4.33], 0, 'card', CHF)).toBe(11.65);
    expect(methodDue([7.32, 4.32], 0, 'cash', CHF)).toBe(11.6);
    expect(methodDue([7.32, 4.32], 0, 'card', CHF)).toBe(11.64);
  });

  test('EUR: cash and card are the same exact amount', () => {
    expect(methodDue([12.33], 0, 'cash', EUR_FALLBACK)).toBe(12.33);
    expect(methodDue([7.32, 4.33], 0, 'cash', EUR_FALLBACK)).toBe(11.65);
    expect(cashRounding([12.33], 0, 'cash', EUR_FALLBACK)).toBe(0);
  });

  test('an open amount off the 0.05 step stays payable: cash rounds, card exact', () => {
    expect(cashAmount(7.33, CHF)).toBe(7.35);
    expect(cashAmount(7.32, CHF)).toBe(7.3);
    expect(cashRounding([7.33], 0, 'cash', CHF)).toBe(0.02);
    expect(cashRounding([7.32], 0, 'cash', CHF)).toBe(-0.02);
    expect(cashRounding([7.33], 0, 'card', CHF)).toBe(0);
  });

  test('tokens are taken from the first orders, cash rounds what is left per order', () => {
    expect(moneyPartsAfterTokens([5, 7.33], 600)).toEqual([0, 6.33]);
    expect(methodDue([5, 7.33], 600, 'cash', CHF)).toBe(6.35);
    expect(methodDue([5, 7.33], 600, 'card', CHF)).toBe(6.33);
    expect(methodDue([5], 1000, 'cash', CHF)).toBe(0);
  });
});

test.describe('payable due with open orders', () => {
  test('a discount covers the new items first, the rest goes to the open orders', () => {
    expect(discountSplit(3, 10, true)).toEqual({ forNew: 3, forOpen: 0 });
    expect(discountSplit(12, 10, true)).toEqual({ forNew: 10, forOpen: 2 });
    expect(discountSplit(4, 0, false)).toEqual({ forNew: 0, forOpen: 4 });
  });

  test('EUR: a discount may reach the open orders, the amount is computed as before', () => {
    expect(discountLimit(4.33, 7.35, EUR_FALLBACK)).toBe(11.68);
    // gleiche Rechnung wie vorher: offen + Warenkorb + Pfand − Rabatt, auf Cent
    const before = (sentOpen: number, goods: number, pfand: number, discount: number) =>
      Math.max(0, Math.round((sentOpen + goods + pfand - discount) * 100) / 100);
    for (const [sentOpen, goods, pfand, requested, sentDiscountable] of [
      [7.35, 4.33, 0, 10, 7.35],
      [7.35, 4.33, 2, 2, 7.35],
      [12.1, 0, 0, 3, 12.1],
      [0.3, 0.1, 0.2, 0, 0.3],
      [5, 1.15, 0, 20, 4],
    ]) {
      const discount = Math.min(requested, discountLimit(goods, sentDiscountable, EUR_FALLBACK));
      expect(tabDue({ sentOpen, goods, pfand, discount })).toBe(before(sentOpen, goods, pfand, discount));
    }
  });

  test('CHF: a discount reaches open orders too, capped on the step (it is chosen before the payment method)', () => {
    expect(discountLimit(4.35, 7.35, CHF)).toBe(11.7);
    expect(discountLimit(4.33, 7.35, CHF)).toBe(11.65);
    expect(discountLimit(0, 7.33, CHF)).toBe(7.3);
    // genauer Betrag, keine Rundung der neuen Bestellung
    expect(tabDue({ sentOpen: 7.33, goods: 4.33, pfand: 0, discount: 2 })).toBe(9.66);
  });

  test('checkoutParts: per order in payment order, discount from the back, capped per order', () => {
    expect(
      checkoutParts({
        open: [
          { remaining: 7.33, discountable: 7.33 },
          { remaining: 3, discountable: 2 },
        ],
        fresh: 4.33,
        freshDiscountable: 4.33,
        discount: 7,
      }),
    ).toEqual([6.66, 1, 0]);
    expect(checkoutParts({ open: [], fresh: 12.33, freshDiscountable: 12.33, discount: 0 })).toEqual([12.33]);
    expect(checkoutParts({ open: [{ remaining: 7.33, discountable: 7.33 }], fresh: null, freshDiscountable: 0, discount: 0 })).toEqual([7.33]);
  });
});

test.describe('open order plus new order', () => {
  test('exact due; cash rounds each order, card charges exactly', () => {
    const parts = checkoutParts({
      open: [{ remaining: 7.33, discountable: 7.33 }],
      fresh: 4.33,
      freshDiscountable: 4.33,
      discount: 0,
    });
    expect(parts).toEqual([7.33, 4.33]);
    expect(tabDue({ sentOpen: 7.33, goods: 4.33, pfand: 0, discount: 0 })).toBe(11.66);
    expect(methodDue(parts, 0, 'cash', CHF)).toBe(11.7);
    expect(methodDue(parts, 0, 'card', CHF)).toBe(11.66);
    expect(methodDue(parts, 0, 'cash', EUR_FALLBACK)).toBe(11.66);
  });
});

test.describe('custom tip (card only, exact)', () => {
  test('cents, also in CHF', () => {
    expect(parseCustomTip('1,23')).toBe(1.23);
    expect(parseCustomTip('1,25')).toBe(1.25);
    expect(parseCustomTip('')).toBe(0);
    expect(parseCustomTip('abc')).toBe(0);
    expect(parseCustomTip('-2')).toBe(0);
    // genau die bisherige Rechnung Math.round(x * 100) / 100, auch an Binärgrenzen
    for (const raw of ['1.005', '0.285', '2,675', '1.015', '10.555', '0.1', '3']) {
      const parsed = parseFloat(raw.replace(',', '.'));
      expect(parseCustomTip(raw)).toBe(Math.round(parsed * 100) / 100);
    }
  });
});

test.describe('displayed amounts and step checks', () => {
  test('parked-cart amount in the open-tables list is exact', () => {
    const parked = {
      'ev:togo': {
        context: { kind: 'togo' },
        updatedAt: 1,
        appliedVouchers: [],
        pfandReturns: [],
        items: [{ id: 'i', quantity: 1, unitPrice: 12.33, pfandType: null, refillCount: 0 }],
      },
    } as unknown as Record<string, ParkedCart>;
    expect(mergeOpenTables([], parked, 'ev', false, CHF)[0].amount).toBe(12.33);
    expect(mergeOpenTables([], parked, 'ev', false, EUR_FALLBACK)[0].amount).toBe(12.33);
  });

  test('manual discount must be on the step (the method is not chosen yet)', () => {
    expect(isManualDiscountValid(2.5, CHF)).toBe(true);
    expect(isManualDiscountValid(2.33, CHF)).toBe(false);
    expect(isManualDiscountValid(2.33, EUR_FALLBACK)).toBe(true);
  });

  test('cash received must be on the step (CHF), any cent in EUR', () => {
    expect(isCashReceivedValid(10.05, CHF)).toBe(true);
    expect(isCashReceivedValid(10.02, CHF)).toBe(false);
    expect(isCashReceivedValid(10.02, EUR_FALLBACK)).toBe(true);
  });
});

test.describe('cart display uses the pay sheet amount', () => {
  const cart = (unitPrice: number, vouchers: number[], pfand = 0) =>
    ({
      items: [
        {
          id: 'i',
          quantity: 1,
          unitPrice,
          refillCount: 0,
          pfandType: pfand > 0 ? { id: 'p', amount: pfand, vatRate: 19 } : null,
        },
      ],
      appliedVouchers: vouchers.map((amount, i) => ({ uid: `v${i}`, id: `v${i}`, name: 'Bon', amount })),
      pfandReturns: [],
    }) as unknown as CartContents;

  test('CHF: voucher larger than an off-step goods value is capped on the step, the rest is exact', () => {
    const c = cart(4.34, [10]);
    expect(cartDiscount(c, CHF)).toBe(4.3);
    expect(cartDue(c, true, CHF)).toBe(0.04);
    expect(cartDue(c, true, CHF)).toBe(checkoutDue({ goods: 4.34, discount: 4.3 }));
  });

  test('CHF: open tables list shows the same amount', () => {
    const parked = { 'ev:togo': { ...cart(4.34, [10]), context: { kind: 'togo' }, updatedAt: 1 } } as unknown as Record<
      string,
      ParkedCart
    >;
    expect(mergeOpenTables([], parked, 'ev', false, CHF)[0].amount).toBe(0.04);
  });

  test('EUR: exactly the previous cart amount and discount', () => {
    for (const [price, vouchers, pfand] of [
      [4.34, [10], 0],
      [4.34, [1, 0.5], 2],
      [12.1, [], 1.5],
      [0.1, [0.05], 0.2],
    ] as [number, number[], number][]) {
      const c = cart(price, vouchers, pfand);
      for (const chargePfand of [true, false]) {
        expect(cartDue(c, chargePfand, EUR_FALLBACK)).toBe(Math.round(cartPayable(c, chargePfand) * 100) / 100);
      }
      expect(cartDiscount(c, EUR_FALLBACK)).toBe(Math.min(vouchers.reduce((a, b) => a + b, 0), price));
    }
  });
});
