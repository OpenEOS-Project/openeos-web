import { expect, test } from '@playwright/test';

import { adminEventRevenueCurrency, formatPlatformMoney, PLATFORM_CURRENCY } from '@/lib/money/platform';
import { formatCurrency } from '@/utils/format';

const plain = (value: string) => value.replace(/[\u00a0\u202f]/g, ' ');

test.describe('platform billing stays EUR', () => {
  test('constant is EUR', () => {
    expect(PLATFORM_CURRENCY).toBe('EUR');
  });

  test('24.99 formats as EUR regardless of an org currency of CHF', () => {
    // Die Organisationswaehrung spielt hier keine Rolle: der Helfer kennt sie nicht.
    expect(plain(formatPlatformMoney(24.99, 'de'))).toBe('24,99 €');
    expect(plain(formatPlatformMoney(24.99, 'en'))).toBe('€24.99');
    expect(formatPlatformMoney(24.99, 'de')).not.toContain('CHF');
  });

  test('de output is byte-identical to the previous literal-EUR call', () => {
    expect(formatPlatformMoney(1234.5, 'de')).toBe(formatCurrency(1234.5, 'de', 'EUR'));
  });

  test('prefers the currency of the billing payload', () => {
    expect(formatPlatformMoney(10, 'de', 'EUR')).toBe(formatCurrency(10, 'de', 'EUR'));
    expect(plain(formatPlatformMoney(10, 'en', 'CHF'))).toContain('CHF');
    expect(formatPlatformMoney(10, 'de', null)).toBe(formatCurrency(10, 'de', 'EUR'));
    expect(formatPlatformMoney(10, 'de', '')).toBe(formatCurrency(10, 'de', 'EUR'));
  });

  test('admin event revenue uses the row currency, else EUR (never the viewer org)', () => {
    expect(adminEventRevenueCurrency({ currency: 'CHF' })).toBe('CHF');
    expect(adminEventRevenueCurrency({})).toBe('EUR');
    expect(adminEventRevenueCurrency({ currency: undefined })).toBe('EUR');
  });
});
