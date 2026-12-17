import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import type { TaxRateOption } from '@/lib/money/types';
import {
  defaultPfandVatRate,
  defaultProductTaxRate,
  formatRateNumber,
  pfandRateOptions,
  pfandSendsVatRate,
  productRateOptions,
} from '@/lib/tax-rate-options';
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

/*
 * Sätze der API (`GET …/tax-rates`), wie sie openeos-api für eine
 * umsatzsteuerpflichtige Organisation liefert: Regelsatz, ermäßigte Sätze
 * absteigend, 0 zuletzt. Die Liste selbst prüft die API (Tabelle tax_rates).
 */
const DE: TaxRateOption[] = [
  { rate: 19, labelKey: 'standard' },
  { rate: 7, labelKey: 'reduced' },
  { rate: 0, labelKey: 'zeroNotTaxable' },
];
const BE: TaxRateOption[] = [
  { rate: 21, labelKey: 'standard' },
  { rate: 12, labelKey: 'reduced' },
  { rate: 6, labelKey: 'reduced' },
  { rate: 0, labelKey: 'zeroNotTaxable' },
];
const FI: TaxRateOption[] = [
  { rate: 25.5, labelKey: 'standard' },
  { rate: 13.5, labelKey: 'reduced' },
  { rate: 0, labelKey: 'zeroNotTaxable' },
];

test.describe('several reduced rates (BE, FR, HU, SE, SK)', () => {
  test('product choices keep every reduced rate in API order', () => {
    expect(productRateOptions(BE).map((o) => o.rate)).toEqual([21, 12, 6, 0]);
    expect(productRateOptions(BE).filter((o) => o.labelKey === 'reduced')).toHaveLength(2);
  });

  test('rate labels print the rate, locale-formatted, so two reduced rates stay distinct', () => {
    for (const lang of ['de', 'en'] as const) {
      for (const key of ['standard', 'reduced']) {
        expect(read(messages(lang), `pfand.form.vatRateOptions.${key}`), `${lang} pfand ${key}`).toContain('{rate, number}');
      }
      // Produktformular: der Satz kommt vorformatiert (formatRateNumber), damit die Schweiz „8.1“ zeigt.
      for (const key of ['standard', 'reduced', 'special']) {
        expect(read(messages(lang), `products.form.taxRate.${key}`), `${lang} ${key}`).toContain('{rate}');
      }
    }
  });

  test('product rate labels: Swiss organizations see 8.1 %, others as before', () => {
    const label = (lang: 'de' | 'en', key: string, rate: string) =>
      (read(messages(lang), `products.form.taxRate.${key}`) ?? '').replace('{rate}', rate);
    expect(label('de', 'standard', formatRateNumber(8.1, 'de', 'CH'))).toBe('8.1 % (Regelsatz)');
    expect(label('en', 'reduced', formatRateNumber(2.6, 'en', 'CH'))).toBe('2.6% (reduced)');
    expect(label('de', 'standard', formatRateNumber(19, 'de', 'DE'))).toBe('19 % (Regelsatz)');
    expect(label('de', 'reduced', formatRateNumber(7, 'de', 'DE'))).toBe('7 % (ermäßigt)');
    expect(label('en', 'standard', formatRateNumber(19, 'en', null))).toBe('19% (standard)');
    // Wie vorher `{rate, number}` in der Sprache der Oberfläche.
    for (const [lang, rate] of [['de', 5.5], ['en', 5.5], ['de', 25.5], ['en', 13.5]] as const) {
      expect(formatRateNumber(rate, lang, 'FI')).toBe(new Intl.NumberFormat(lang).format(rate));
    }
  });
});

test.describe('pfandRateOptions', () => {
  test('offers the API rates of the country; 0 % is always "not taxable" for deposits', () => {
    expect(pfandRateOptions(DE, null)).toEqual([
      { rate: 19, labelKey: 'standard' },
      { rate: 7, labelKey: 'reduced' },
      { rate: 0, labelKey: 'zero' },
    ]);
    expect(pfandRateOptions(BE, null).map((o) => o.rate)).toEqual([21, 12, 6, 0]);
    expect(pfandRateOptions(FI, null).map((o) => o.rate)).toEqual([25.5, 13.5, 0]);
  });

  test('unknown country (API: only 0 %) offers only 0', () => {
    expect(pfandRateOptions([{ rate: 0, labelKey: 'zero' }], null)).toEqual([{ rate: 0, labelKey: 'zero' }]);
  });

  test('a special rate has no deposit label and shows as a number', () => {
    expect(pfandRateOptions([{ rate: 3.8, labelKey: 'special' }], null)).toEqual([{ rate: 3.8, labelKey: null }]);
  });

  test('keeps a stored rate the list no longer has, without a label', () => {
    expect(pfandRateOptions(DE, 16)).toEqual([...pfandRateOptions(DE, null), { rate: 16, labelKey: null }]);
    expect(pfandRateOptions(DE, 19)).toEqual(pfandRateOptions(DE, null));
    // Kleinunternehmer beim Ändern: keine API-Sätze, nur der gespeicherte.
    expect(pfandRateOptions([], 19)).toEqual([{ rate: 19, labelKey: null }]);
    expect(pfandRateOptions([], null)).toEqual([]);
  });

  test('default is the standard rate from the API, otherwise 0 (like the API)', () => {
    expect(defaultPfandVatRate(DE)).toBe(19);
    expect(defaultPfandVatRate(FI)).toBe(25.5);
    expect(defaultPfandVatRate([{ rate: 0, labelKey: 'zero' }])).toBe(0);
    expect(defaultPfandVatRate([])).toBe(0);
  });

  test('pfand labels exist in both languages', () => {
    for (const lang of ['de', 'en'] as const) {
      for (const key of ['standard', 'reduced', 'zero']) {
        expect(read(messages(lang), `pfand.form.vatRateOptions.${key}`), `${lang} ${key}`).toBeTruthy();
      }
      expect(read(messages(lang), 'pfand.form.vatRateCountryDefault'), lang).toBeTruthy();
    }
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
      // Der Satz kommt von der API, nicht fest im Text (stimmt so auch nach einer Satzänderung).
      expect(text).toContain('{rate}');
      expect(text).not.toMatch(/8[,.]1/);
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
