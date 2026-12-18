import { expect, test } from '@playwright/test';

import {
  isVatStatusClosingError,
  smallBusinessLimitsApply,
  smallBusinessNotice,
  vatDialogRates,
  vatDialogTextKeys,
  vatRatesText,
  vatStatusNeedsClosing,
} from '@/lib/vat-status';
import de from '@/messages/de.json';
import en from '@/messages/en.json';
import { ApiException } from '@/types/api';
import type { SmallBusinessStatus } from '@/types/report';

const status = (extra: Partial<SmallBusinessStatus> = {}): SmallBusinessStatus => ({
  vatExempt: true,
  year: 2026,
  currentYearRevenue: 0,
  previousYearRevenue: 0,
  limitCurrentYear: 100000,
  limitPreviousYear: 25000,
  ratio: 0,
  warning: null,
  ...extra,
});

test.describe('Steuerstatus: Wechsel mit Cloud-TSE', () => {
  test('needs the closing flow once a TSE exists or existed', () => {
    expect(vatStatusNeedsClosing(null)).toBe(false);
    expect(vatStatusNeedsClosing({ tseActive: false, tse: null })).toBe(false);
    expect(vatStatusNeedsClosing({ tseActive: true })).toBe(true);
    const summary = { available: true, integrationEnabled: true, active: false, serialNumber: null, clientId: null };
    expect(vatStatusNeedsClosing({ tse: { ...summary, state: 'active' } })).toBe(true);
    expect(vatStatusNeedsClosing({ tse: { ...summary, state: 'deactivated' } })).toBe(true);
    expect(vatStatusNeedsClosing({ tse: { ...summary, state: 'creating' } })).toBe(false);
    expect(vatStatusNeedsClosing({ tse: { ...summary, state: null } })).toBe(false);
  });

  test('recognizes the 409 of the plain switch', () => {
    const conflict = new ApiException('CONFLICT', 'x', 409, undefined, 'VAT_STATUS_CHANGE_REQUIRES_CLOSING');
    expect(isVatStatusClosingError(conflict)).toBe(true);
    expect(isVatStatusClosingError(new ApiException('CONFLICT', 'x', 409))).toBe(false);
    expect(isVatStatusClosingError(new Error('x'))).toBe(false);
    expect(de.apiErrors.VAT_STATUS_CHANGE_REQUIRES_CLOSING).toBeTruthy();
    expect(en.apiErrors.VAT_STATUS_CHANGE_REQUIRES_CLOSING).toBeTruthy();
  });
});

test.describe('Kleinunternehmergrenze im Dashboard', () => {
  test('stays silent without warning or when liable for VAT', () => {
    expect(smallBusinessNotice(undefined)).toBeNull();
    expect(smallBusinessNotice(status())).toBeNull();
    expect(smallBusinessNotice(status({ vatExempt: false, warning: 'exceeded' }))).toBeNull();
  });

  test('approaching: share of the 100.000 € limit, rounded down', () => {
    expect(smallBusinessNotice(status({ currentYearRevenue: 84999.99, ratio: 0.85, warning: 'approaching' }))).toEqual({
      kind: 'approaching',
      basis: 'current',
      revenue: 84999.99,
      limit: 100000,
      percent: 84,
    });
  });

  test('exceeded: current year first, otherwise the previous year', () => {
    expect(smallBusinessNotice(status({ currentYearRevenue: 100000.01, warning: 'exceeded' }))).toMatchObject({
      kind: 'exceeded',
      basis: 'current',
      limit: 100000,
    });
    expect(
      smallBusinessNotice(status({ currentYearRevenue: 4000, previousYearRevenue: 26000, warning: 'exceeded' })),
    ).toMatchObject({ kind: 'exceeded', basis: 'previous', revenue: 26000, limit: 25000, percent: 104 });
  });

  test('texts exist in both languages', () => {
    for (const messages of [de, en]) {
      const texts = messages.dashboard.smallBusiness;
      for (const key of ['approaching', 'exceeded', 'exceededPrevious'] as const) {
        expect(texts[key].title).toBeTruthy();
        expect(texts[key].text).toContain('{revenue}');
      }
    }
  });
});

test.describe('Steuerstatus-Dialog: Texte je Land', () => {
  const dialog = de.settings.organizationGeneral.vatStatus as Record<string, unknown>;
  const dialogEn = en.settings.organizationGeneral.vatStatus as Record<string, unknown>;
  const lookup = (tree: Record<string, unknown>, key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], tree);

  test('Germany keeps the existing texts and the § 19 limits', () => {
    for (const country of ['DE', 'de', null, undefined, '']) {
      expect(vatDialogTextKeys('toLiable', country, true)).toEqual({
        title: 'toLiable.title',
        effect: 'toLiable.effect',
        confirm: 'toLiable.confirm',
        limits: 'limits',
      });
    }
    expect(vatDialogTextKeys('toExempt', 'DE', true).effect).toBe('toExempt.effect');
    expect(String(lookup(dialog, 'limits'))).toContain('25.000');
  });

  test('every other country keeps the {rates} text when rates are known, without German limits', () => {
    for (const country of ['AT', 'nl']) {
      expect(vatDialogTextKeys('toLiable', country, true)).toEqual({
        title: 'toLiable.title',
        effect: 'toLiable.effect',
        confirm: 'toLiable.confirm',
        limits: null,
      });
      expect(vatDialogTextKeys('toExempt', country, true)).toMatchObject({ effect: 'toExempt.effect', limits: null });
    }
    // Ohne Sätze (Land ohne geprüfte Sätze): neutraler Text.
    expect(vatDialogTextKeys('toLiable', 'ZZ', false).effect).toBe('toLiable.effectNeutral');
    for (const tree of [dialog, dialogEn]) {
      expect(String(lookup(tree, 'toLiable.effectNeutral'))).not.toMatch(/\d+ ?%/);
      expect(String(lookup(tree, 'toExempt.effect'))).not.toMatch(/\d+ ?%/);
    }
  });

  test('Switzerland has its own wording with {rates} and without the German limits', () => {
    const liable = vatDialogTextKeys('toLiable', 'CH', true);
    const exempt = vatDialogTextKeys('toExempt', 'CH', true);
    expect(liable).toEqual({ title: 'toLiableCh.title', effect: 'toLiableCh.effect', confirm: 'toLiable.confirm', limits: 'limitsCh' });
    expect(exempt.effect).toBe('toExemptCh.effect');
    expect(vatDialogTextKeys('toLiable', 'CH', false).effect).toBe('toLiableCh.effectNeutral');
    expect(vatDialogTextKeys('toExempt', 'ch', false).effect).toBe('toExemptCh.effectNeutral');
    for (const tree of [dialog, dialogEn]) {
      expect(String(lookup(tree, liable.effect))).toContain('{rates}');
      expect(String(lookup(tree, exempt.effect))).toContain('{rates}');
      const text = ['toLiableCh.effect', 'toLiableCh.effectNeutral', 'toExemptCh.effect', 'toExemptCh.effectNeutral', 'limitsCh']
        .map((key) => String(lookup(tree, key)))
        .join(' ');
      // Keine festen Sätze: nach einer Satzänderung (Admin-Seite) stimmte der Text sonst nicht mehr.
      expect(text).not.toMatch(/\d+[.,]?\d* ?%/);
      expect(text).not.toContain('§ 19');
      expect(text).not.toContain('25.000');
    }
  });

  test('{rates} is filled from the country rates, formatted per country', () => {
    // Österreich: „10 % oder 20 %“, wie bisher nach der Sprache formatiert.
    expect(vatRatesText(vatDialogRates({ capable: false, apiRates: undefined, country: 'AT' }), 'de')).toBe('10 % oder 20 %');
    expect(vatRatesText(vatDialogRates({ capable: false, apiRates: undefined, country: 'DE' }), 'de')).toBe('7 % oder 19 %');
    // Bestand ohne Land: Deutschland, wie bisher.
    expect(vatRatesText(vatDialogRates({ capable: false, apiRates: undefined, country: null }), 'en')).toBe('7 % or 19 %');
    expect(vatRatesText(vatDialogRates({ capable: false, apiRates: undefined, country: 'BE' }), 'en')).toBe('6 %, 12 %, or 21 %');
    expect(vatRatesText(vatDialogRates({ capable: false, apiRates: undefined, country: 'ZZ' }), 'de')).toBeNull();
    // Mit der Fähigkeit: die Sätze der API (?scope=country), Schweiz schweizerisch.
    const chRates = [
      { rate: 8.1, labelKey: 'standard' as const },
      { rate: 2.6, labelKey: 'reduced' as const },
      { rate: 3.8, labelKey: 'special' as const },
      { rate: 0, labelKey: 'zeroNotTaxable' as const },
    ];
    const ch = vatDialogRates({ capable: true, apiRates: chRates, country: 'CH' });
    // Ohne 0 % und ohne den Sondersatz (gilt nicht für Produkte).
    expect(ch).toEqual([2.6, 8.1]);
    expect(vatRatesText(ch, 'de-CH')).toBe('2.6 % oder 8.1 %');
    expect(vatRatesText([2.6, 8.1], 'en-CH')).toBe('2.6 % or 8.1 %');
    // Mit der Fähigkeit, aber noch keine Antwort: neutral statt der festen Liste.
    expect(vatDialogRates({ capable: true, apiRates: undefined, country: 'DE' })).toEqual([]);
  });

  test('dialog texts carry the rates placeholder instead of fixed rates', () => {
    for (const messages of [de, en]) {
      const texts = messages.settings.organizationGeneral.vatStatus;
      expect(texts.toLiable.effect).toContain('{rates}');
      expect(texts.toLiable.effectNeutral).not.toMatch(/\d+ ?%/);
      expect(texts.toExempt.effect).not.toMatch(/\d+ ?%/);
    }
  });
});

test.describe('Steuerstatus: Länder', () => {
  test('small-business limits (§ 19 UStG) apply to German organizations only', () => {
    expect(smallBusinessLimitsApply('DE')).toBe(true);
    expect(smallBusinessLimitsApply('de')).toBe(true);
    // Bestand ohne Land stammt aus Deutschland.
    expect(smallBusinessLimitsApply(undefined)).toBe(true);
    expect(smallBusinessLimitsApply('')).toBe(true);
    expect(smallBusinessLimitsApply('AT')).toBe(false);
    expect(smallBusinessLimitsApply('CH')).toBe(false);
  });
});
