import { expect, test } from '@playwright/test';

import { countryChangeBody } from '@/config/org-options';
import { adminTaxRatesUnsupported } from '@/lib/admin-tax-rates';
import { hasCapability } from '@/lib/api-capabilities';
import { adminApi, apiClient, organizationsApi, taxRatesPath } from '@/lib/api-client';
import {
  legacyTaxRateOptions,
  pfandListShowsVatRate,
  pfandQueriesTaxRates,
  pfandRateSetup,
  taxRatesQueryEnabled,
} from '@/lib/tax-rate-options';
import { ApiException } from '@/types/api';

/*
 * Fähigkeiten der API: ohne `capabilities` an der
 * Organisation (ältere API) schickt die Oberfläche keine neuen Felder und
 * ruft keine neuen Endpunkte auf — sie verhält sich wie vorher.
 */

type Call = { url: string; init: RequestInit };

function mockFetch() {
  const calls: Call[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

test.afterEach(() => apiClient.clearAccessToken());

test.describe('hasCapability', () => {
  test('no source, no list or an empty list: nothing is supported (older API)', () => {
    expect(hasCapability(undefined, 'tax-rates')).toBe(false);
    expect(hasCapability(null, 'currency')).toBe(false);
    expect(hasCapability({}, 'currency')).toBe(false);
    expect(hasCapability({ capabilities: null }, 'currency')).toBe(false);
    expect(hasCapability({ capabilities: [] }, 'tax-rates')).toBe(false);
  });

  test('only listed capabilities count, unknown entries are ignored', () => {
    const org = { capabilities: ['currency', 'tax-rates', 'something-new'] };
    expect(hasCapability(org, 'currency')).toBe(true);
    expect(hasCapability(org, 'tax-rates')).toBe(true);
    expect(hasCapability({ capabilities: ['currency'] }, 'tax-rates')).toBe(false);
  });

  test('a malformed list is treated as missing', () => {
    expect(hasCapability({ capabilities: 'tax-rates' as unknown as string[] }, 'tax-rates')).toBe(false);
  });
});

test.describe('tax rates without the tax-rates capability', () => {
  test('GET …/tax-rates is only queried with the capability and an organization', () => {
    expect(taxRatesQueryEnabled(false, 'org-1')).toBe(false);
    expect(taxRatesQueryEnabled(true, undefined)).toBe(false);
    expect(taxRatesQueryEnabled(true, 'org-1')).toBe(true);
  });

  test('legacy rates are the built-in list, as the forms used them before', () => {
    const de = { country: 'DE', settings: { vatExempt: false } };
    expect(legacyTaxRateOptions(de)).toEqual([
      { rate: 19, labelKey: 'standard' },
      { rate: 7, labelKey: 'reduced' },
      { rate: 0, labelKey: 'zeroNotTaxable' },
    ]);
    // Kleinunternehmer (Standard) und ohne Organisation: nur 0 %.
    expect(legacyTaxRateOptions({ country: 'DE', settings: {} })).toEqual([{ rate: 0, labelKey: 'zero' }]);
    expect(legacyTaxRateOptions(undefined)).toEqual([{ rate: 0, labelKey: 'zero' }]);
    // Land der Anschrift als Rückfall, wie im Produktformular.
    expect(
      legacyTaxRateOptions({ country: null, settings: { vatExempt: false, address: { country: 'AT' } } })[0],
    ).toEqual({ rate: 20, labelKey: 'standard' });
  });

  test('legacy country scope ignores the VAT status', () => {
    expect(legacyTaxRateOptions({ country: 'AT', settings: {} }, 'country').map((o) => o.rate)).toEqual([20, 10, 0]);
    expect(legacyTaxRateOptions({ country: 'US', settings: { vatExempt: false } }, 'country')).toEqual([]);
  });

  test('Pfand without the capability: country rates, always sent, locked while exempt (as before)', () => {
    const setup = pfandRateSetup({
      capable: false,
      organization: { country: 'DE', settings: {} },
      vatExempt: true,
      apiRates: undefined,
      storedRate: null,
    });
    expect(setup).toEqual({
      showField: true,
      editable: false,
      sendRate: true,
      options: [
        { rate: 19, labelKey: 'standard' },
        { rate: 7, labelKey: 'reduced' },
        { rate: 0, labelKey: 'zero' },
      ],
      defaultRate: 19,
      unavailable: false,
    });
    expect(pfandQueriesTaxRates(false, 'DE', false)).toBe(false);
  });

  test('Pfand without the capability keeps a stored rate the list does not have', () => {
    const setup = pfandRateSetup({
      capable: false,
      organization: { country: 'DE', settings: { vatExempt: false } },
      vatExempt: false,
      apiRates: undefined,
      storedRate: 16,
    });
    expect(setup.editable).toBe(true);
    expect(setup.options.at(-1)).toEqual({ rate: 16, labelKey: null });
  });

  test('Pfand with the capability: API rates, no field in Switzerland, nothing sent while exempt', () => {
    const apiRates = [
      { rate: 19, labelKey: 'standard' as const },
      { rate: 0, labelKey: 'zeroNotTaxable' as const },
    ];
    const liable = pfandRateSetup({
      capable: true,
      organization: { country: 'DE' },
      vatExempt: false,
      apiRates,
      storedRate: null,
    });
    expect(liable).toMatchObject({ showField: true, editable: true, sendRate: true, defaultRate: 19, unavailable: false });
    expect(pfandRateSetup({ capable: true, organization: { country: 'DE' }, vatExempt: false, apiRates: undefined, storedRate: null }).unavailable).toBe(true);
    const exempt = pfandRateSetup({ capable: true, organization: { country: 'DE' }, vatExempt: true, apiRates: undefined, storedRate: null });
    expect(exempt).toMatchObject({ showField: true, editable: false, sendRate: false, defaultRate: undefined, unavailable: false });
    const swiss = pfandRateSetup({ capable: true, organization: { country: 'CH' }, vatExempt: false, apiRates, storedRate: null });
    expect(swiss).toMatchObject({ showField: false, sendRate: false });
    expect(pfandQueriesTaxRates(true, 'DE', false)).toBe(true);
    expect(pfandQueriesTaxRates(true, 'CH', false)).toBe(false);
  });

  test('Pfand list keeps the rate column without the capability, also for CH', () => {
    expect(pfandListShowsVatRate(false, 'CH')).toBe(true);
    expect(pfandListShowsVatRate(false, 'DE')).toBe(true);
    expect(pfandListShowsVatRate(true, 'DE')).toBe(true);
    expect(pfandListShowsVatRate(true, 'CH')).toBe(false);
  });

  test('the request path only carries scope=country when asked for', async () => {
    expect(taxRatesPath('org-1')).toBe('/organizations/org-1/tax-rates');
    expect(taxRatesPath('org-1', 'country')).toBe('/organizations/org-1/tax-rates?scope=country');
    const { calls, restore } = mockFetch();
    try {
      await organizationsApi.getTaxRates('org-1');
      await organizationsApi.getTaxRates('org-1', 'country');
    } finally {
      restore();
    }
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toMatch(/\/organizations\/org-1\/tax-rates$/);
    expect(calls[1].url).toMatch(/\/organizations\/org-1\/tax-rates\?scope=country$/);
  });

  test('admin tax-rates page: a 404 means "older API", other errors stay errors', () => {
    expect(adminTaxRatesUnsupported(new ApiException('NOT_FOUND', 'x', 404))).toBe(true);
    expect(adminTaxRatesUnsupported(new ApiException('INTERNAL_ERROR', 'x', 500))).toBe(false);
    expect(adminTaxRatesUnsupported(new Error('x'))).toBe(false);
  });
});

test.describe('country change without the currency capability', () => {
  test('the body is exactly the old one: country and reason, no currency', () => {
    expect(countryChangeBody({ country: 'CH', reason: 'Umzug', currencyCapable: false, currency: 'CHF' })).toEqual({
      country: 'CH',
      reason: 'Umzug',
    });
    expect(countryChangeBody({ country: 'CH', reason: 'Umzug', currencyCapable: true, currency: 'CHF' })).toEqual({
      country: 'CH',
      currency: 'CHF',
      reason: 'Umzug',
    });
    // Feld nicht sichtbar: keine Währung, auch mit der Fähigkeit.
    expect(countryChangeBody({ country: 'AT', reason: 'Umzug', currencyCapable: true, currency: null })).toEqual({
      country: 'AT',
      reason: 'Umzug',
    });
  });

  test('the PATCH request sends only the old fields', async () => {
    const { calls, restore } = mockFetch();
    try {
      await adminApi.setOrganizationCountry(
        'org-1',
        countryChangeBody({ country: 'CH', reason: 'Umzug', currencyCapable: false, currency: 'CHF' }),
      );
    } finally {
      restore();
    }
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\/admin\/organizations\/org-1\/country$/);
    expect(calls[0].init.method).toBe('PATCH');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ country: 'CH', reason: 'Umzug' });
  });
});
