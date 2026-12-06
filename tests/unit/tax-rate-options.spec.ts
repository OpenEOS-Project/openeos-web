import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import type { TaxRateOption } from '@/lib/money/types';
import { defaultProductTaxRate, pfandSendsVatRate, productRateOptions } from '@/lib/tax-rate-options';
import { tokenFormErrorKey, tokenKindTextKeys } from '@/lib/token-admin';

type Messages = Record<string, unknown>;

function messages(lang: 'de' | 'en'): Messages {
  return JSON.parse(readFileSync(path.join(process.cwd(), 'src', 'messages', `${lang}.json`), 'utf8'));
}

function read(root: unknown, dotted: string): string | undefined {
  return dotted.split('.').reduce<unknown>((o, k) => (o as Messages | undefined)?.[k], root) as string | undefined;
}

const CH: TaxRateOption[] = [
  { rate: 8.1, labelKey: 'standard' },
  { rate: 2.6, labelKey: 'reduced' },
  { rate: 3.8, labelKey: 'special' },
  { rate: 0, labelKey: 'exempt' },
];

test.describe('productRateOptions', () => {
  test('drops the special 3.8 % rate (accommodation) from product choices', () => {
    const options = productRateOptions(CH);
    expect(options.map((o) => o.rate)).toEqual([8.1, 2.6, 0]);
    expect(options.some((o) => o.labelKey === 'special')).toBe(false);
  });

  test('leaves the German list untouched', () => {
    const list: TaxRateOption[] = [
      { rate: 19, labelKey: 'standard' },
      { rate: 7, labelKey: 'reduced' },
      { rate: 0, labelKey: 'zeroNotTaxable' },
    ];
    expect(productRateOptions(list)).toEqual(list);
  });
});

test.describe('defaultProductTaxRate', () => {
  test('CH new products default to the standard rate from the API list', () => {
    expect(defaultProductTaxRate('CH', CH)).toBe(8.1);
    expect(defaultProductTaxRate('ch', CH)).toBe(8.1);
  });

  test('CH without a standard entry (loading) falls back to 0', () => {
    expect(defaultProductTaxRate('CH', [])).toBe(0);
  });

  test('DE and others keep today default 0', () => {
    const list: TaxRateOption[] = [
      { rate: 19, labelKey: 'standard' },
      { rate: 7, labelKey: 'reduced' },
      { rate: 0, labelKey: 'zeroNotTaxable' },
    ];
    expect(defaultProductTaxRate('DE', list)).toBe(0);
    expect(defaultProductTaxRate(undefined, list)).toBe(0);
  });
});

test.describe('pfandSendsVatRate', () => {
  test('Swiss deposits carry no VAT rate', () => {
    expect(pfandSendsVatRate('CH')).toBe(false);
    expect(pfandSendsVatRate('ch')).toBe(false);
  });

  test('other countries and unknown keep sending it', () => {
    expect(pfandSendsVatRate('DE')).toBe(true);
    expect(pfandSendsVatRate('AT')).toBe(true);
    expect(pfandSendsVatRate(null)).toBe(true);
    expect(pfandSendsVatRate(undefined)).toBe(true);
  });
});

test.describe('token kind help texts', () => {
  test('DE (and unknown country) keep the existing keys', () => {
    const expected = {
      multi: { name: 'kindMulti.name', text: 'kindMulti.text' },
      single: { name: 'kindSingle.name', text: 'kindSingle.text' },
      smallBusinessHint: 'smallBusinessHint',
    };
    expect(tokenKindTextKeys('DE')).toEqual(expected);
    expect(tokenKindTextKeys(null)).toEqual(expected);
    expect(tokenKindTextKeys(undefined)).toEqual(expected);
    for (const error of ['smallBusiness', 'rateRequired', 'mixedRates', 'nameRequired'] as const) {
      expect(tokenFormErrorKey('DE', error)).toBe(`errors.${error}`);
    }
  });

  test('CH single-purpose text gives no non-alcoholic example (rate not determinable)', () => {
    const keys = tokenKindTextKeys('CH');
    for (const lang of ['de', 'en'] as const) {
      const form = (messages(lang).tokens as Messages).form;
      const text = read(form, keys.single.text) ?? '';
      expect(text).not.toMatch(/alkoholfrei|non-alcoholic/i);
      expect(text).toMatch(/8[,.]1/);
    }
  });

  test('CH small-business hint and errors use Wertgutschein / Leistungsgutschein wording', () => {
    const keys = tokenKindTextKeys('CH');
    expect(keys.smallBusinessHint).toBe('smallBusinessHintCh');
    for (const lang of ['de', 'en'] as const) {
      const form = (messages(lang).tokens as Messages).form;
      expect(read(form, keys.smallBusinessHint), lang).toBeTruthy();
      for (const error of ['smallBusiness', 'rateRequired', 'mixedRates'] as const) {
        const key = tokenFormErrorKey('CH', error);
        expect(key).toBe(`errorsCh.${error}`);
        expect(read(form, key), `${lang} ${key}`).toBeTruthy();
      }
      expect(read(form, 'errorsCh.mixedRates')).toContain('{rates}');
    }
    const de = (messages('de').tokens as Messages).form;
    for (const key of ['smallBusinessHintCh', 'errorsCh.smallBusiness', 'errorsCh.rateRequired', 'errorsCh.mixedRates']) {
      expect(read(de, key)).not.toMatch(/Kleinunternehmer|Einzweck|Mehrzweck/);
    }
    // Fehler ohne CH-Variante bleiben beim gemeinsamen Text.
    expect(tokenFormErrorKey('CH', 'nameRequired')).toBe('errors.nameRequired');
  });

  test('DE texts are unchanged', () => {
    const form = (messages('de').tokens as Messages).form;
    expect(read(form, 'kindMulti.name')).toBe('Mehrzweckgutschein');
    expect(read(form, 'kindMulti.text')).toContain('z. B. Speisen (7 %) und Getränke (19 %)');
    expect(read(form, 'kindSingle.name')).toBe('Einzweckgutschein');
  });

  test('CH uses Wertgutschein / Leistungsgutschein texts in both locales', () => {
    const keys = tokenKindTextKeys('CH');
    expect(keys.multi.name).not.toBe('kindMulti.name');
    for (const lang of ['de', 'en'] as const) {
      const form = (messages(lang).tokens as Messages).form;
      for (const key of [keys.multi.name, keys.multi.text, keys.single.name, keys.single.text]) {
        expect(read(form, key), `${lang} ${key}`).toBeTruthy();
      }
    }
    const form = (messages('de').tokens as Messages).form;
    expect(read(form, keys.multi.name)).toContain('Wertgutschein');
    expect(read(form, keys.single.name)).toContain('Leistungsgutschein');
    // ESTV Beispiel 4: Getraenkemarke fuer alkoholische und alkoholfreie Getraenke
    expect(read(form, keys.multi.text)).toContain('alkoholfreie');
  });
});

test.describe('tax rate labels', () => {
  test('every label key a rate can carry has a product label in de and en', () => {
    const keys: TaxRateOption['labelKey'][] = ['standard', 'reduced', 'special', 'zero', 'zeroNotTaxable', 'exempt'];
    for (const lang of ['de', 'en'] as const) {
      const labels = read(messages(lang), 'products.form.taxRate');
      for (const key of keys) expect(read(labels, key), `${lang} ${key}`).toBeTruthy();
    }
  });

  test('exempt never prints a rate', () => {
    for (const lang of ['de', 'en'] as const) {
      expect(read(messages(lang), 'products.form.taxRate.exempt')).not.toContain('{rate}');
    }
  });

  test('0 % is "not taxable" for VAT-liable and "tax-exempt" for small businesses (de)', () => {
    const labels = read(messages('de'), 'products.form.taxRate');
    expect(read(labels, 'zeroNotTaxable')).toContain('nicht steuerbar');
    expect(read(labels, 'zero')).toContain('steuerfrei');
  });
});
