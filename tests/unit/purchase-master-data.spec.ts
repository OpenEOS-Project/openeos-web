import {
  isKassenmeldungAutomatic,
  missingForCheckout,
  needsMandate,
  parseMissingParam,
  validatePurchaseMasterData,
  validateVenue,
} from '@/utils/purchase-master-data';
import { expect, test } from '@playwright/test';

import de from '@/messages/de.json';
import en from '@/messages/en.json';

import { currentPostponement, isMonthlyDeactivation, overdueUnits } from '@/lib/tse';

import type {
  EventTseTerms,
  PurchaseMasterDataStatus,
  PurchaseMasterDataValues,
} from '@/types/billing';

const terms = (offer: EventTseTerms['offer']): EventTseTerms => ({
  offer,
  surcharge: 0,
  missing: [],
  included: null,
  surchargeCharged: null,
});

const status: PurchaseMasterDataStatus = {
  values: { legalName: '', street: '', zip: '', city: '', taxNumber: '', vatId: '' },
  missing: ['legalName', 'street', 'zip', 'city'],
  missingWithTse: ['legalName', 'street', 'zip', 'city', 'taxNumber'],
  country: 'DE',
};

const values = (overrides: Partial<PurchaseMasterDataValues> = {}): PurchaseMasterDataValues => ({
  legalName: 'MV Harmonie e.V.',
  street: 'Hauptstr. 1',
  zip: '12345',
  city: 'Musterstadt',
  taxNumber: '',
  vatId: '',
  ...overrides,
});

test.describe('Pflichtangaben beim Kauf', () => {
  test('mit Cloud-TSE („Alle Funktionen“ oder Bestand mit „Ja“) auch die Steuernummer', () => {
    expect(missingForCheckout(status, terms('included'), null)).toContain('taxNumber');
    expect(missingForCheckout(status, terms('optional'), null)).not.toContain('taxNumber');
    expect(missingForCheckout(status, terms('optional'), false)).not.toContain('taxNumber');
    expect(missingForCheckout(status, terms('optional'), true)).toContain('taxNumber');
    expect(missingForCheckout(status, terms(null), true)).not.toContain('taxNumber');
  });

  test('ältere API ohne masterData: nichts fehlt', () => {
    expect(missingForCheckout(undefined, terms('included'), null)).toEqual([]);
  });

  test('params.missing aus der API lesen', () => {
    expect(parseMissingParam('legalName,taxNumber,unknown')).toEqual(['legalName', 'taxNumber']);
    expect(parseMissingParam(undefined)).toEqual([]);
  });

  test('Formular: Name und Anschrift immer, Steuernummer nur mit TSE, Format DE', () => {
    expect(validatePurchaseMasterData(values(), { withTse: false, country: 'DE' })).toEqual({});
    expect(
      validatePurchaseMasterData(values({ legalName: ' ' }), { withTse: false, country: 'DE' })
    ).toEqual({
      legalName: 'required',
    });
    expect(validatePurchaseMasterData(values(), { withTse: true, country: 'DE' })).toEqual({
      taxNumber: 'taxNumberRequired',
    });
    // Andere Länder: Steuernummer oder USt-IdNr. wie bisher.
    expect(validatePurchaseMasterData(values(), { withTse: true, country: 'AT' })).toEqual({
      taxNumber: 'taxRequired',
    });
    expect(
      validatePurchaseMasterData(values({ taxNumber: '123' }), { withTse: true, country: 'DE' })
    ).toEqual({
      taxNumber: 'taxNumberInvalid',
    });
    expect(
      validatePurchaseMasterData(
        values({ taxNumber: '12/345/67890', taxState: 'BW', vatId: 'DE12' }),
        {
          withTse: true,
          country: 'DE',
        }
      )
    ).toEqual({ vatId: 'vatIdInvalid' });
    // DE mit Cloud-TSE: USt-IdNr. allein reicht nicht mehr (2026-11-30).
    expect(
      validatePurchaseMasterData(values({ vatId: 'de 123456789' }), {
        withTse: true,
        country: 'DE',
      })
    ).toEqual({
      taxNumber: 'taxNumberRequired',
    });
    // Schweiz: UID-Format mit MWST/TVA/IVA, die USt-IdNr. genügt (wie andere Länder).
    expect(validatePurchaseMasterData(values({ vatId: 'CHE-123.456.789 MWST' }), { withTse: true, country: 'CH' })).toEqual({});
    expect(validatePurchaseMasterData(values({ vatId: 'CHE-123.456.789' }), { withTse: true, country: 'CH' })).toEqual({});
    expect(validatePurchaseMasterData(values({ vatId: 'CHE-123.456.789 VAT' }), { withTse: true, country: 'CH' })).toEqual({
      vatId: 'vatIdInvalidCh',
    });
    expect(
      validatePurchaseMasterData(values({ taxNumber: '12/345/67890' }), {
        withTse: true,
        country: 'DE',
      })
    ).toEqual({
      taxState: 'stateRequired',
    });
    expect(
      validatePurchaseMasterData(values({ taxNumber: '12/345/67890', taxState: 'BY' }), {
        withTse: true,
        country: 'DE',
      })
    ).toEqual({ taxState: 'stateMismatch' });
    expect(
      validatePurchaseMasterData(values({ taxNumber: '12/345/67890', taxState: 'BW' }), {
        withTse: true,
        country: 'DE',
      })
    ).toEqual({});
    // 13-stellig: Bundesland ergibt sich.
    expect(
      validatePurchaseMasterData(values({ taxNumber: '9181081508155' }), {
        withTse: true,
        country: 'DE',
      })
    ).toEqual({});
    expect(
      validatePurchaseMasterData(values({ taxNumber: '218150815012' }), {
        withTse: false,
        country: 'DE',
      })
    ).toEqual({
      taxNumber: 'taxNumberInvalid',
    });
    expect(
      validatePurchaseMasterData(values({ taxNumber: '9181081508155', wIdNr: 'DE123' }), {
        withTse: true,
        country: 'DE',
      })
    ).toEqual({ wIdNr: 'wIdNrInvalid' });
  });

  test('Festort und Auftrag zur Übermittlung', () => {
    expect(validateVenue({ name: '', street: '', zip: '', city: '' }, false)).toEqual({});
    expect(validateVenue({ name: 'Festplatz', street: '', zip: '1', city: 'X' }, true)).toEqual({
      street: 'required',
    });
    const withMandate = (s: 'none' | 'granted' | 'revoked'): PurchaseMasterDataStatus => ({
      ...status,
      mandate: { status: s, version: '2026-11-30', text: 'OpenEOS übermittelt …' },
    });
    expect(needsMandate(withMandate('none'), true)).toBe(true);
    expect(needsMandate(withMandate('none'), false)).toBe(false);
    expect(needsMandate(withMandate('granted'), true)).toBe(false);
    // Widerrufen: der nächste Kauf mit Cloud-TSE fragt erneut.
    expect(needsMandate(withMandate('revoked'), true)).toBe(true);
    expect(needsMandate(withMandate('revoked'), false)).toBe(false);
    expect(needsMandate({ ...withMandate('none'), country: 'AT' }, true)).toBe(false);
    // Ältere API ohne `mandate`: nie fragen.
    expect(needsMandate(status, true)).toBe(false);
    // Ohne automatische Kassenmeldung: nie fragen, auch nach Widerruf.
    const manual = (s: 'none' | 'granted' | 'revoked') => ({
      ...withMandate(s),
      kassenmeldung: { automatic: false },
    });
    expect(needsMandate(manual('none'), true)).toBe(false);
    expect(needsMandate(manual('revoked'), true)).toBe(false);
    expect(isKassenmeldungAutomatic(manual('none'))).toBe(false);
    // Mit automatischer Kassenmeldung wie bisher.
    expect(needsMandate({ ...withMandate('none'), kassenmeldung: { automatic: true } }, true)).toBe(
      true
    );
    // Ältere API ohne `kassenmeldung`: wie bisher (automatisch).
    expect(isKassenmeldungAutomatic(withMandate('none'))).toBe(true);
    expect(isKassenmeldungAutomatic(undefined)).toBe(true);
    expect(parseMissingParam('taxState,transmissionMandate')).toEqual([
      'taxState',
      'transmissionMandate',
    ]);
  });
});

test.describe('Cloud-TSE: Abmeldung zum Monatsende', () => {
  const postponement = {
    at: '2026-11-30T19:00:00.000Z',
    from: '2026-11-30T19:00:00.000Z',
    to: '2026-12-31T19:00:00.000Z',
    reason: 'paid_event_running' as const,
    extraMonth: '2026-12',
    events: [
      { id: 'e1', name: 'Nikolausparty', startDate: '2026-11-30T17:00:00.000Z', endDate: null },
    ],
  };

  test('aktuelle Verschiebung nur, wenn sie zum Termin passt', () => {
    expect(
      currentPostponement({
        plannedDeactivationAt: '2026-12-31T19:00:00.000Z',
        postponements: [postponement],
      })
    ).toEqual(postponement);
    expect(
      currentPostponement({
        plannedDeactivationAt: '2027-01-31T19:00:00.000Z',
        postponements: [postponement],
      })
    ).toBeNull();
    expect(currentPostponement({ plannedDeactivationAt: null, postponements: [] })).toBeNull();
  });

  test('Abmeldegrund und überfällige TSEs', () => {
    expect(isMonthlyDeactivation('monthly_cycle')).toBe(true);
    expect(isMonthlyDeactivation('per_event_cycle')).toBe(true);
    expect(isMonthlyDeactivation('manual')).toBe(false);
    expect(
      overdueUnits([{ deactivationOverdue: true }, { deactivationOverdue: false }])
    ).toHaveLength(1);
  });
});

test('every master-data error key has a message in both languages', () => {
  for (const messages of [de, en]) {
    const errors = messages.events.checkout.masterData.errors as Record<string, string>;
    for (const key of ['vatIdInvalid', 'vatIdInvalidCh'] as const) expect(errors[key], key).toBeTruthy();
    expect(errors.vatIdInvalidCh).toContain('CHE-123.456.789');
    expect((messages.integrations.tse.masterData as Record<string, string>).vatIdInvalidCh).toContain('CHE-123.456.789');
  }
});
