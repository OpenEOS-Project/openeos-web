import { expect, test } from '@playwright/test';

import {
  CURRENCIES,
  REGISTRY_CURRENCY_CODES,
  allowedCurrencies,
  countryChangeBody,
  countryChangeCurrencyField,
  currencyOverrideBody,
  currencySelectOptions,
  defaultCurrency,
  isCurrencyLockedError,
  overrideCurrencies,
} from '@/config/org-options';
import { ApiException } from '@/types/api';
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

  test('country change: currency field only when the default currency differs, only allowed options', () => {
    expect(countryChangeCurrencyField('CH', true, 'EUR')).toEqual({ show: true, options: ['CHF'], preset: 'CHF' });
    expect(countryChangeCurrencyField('DE', true, 'CHF')).toEqual({ show: true, options: ['EUR'], preset: 'EUR' });
    expect(countryChangeCurrencyField('AT', true, 'EUR').show).toBe(false);
    expect(countryChangeCurrencyField('CH', false, 'EUR').show).toBe(false);
    expect(countryChangeCurrencyField('', true, 'EUR').show).toBe(false);
    // nach dem Speichern gilt die neue Währung: CHF -> kein Feld mehr für CH
    expect(countryChangeCurrencyField('CH', true, 'CHF').show).toBe(false);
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

/*
 * Wie die API: keine andere Währung als EUR für deutsche
 * Organisationen, nach Geldbewegung nur mit ausdrücklicher Bestätigung.
 */
test.describe('Currency override (support)', () => {
  test('German organizations (and those without a country) only get EUR', () => {
    expect(overrideCurrencies('DE')).toEqual(['EUR']);
    expect(overrideCurrencies('de')).toEqual(['EUR']);
    expect(overrideCurrencies(null)).toEqual(['EUR']);
    expect(overrideCurrencies('')).toEqual(['EUR']);
    expect(overrideCurrencies('AT')).toEqual(['EUR', 'CHF']);
    expect(overrideCurrencies('CH')).toEqual(['EUR', 'CHF']);
  });

  test('confirmMoneyMoved is only sent once the support confirmed it', () => {
    expect(currencyOverrideBody({ currency: 'CHF', reason: 'Antrag' })).toEqual({ currency: 'CHF', reason: 'Antrag' });
    expect(currencyOverrideBody({ currency: 'CHF', reason: 'Antrag', confirmMoneyMoved: false })).toEqual({
      currency: 'CHF',
      reason: 'Antrag',
    });
    expect(currencyOverrideBody({ currency: 'CHF', reason: 'Antrag', confirmMoneyMoved: true })).toEqual({
      currency: 'CHF',
      reason: 'Antrag',
      confirmMoneyMoved: true,
    });
    expect(
      countryChangeBody({ country: 'CH', reason: 'Umzug', currencyCapable: true, currency: 'CHF', confirmMoneyMoved: true }),
    ).toEqual({ country: 'CH', currency: 'CHF', reason: 'Umzug', confirmMoneyMoved: true });
    // Ohne Währungsfeld oder ohne die Fähigkeit nie.
    expect(
      countryChangeBody({ country: 'AT', reason: 'Umzug', currencyCapable: true, currency: null, confirmMoneyMoved: true }),
    ).toEqual({ country: 'AT', reason: 'Umzug' });
    expect(
      countryChangeBody({ country: 'CH', reason: 'Umzug', currencyCapable: false, currency: 'CHF', confirmMoneyMoved: true }),
    ).toEqual({ country: 'CH', reason: 'Umzug' });
  });

  test('409 CURRENCY_LOCKED asks for the confirmation', () => {
    expect(isCurrencyLockedError(new ApiException('CONFLICT', 'x', 409, undefined, 'CURRENCY_LOCKED'))).toBe(true);
    expect(isCurrencyLockedError(new ApiException('VALIDATION_ERROR', 'x', 400, undefined, 'CURRENCY_NOT_ALLOWED'))).toBe(false);
    expect(isCurrencyLockedError(null)).toBe(false);
    for (const messages of [de, en]) {
      expect(messages.organizations.operatingMode.confirmMoneyMoved).toContain('{currency}');
    }
  });
});

test.describe('Currency select options', () => {
  test('only the listed codes, in registry order', () => {
    expect(currencySelectOptions(['CHF', 'EUR']).map((o) => o.value)).toEqual(['EUR', 'CHF']);
    expect(currencySelectOptions(['EUR'], 'EUR').map((o) => o.value)).toEqual(['EUR']);
  });

  test('a stored registry currency outside the allowed codes stays visible', () => {
    expect(currencySelectOptions(['EUR'], 'CHF').map((o) => o.value)).toEqual(['EUR', 'CHF']);
  });

  test('a stored currency outside the registry (e.g. USD) is shown with its code, not as Euro', () => {
    expect(currencySelectOptions(['EUR'], 'USD')).toEqual([
      { value: 'EUR', label: '€ Euro' },
      { value: 'USD', label: 'USD' },
    ]);
    expect(currencySelectOptions(['EUR', 'CHF'], 'USD').map((o) => o.value)).toEqual(['EUR', 'CHF', 'USD']);
  });
});
