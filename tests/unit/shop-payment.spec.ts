import { expect, test } from '@playwright/test';

import { isShopOnlinePaymentReady, shouldWarnShopPayment } from '@/lib/shop-payment';

const sumup = { apiKey: '****1234', merchantCode: 'MC1' };

test.describe('shop online payment readiness', () => {
  test('ready with SumUp enabled and set up', () => {
    expect(isShopOnlinePaymentReady({ integrations: { sumup: { enabled: true } }, sumup })).toBe(true);
  });

  test('not ready without SumUp, switched off or without merchant code', () => {
    expect(isShopOnlinePaymentReady(undefined)).toBe(false);
    expect(isShopOnlinePaymentReady({ sumup })).toBe(false);
    expect(isShopOnlinePaymentReady({ integrations: { sumup: { enabled: true } } })).toBe(false);
    expect(
      isShopOnlinePaymentReady({ integrations: { sumup: { enabled: true } }, sumup: { apiKey: 'x', merchantCode: ' ' } }),
    ).toBe(false);
  });

  test('warns in "Bargeldlos" and "Alle Funktionen" without SumUp, never in "Nur Bons"', () => {
    expect(shouldWarnShopPayment({ operatingMode: 'full', settings: {} })).toBe(true);
    expect(shouldWarnShopPayment({ operatingMode: 'cashless', settings: {} })).toBe(true);
    expect(shouldWarnShopPayment({ operatingMode: 'orders_only', settings: {} })).toBe(false);
    expect(
      shouldWarnShopPayment({ operatingMode: 'full', settings: { integrations: { sumup: { enabled: true } }, sumup } }),
    ).toBe(false);
    expect(shouldWarnShopPayment(null)).toBe(false);
  });
});
