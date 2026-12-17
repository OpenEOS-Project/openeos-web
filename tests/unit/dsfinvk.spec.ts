import { expect, test } from '@playwright/test';

import {
  applyAmountKey,
  businessDateOf,
  cashbookActionsFor,
  cashDifference,
  centsInputToEuros,
  differenceTone,
  fallbackFilename,
  isValidRange,
  isValidTaxNumber,
  isValidVatId,
  missingMasterData,
  normalizeVatId,
  openingBalancePrefill,
  rangeIncludesToday,
  salesGrossCents,
  summaryRows,
} from '@/lib/dsfinvk';
import { filenameFromDisposition } from '@/lib/api-client';

import { inTimeZone, TIME_ZONES } from './helpers';

test.describe('business day (6–6 Uhr, Berlin)', () => {
  for (const zone of TIME_ZONES) {
    test(`counts the night to the previous day in ${zone}`, () => {
      inTimeZone(zone, () => {
        // 03.11.2026 05:59 Berlin (Winterzeit, UTC+1) → noch der 02.11.
        expect(businessDateOf(new Date('2026-11-03T04:59:00Z'))).toBe('2026-11-02');
        // 06:00 Berlin → der 03.11.
        expect(businessDateOf(new Date('2026-11-03T05:00:00Z'))).toBe('2026-11-03');
        // Sommerzeit (UTC+2): 05:30 Berlin am 01.07. → 30.06.
        expect(businessDateOf(new Date('2026-07-01T03:30:00Z'))).toBe('2026-06-30');
        // Jahreswechsel
        expect(businessDateOf(new Date('2027-01-01T02:00:00Z'))).toBe('2026-12-31');
      });
    });
  }

  test('ranges', () => {
    const now = new Date('2026-11-03T12:00:00Z');
    expect(rangeIncludesToday('2026-11-01', '2026-11-03', now)).toBe(true);
    expect(rangeIncludesToday('2026-11-01', '2026-11-02', now)).toBe(false);
    expect(isValidRange('2026-11-01', '2026-11-03')).toBe(true);
    expect(isValidRange('2026-11-04', '2026-11-03')).toBe(false);
    expect(isValidRange('', '2026-11-03')).toBe(false);
    expect(fallbackFilename('dsfinvk', '2026-11-03', '2026-11-03')).toBe('dsfinvk_2026-11-03.zip');
    expect(fallbackFilename('tse', '2026-11-01', '2026-11-03')).toBe('tse-export_2026-11-01_2026-11-03.zip');
  });
});

test.describe('tax details', () => {
  test('VAT ID: two letters and digits, uppercase without spaces', () => {
    expect(normalizeVatId(' de 123 456 789 ')).toBe('DE123456789');
    expect(isValidVatId('de123456789')).toBe(true);
    expect(isValidVatId('DE12345678')).toBe(false);
    expect(isValidVatId('ATU12345678')).toBe(true);
    expect(isValidVatId('123456789')).toBe(false);
    expect(isValidVatId('')).toBe(true);
    // Land ohne Schweizer Format ändert nichts
    expect(isValidVatId('DE123456789', 'DE')).toBe(true);
    expect(isValidVatId('DE12345678', 'DE')).toBe(false);
  });

  test('VAT ID Switzerland: CHE-123.456.789 followed by MWST, TVA or IVA', () => {
    expect(isValidVatId('CHE-123.456.789 MWST', 'CH')).toBe(true);
    expect(isValidVatId('CHE-123.456.789 TVA', 'CH')).toBe(true);
    expect(isValidVatId('CHE-123.456.789 IVA', 'CH')).toBe(true);
    expect(isValidVatId('che-123.456.789mwst', 'CH')).toBe(true);
    expect(isValidVatId('CHE-123.456.789 VAT', 'CH')).toBe(false);
    // Ohne Zusatz (so haben viele Vereine sie gespeichert): gültig, gilt als MWST.
    expect(isValidVatId('CHE-123.456.789', 'CH')).toBe(true);
    expect(isValidVatId('che123456789', 'CH')).toBe(true);
    expect(isValidVatId('CHE-123.456.78', 'CH')).toBe(false);
    expect(isValidVatId('DE123456789', 'CH')).toBe(false);
    expect(isValidVatId('', 'CH')).toBe(true);
    expect(isValidVatId('CHE-123.456.789 MWST', 'DE')).toBe(false); // nur mit Schweizer Format für CH
  });

  test('normalizeVatId prints the Swiss number like the API', () => {
    expect(normalizeVatId('che123456789mwst', 'CH')).toBe('CHE-123.456.789 MWST');
    // Ohne Zusatz speichert die API (vat-number.ts) „MWST“ dazu; TVA/IVA bleiben.
    expect(normalizeVatId('CHE-123.456.789', 'CH')).toBe('CHE-123.456.789 MWST');
    expect(normalizeVatId('CHE-123.456.789 TVA', 'CH')).toBe('CHE-123.456.789 TVA');
    for (const input of ['CHE-123.456.789', 'che 123 456 789 iva', 'CHE-123.456.789 MWST']) {
      const saved = normalizeVatId(input, 'CH');
      expect(normalizeVatId(saved, 'CH')).toBe(saved);
      expect(isValidVatId(saved, 'CH')).toBe(true);
    }
    expect(normalizeVatId('CHE-123.456.789 VAT', 'CH')).toBe('CHE-123.456.789VAT');
    expect(normalizeVatId(' de 123 456 789 ', 'DE')).toBe('DE123456789');
  });

  test('tax number: 10–13 digits with separators', () => {
    expect(isValidTaxNumber('12/345/67890')).toBe(true);
    expect(isValidTaxNumber('2181508150')).toBe(true);
    expect(isValidTaxNumber('12/345')).toBe(false);
    expect(isValidTaxNumber('DE123456789')).toBe(false);
    expect(isValidTaxNumber('')).toBe(true);
  });

  test('missing master data like the API', () => {
    const address = { contact: { address: 'Weg 1', zipCode: '12345', city: 'Ort' } };
    expect(missingMasterData({})).toEqual(['taxNumber', 'street', 'zip', 'city']);
    // Deutschland (auch ohne Land): die USt-IdNr. ersetzt die Steuernummer nicht.
    expect(missingMasterData({ vatId: 'DE123456789', ...address }, 'DE')).toEqual(['taxNumber']);
    expect(missingMasterData({ vatId: 'DE123456789', ...address })).toEqual(['taxNumber']);
    expect(missingMasterData({ taxNumber: '12/345/67890', vatId: 'DE123456789', ...address }, 'DE')).toEqual([]);
    expect(missingMasterData({ taxNumber: '1234', ...address }, 'DE')).toEqual(['taxNumber']);
    // Andere Länder: Steuernummer oder USt-IdNr.
    expect(missingMasterData({ vatId: 'ATU12345678', ...address }, 'AT')).toEqual([]);
    expect(missingMasterData({ taxNumber: '12/345/67890', contact: { address: ' ', city: 'Ort' } })).toEqual([
      'street',
      'zip',
    ]);
  });
});

test.describe('cash book', () => {
  test('keypad input in cents', () => {
    expect(applyAmountKey('', '1')).toBe('1');
    expect(applyAmountKey('15', '00')).toBe('1500');
    expect(applyAmountKey('0', '5')).toBe('5');
    expect(applyAmountKey('1500', 'backspace')).toBe('150');
    expect(applyAmountKey('9999999', '9')).toBe('9999999');
    expect(centsInputToEuros('15000')).toBe(150);
    expect(centsInputToEuros('')).toBe(0);
  });

  test('difference counted − expected', () => {
    expect(cashDifference(150.1, 150.3)).toBe(-0.2);
    expect(differenceTone(cashDifference(150.1, 150.3))).toBe('minus');
    expect(differenceTone(cashDifference(160, 150))).toBe('plus');
    expect(differenceTone(cashDifference(0.3, 0.1 + 0.2))).toBe('zero');
  });

  test('summary rows show outflows negative', () => {
    const rows = summaryRows({
      openingBalance: 150,
      deposits: 50,
      withdrawals: -100,
      cashSales: 71.6,
      cashRefunds: -3,
      pfandPayouts: 2,
      differences: -0.5,
      expected: 170.1,
      lastCount: null,
    });
    expect(rows.map((r) => r.value)).toEqual([150, 50, -100, 71.6, -3, -2, -0.5]);
  });

  test('summary rows show tip payouts when the API sends them', () => {
    const base = {
      openingBalance: 0,
      deposits: 0,
      withdrawals: 0,
      cashSales: 40,
      cashRefunds: 0,
      pfandPayouts: 0,
      differences: 0,
      expected: 34.8,
      lastCount: null,
    };
    expect(summaryRows(base).some((r) => r.key === 'tipPayouts')).toBe(false);
    const rows = summaryRows({ ...base, tipPayouts: 5.2 });
    expect(rows.find((r) => r.key === 'tipPayouts')?.value).toBe(-5.2);
    expect(rows.map((r) => r.key).indexOf('tipPayouts')).toBe(rows.map((r) => r.key).indexOf('pfandPayouts') + 1);
    expect(summaryRows({ ...base, tipPayouts: 0 }).find((r) => r.key === 'tipPayouts')?.value).toBe(0);
  });

  test('sales revenue leaves out cash movements, deposit and tips', () => {
    const line = (gvTyp: string, grossCents: number) => ({ gvTyp, gvName: '', vatKey: 1, grossCents, netCents: 0, vatCents: 0 });
    expect(
      salesGrossCents({
        byBusinessCase: [
          line('Umsatz', 2400),
          line('Umsatz', 760),
          line('Rabatt', -100),
          line('Pfand', 400),
          line('TrinkgeldAG', 100),
          line('Anfangsbestand', 15000),
          line('Geldtransit', -10000),
          line('DifferenzSollIst', -50),
        ],
      }),
    ).toBe(3060);
  });

  test('filename from Content-Disposition', () => {
    expect(filenameFromDisposition('attachment; filename="dsfinvk_Z1-Z3.zip"')).toBe('dsfinvk_Z1-Z3.zip');
    expect(filenameFromDisposition("attachment; filename*=UTF-8''kasse%20a.zip")).toBe('kasse a.zip');
    expect(filenameFromDisposition(null)).toBeNull();
  });
});

test.describe('cash book: opening balance vs. change', () => {
  const suggestion = { amount: 87.5, fromBusinessDate: '2026-11-09' };

  test('change from the club cash box comes first without a previous count', () => {
    expect(cashbookActionsFor(null)[0]).toBe('deposit');
    expect(cashbookActionsFor(undefined)).toEqual(['deposit', 'opening_balance', 'withdrawal', 'cash_count']);
    expect(cashbookActionsFor(suggestion)).toEqual(['opening_balance', 'deposit', 'withdrawal', 'cash_count']);
  });

  test('prefills only the opening balance with the last count', () => {
    expect(openingBalancePrefill('opening_balance', suggestion)).toBe(87.5);
    expect(openingBalancePrefill('opening_balance', { amount: 0.1 + 0.2, fromBusinessDate: '2026-11-09' })).toBe(0.3);
    expect(openingBalancePrefill('opening_balance', { amount: 0, fromBusinessDate: '2026-11-09' })).toBe(0);
    expect(openingBalancePrefill('deposit', suggestion)).toBeNull();
    expect(openingBalancePrefill('opening_balance', null)).toBeNull();
    expect(openingBalancePrefill(null, suggestion)).toBeNull();
  });
});
