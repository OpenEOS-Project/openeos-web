import { expect, test } from '@playwright/test';

import { activeDiscountOf, promoCampaignState, promoPath } from '../../src/lib/promo';

const organization = (discountPercent: unknown, discountValidUntil: string | null) =>
  ({ discountPercent, discountValidUntil, settings: { timezone: 'Europe/Berlin' } }) as never;

test('organization discount applies through its last day', () => {
  const org = organization('30.00', '2027-12-22');
  expect(activeDiscountOf(org, new Date('2027-12-22T22:30:00Z'))).toEqual({
    percent: 30,
    validUntil: '2027-12-22',
  });
  expect(activeDiscountOf(org, new Date('2027-12-22T23:30:00Z'))).toBeNull();
  expect(activeDiscountOf(organization(10, null))).toEqual({ percent: 10, validUntil: null });
  expect(activeDiscountOf(organization('0.00', null))).toBeNull();
  expect(activeDiscountOf(null)).toBeNull();
});

test('campaign state', () => {
  const now = new Date('2026-12-22T10:00:00Z');
  const base = { isActive: true, redeemableUntil: '2026-12-22', maxRedemptions: 2, redemptions: 1 };
  expect(promoCampaignState(base, now)).toBe('active');
  expect(promoCampaignState({ ...base, isActive: false }, now)).toBe('inactive');
  expect(promoCampaignState({ ...base, redeemableUntil: '2026-12-21' }, now)).toBe('expired');
  expect(promoCampaignState({ ...base, redemptions: 2 }, now)).toBe('full');
});

test('link path escapes the code', () => {
  expect(promoPath('abc-123')).toBe('/aktion/abc-123');
  expect(promoPath('a/b?c')).toBe('/aktion/a%2Fb%3Fc');
});
