import { kassenmeldungMissingKeys } from '@/utils/kassenmeldung-attention';
import { hasKassenmeldungGaps, kassenmeldungPurchaseGaps } from '@/utils/purchase-master-data';
import { expect, test } from '@playwright/test';

import type { ProviderNotice } from '@/types/tax-office-notifications';

const notice = (over: Partial<ProviderNotice> = {}): ProviderNotice => ({
  id: 'privacy',
  version: '1',
  title: 'Datenschutz-Hinweise der Steuerverwaltung',
  format: 'markdown',
  body: '…',
  bodySha256: 'x',
  requiresAcknowledgement: true,
  url: null,
  acknowledged: false,
  acknowledgedAt: null,
  acknowledgedBy: null,
  ...over,
});

test.describe('Kassenmeldung in the purchase dialog', () => {
  test('asks legal form and unconfirmed notices with automatic Kassenmeldung', () => {
    const gaps = kassenmeldungPurchaseGaps({
      mode: 'automatic',
      legalForm: null,
      notices: [notice(), notice({ id: 'info', requiresAcknowledgement: false })],
    });
    expect(gaps.legalForm).toBe(true);
    expect(gaps.notices.map((n) => n.id)).toEqual(['privacy']);
    expect(hasKassenmeldungGaps(gaps)).toBe(true);
  });

  test('nothing to ask when everything is there, in manual mode or without data', () => {
    const complete = kassenmeldungPurchaseGaps({
      mode: 'automatic',
      legalForm: 'registered_association',
      notices: [notice({ acknowledged: true })],
    });
    expect(hasKassenmeldungGaps(complete)).toBe(false);
    expect(
      hasKassenmeldungGaps(
        kassenmeldungPurchaseGaps({ mode: 'manual', legalForm: null, notices: [notice()] })
      )
    ).toBe(false);
    expect(hasKassenmeldungGaps(kassenmeldungPurchaseGaps(undefined))).toBe(false);
  });

  test('dashboard notice lists the address once and drops unknown keys', () => {
    expect(
      kassenmeldungMissingKeys(['notices', 'street', 'zip', 'legalForm', 'somethingNew'])
    ).toEqual(['address', 'legalForm', 'notices']);
  });
});
