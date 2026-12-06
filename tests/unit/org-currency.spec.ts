import { expect, test } from '@playwright/test';

import { CURRENCIES, REGISTRY_CURRENCY_CODES, allowedCurrencies, defaultCurrency } from '@/config/org-options';
import { flattenApiErrorParams } from '@/hooks/use-api-error-message';
import de from '@/messages/de.json';
import en from '@/messages/en.json';

test.describe('Org currency follows the country', () => {
  test('allowedCurrencies mirrors the API', () => {
    expect(allowedCurrencies('CH')).toEqual(['CHF']);
    expect(allowedCurrencies('ch')).toEqual(['CHF']);
    expect(allowedCurrencies('DE')).toEqual(['EUR']);
    expect(allowedCurrencies('AT')).toEqual(['EUR']);
    expect(allowedCurrencies('FR')).toEqual(['EUR']);
    expect(allowedCurrencies('')).toEqual(['EUR']);
    expect(allowedCurrencies(null)).toEqual(['EUR']);
  });

  test('defaultCurrency is the first allowed one', () => {
    expect(defaultCurrency('CH')).toBe('CHF');
    expect(defaultCurrency('DE')).toBe('EUR');
    expect(defaultCurrency(undefined)).toBe('EUR');
  });

  test('registry has EUR and CHF, no USD', () => {
    expect(REGISTRY_CURRENCY_CODES).toEqual(['EUR', 'CHF']);
    expect(CURRENCIES.map((o) => o.value)).toEqual(['EUR', 'CHF']);
  });

  test('API error messages exist in de and en', () => {
    for (const messages of [de, en]) {
      expect(messages.apiErrors.CURRENCY_NOT_ALLOWED).toContain('{allowed}');
      expect(messages.apiErrors.CURRENCY_LOCKED).toContain('{currency}');
    }
  });

  test('list params are joined for the message', () => {
    expect(flattenApiErrorParams({ currency: 'USD', country: 'CH', allowed: ['CHF', 'EUR'] })).toEqual({
      currency: 'USD',
      country: 'CH',
      allowed: 'CHF, EUR',
    });
  });
});
