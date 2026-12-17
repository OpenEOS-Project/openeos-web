import { expect, test } from '@playwright/test';

import {
  ADMIN_TAX_LABEL_ORDER,
  adminToday,
  buildCloseTaxRateBody,
  buildCreateTaxRateBody,
  REPLACES_NONE,
  taxRateSeries,
  groupTaxRatesByCountry,
  taxRateStatus,
  type AdminTaxRate,
} from '@/lib/admin-tax-rates';
import de from '@/messages/de.json';
import en from '@/messages/en.json';

function row(partial: Partial<AdminTaxRate> & Pick<AdminTaxRate, 'country' | 'labelKey' | 'validFrom'>): AdminTaxRate {
  return { id: `${partial.country}-${partial.labelKey}-${partial.validFrom}`, rate: 19, validTo: null, ...partial };
}

test.describe('admin tax rates helpers', () => {
  test('groups by country, labels in API order, newest validFrom first', () => {
    const rows = [
      row({ country: 'DE', labelKey: 'reduced', validFrom: '2020-01-01', rate: 7 }),
      row({ country: 'CH', labelKey: 'standard', validFrom: '2018-01-01', validTo: '2024-01-01', rate: 7.7 }),
      row({ country: 'DE', labelKey: 'standard', validFrom: '2007-01-01', validTo: '2020-01-01' }),
      row({ country: 'CH', labelKey: 'standard', validFrom: '2024-01-01', rate: 8.1 }),
      row({ country: 'DE', labelKey: 'standard', validFrom: '2020-01-01' }),
      row({ country: 'CH', labelKey: 'special', validFrom: '2024-01-01', rate: 3.8 }),
    ];
    const groups = groupTaxRatesByCountry(rows);
    expect(groups.map((g) => g.country)).toEqual(['CH', 'DE']);
    expect(groups[0].rates.map((r) => `${r.labelKey}:${r.validFrom}`)).toEqual([
      'standard:2024-01-01',
      'standard:2018-01-01',
      'special:2024-01-01',
    ]);
    expect(groups[1].rates.map((r) => `${r.labelKey}:${r.validFrom}`)).toEqual([
      'standard:2020-01-01',
      'standard:2007-01-01',
      'reduced:2020-01-01',
    ]);
    expect(ADMIN_TAX_LABEL_ORDER).toEqual(['standard', 'reduced', 'special', 'zero', 'zeroNotTaxable', 'exempt']);
  });

  test('does not mutate the input and handles empty', () => {
    const rows = [
      row({ country: 'DE', labelKey: 'zero', validFrom: '2020-01-01' }),
      row({ country: 'AT', labelKey: 'zero', validFrom: '2020-01-01' }),
    ];
    const copy = [...rows];
    groupTaxRatesByCountry(rows);
    expect(rows).toEqual(copy);
    expect(groupTaxRatesByCountry([])).toEqual([]);
  });

  test('status: validFrom inclusive, validTo exclusive', () => {
    const today = '2026-12-07';
    expect(taxRateStatus(row({ country: 'DE', labelKey: 'standard', validFrom: '2026-12-07' }), today)).toBe('open');
    expect(taxRateStatus(row({ country: 'DE', labelKey: 'standard', validFrom: '2026-12-08' }), today)).toBe('upcoming');
    expect(
      taxRateStatus(row({ country: 'DE', labelKey: 'standard', validFrom: '2020-01-01', validTo: '2026-12-07' }), today),
    ).toBe('closed');
    expect(
      taxRateStatus(row({ country: 'DE', labelKey: 'standard', validFrom: '2020-01-01', validTo: '2026-12-08' }), today),
    ).toBe('open');
  });

  test('adminToday uses the Berlin calendar day', () => {
    expect(adminToday(new Date('2026-12-06T23:30:00Z'))).toBe('2026-12-07');
    expect(adminToday(new Date('2026-12-07T12:00:00Z'))).toBe('2026-12-07');
  });

  test('create body: normalized country, rate number with at most 2 decimals, date strings', () => {
    const result = buildCreateTaxRateBody(
      { country: ' ch ', rateText: '8,1', labelKey: 'standard', validFrom: '2027-01-01' },
      '2026-12-07',
    );
    expect(result).toEqual({
      ok: true,
      body: { country: 'CH', rate: 8.1, labelKey: 'standard', validFrom: '2027-01-01' },
    });
    // Serialisiert wie der Request: rate bleibt eine Zahl, kein String.
    expect(JSON.stringify((result as { body: unknown }).body)).toBe(
      '{"country":"CH","rate":8.1,"labelKey":"standard","validFrom":"2027-01-01"}',
    );
    const zero = buildCreateTaxRateBody(
      { country: 'DE', rateText: '0', labelKey: 'zero', validFrom: '2026-12-07' },
      '2026-12-07',
    );
    expect(zero).toMatchObject({ ok: true, body: { rate: 0 } });
    expect(
      buildCreateTaxRateBody({ country: 'DE', rateText: '100', labelKey: 'standard', validFrom: '2026-12-07' }, '2026-12-07'),
    ).toMatchObject({ ok: true });
  });

  test('create body: rejects what the DTO rejects', () => {
    const base = { country: 'DE', rateText: '19', labelKey: 'standard', validFrom: '2027-01-01' };
    const err = (patch: object) => {
      const r = buildCreateTaxRateBody({ ...base, ...patch }, '2026-12-07');
      return r.ok ? null : r.error;
    };
    expect(err({})).toBeNull();
    expect(err({ country: 'XX' })).toBe('country');
    expect(err({ country: '' })).toBe('country');
    expect(err({ rateText: '' })).toBe('rate');
    expect(err({ rateText: 'abc' })).toBe('rate');
    expect(err({ rateText: '7.777' })).toBe('rate');
    expect(err({ rateText: '100.01' })).toBe('rate');
    expect(err({ rateText: '-1' })).toBe('rate');
    expect(err({ labelKey: 'bogus' })).toBe('labelKey');
    expect(err({ validFrom: '' })).toBe('validFrom');
    expect(err({ validFrom: '2027-02-30' })).toBe('validFrom');
    expect(err({ validFrom: '2026-12-06' })).toBe('validFromPast');
  });

  test('close body: validTo after validFrom and not in the past', () => {
    const open = row({ country: 'DE', labelKey: 'standard', validFrom: '2026-01-01' });
    expect(buildCloseTaxRateBody(open, '2027-01-01', '2026-12-07')).toEqual({ ok: true, body: { validTo: '2027-01-01' } });
    expect(buildCloseTaxRateBody(open, '2026-12-07', '2026-12-07')).toMatchObject({ ok: true });
    expect(buildCloseTaxRateBody(open, '', '2026-12-07')).toEqual({ ok: false, error: 'validTo' });
    expect(buildCloseTaxRateBody(open, '2026-01-01', '2026-12-07')).toEqual({ ok: false, error: 'validToBeforeFrom' });
    expect(buildCloseTaxRateBody(open, '2026-12-06', '2026-12-07')).toEqual({ ok: false, error: 'validToPast' });
    const closed = row({ country: 'DE', labelKey: 'standard', validFrom: '2026-01-01', validTo: '2027-01-01' });
    expect(buildCloseTaxRateBody(closed, '2028-01-01', '2026-12-07')).toEqual({ ok: false, error: 'alreadyClosed' });
  });

  test('messages: TAX_RATE_INVALID and label texts exist in de and en', () => {
    type Msgs = {
      apiErrors: Record<string, string>;
      admin: { taxRates: { labels: Record<string, string> } };
      navigation: Record<string, string>;
    };
    for (const m of [de, en] as unknown as Msgs[]) {
      expect(m.apiErrors.TAX_RATE_INVALID).toBeTruthy();
      expect(m.apiErrors.TAX_RATE_NOT_FOUND).toBeTruthy();
      for (const key of ADMIN_TAX_LABEL_ORDER) expect(m.admin.taxRates.labels[key]).toBeTruthy();
      expect(m.navigation.adminTaxRates).toBeTruthy();
    }
  });

  test('create body declares the successor only when rows exist', () => {
    const base = { country: 'CH', rateText: '8,1', labelKey: 'standard', validFrom: '2030-01-01' };
    const existing = [{ id: 'r1' }, { id: 'r2' }];
    const none = buildCreateTaxRateBody(base, '2026-01-01');
    expect(none).toEqual({
      ok: true,
      body: { country: 'CH', rate: 8.1, labelKey: 'standard', validFrom: '2030-01-01' },
    });
    expect(buildCreateTaxRateBody({ ...base, existing: [], replaces: 'r1' }, '2026-01-01')).toEqual(none);
    expect(buildCreateTaxRateBody({ ...base, existing, replaces: 'r2' }, '2026-01-01')).toMatchObject({
      ok: true,
      body: { replacesId: 'r2' },
    });
    const parallel = buildCreateTaxRateBody({ ...base, existing, replaces: REPLACES_NONE }, '2026-01-01');
    expect(parallel).toMatchObject({ ok: true, body: { replacesNone: true } });
    expect(parallel.ok && 'replacesId' in parallel.body).toBe(false);
    expect(buildCreateTaxRateBody({ ...base, existing, replaces: '' }, '2026-01-01')).toEqual({
      ok: false,
      error: 'replaces',
    });
    expect(buildCreateTaxRateBody({ ...base, existing, replaces: 'zzz' }, '2026-01-01')).toEqual({
      ok: false,
      error: 'replaces',
    });
  });

  test('taxRateSeries lists open rows first', () => {
    const rows = [
      row({ country: 'CH', labelKey: 'standard', validFrom: '2018-01-01', validTo: '2024-01-01' }),
      row({ country: 'CH', labelKey: 'standard', validFrom: '2024-01-01' }),
      row({ country: 'CH', labelKey: 'special', validFrom: '2024-01-01' }),
    ];
    expect(taxRateSeries(rows, 'ch', 'standard').map((r) => r.validFrom)).toEqual(['2024-01-01', '2018-01-01']);
  });
});
