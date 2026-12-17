import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

/*
 * Einheitliche Begriffe in den Oberflächentexten (Doku-Abgleich 2026-11):
 * DE „Kassenlade“ und „Rechnung teilen“, EN „till“ für Gerät und App
 * (fiskalische Begriffe wie „cash register closing“ bleiben), „Server“ für
 * Bedienungen, US-Schreibweise, „Inventory“ (Bereich) und „stocktake“
 * (ein Zähldurchgang).
 */

function strings(lang: 'de' | 'en'): string[] {
  const file = path.join(process.cwd(), 'src', 'messages', `${lang}.json`);
  const out: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === 'string') out.push(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(JSON.parse(readFileSync(file, 'utf8')));
  return out;
}

const offending = (lang: 'de' | 'en', pattern: RegExp) => strings(lang).filter((s) => pattern.test(s));

test.describe('wording', () => {
  test('German uses „Kassenlade“ and „Rechnung teilen“', () => {
    expect(offending('de', /Kassenschublade|Schublade öffnen|Rechnung splitten/)).toEqual([]);
  });

  test('English uses till for the device, Server, US spelling and Inventory', () => {
    expect(offending('en', /\b(at|on) the register\b|\bthis register\b|\bAll registers\b|\bLock register\b/)).toEqual([]);
    expect(offending('en', /\b(the|The|At the|at the|on the) POS\b(?! (device|terminal))/)).toEqual([]);
    expect(offending('en', /\bWaiters?\b|\bwaiter exists\b/)).toEqual([]);
    expect(offending('en', /Customis|Colour|colour|organisation|recognis|greyed/)).toEqual([]);
    // Bereich „Inventory“, ein einzelner Zähldurchgang „stocktake“ (wie in der Doku).
    expect(offending('en', /Stocktaking|inventory count|stock count/)).toEqual([]);
  });
});

test.describe('0 % label per context', () => {
  // Welcher Schluessel gilt, entscheidet die API (GET /tax-rates); hier der Wortlaut.
  const labels = (lang: 'de' | 'en') => {
    const file = path.join(process.cwd(), 'src', 'messages', `${lang}.json`);
    return JSON.parse(readFileSync(file, 'utf8')).products.form.taxRate as Record<string, string>;
  };

  test('VAT-liable German organizations: 0 % is "not taxable" (DSFinV-K key 5)', () => {
    expect(labels('de').zeroNotTaxable).toBe('0 % (nicht steuerbar)');
  });

  test('organizations without VAT (small business, § 19 UStG): 0 % is "tax-exempt" (key 6)', () => {
    // Ohne deutsches Recht im Text: der Schlüssel gilt auch für andere Länder.
    expect(labels('de').zero).toBe('0 % (steuerfrei, Kleinunternehmer)');
    expect(labels('de').zero).not.toContain('UStG');
  });

  test('Swiss VAT-exempt 0 % never prints a rate', () => {
    expect(labels('de').exempt).not.toContain('{rate}');
    expect(labels('en').exempt).not.toContain('{rate}');
  });
});

/*
 * Währungsneutral: Texte nennen keinen Euro fest. Beträge kommen als
 * `{currency}` (Symbol), vorformatierte `{amount}`/`{max}` oder per Intl.
 * Ausnahmen sind gesetzliche Schwellen in EUR (deutsche/österreichische
 * Steuerregeln) — gelten nur für DE/AT-Vereine, nicht für CHF. Die Plattform-
 * Abrechnung (Freischaltung, Rechnungen) hat keine Texte mit „€“ in den
 * Nachrichten; ihre Beträge formatiert der Code (immer EUR).
 */
const EURO_PATTERN = /€|::currency\/EUR|\bEUR\b|\bEuro|euros/;

const EURO_ALLOW_LIST = [
  // Plattform-Abrechnung (Admin): OpenEOS rechnet immer in EUR ab
  'admin.pricing.',
  'admin.events.cancelBilling.amountInput',
  // Bewirtungsbeleg (§ 33 UStDV): 250-€-Grenze, nur DE
  'pos.hospitality.',
  'apiErrors.HOSPITALITY_MASTER_DATA_REQUIRED',
  'apiErrors.HOSPITALITY_RECIPIENT_REQUIRED',
  // Kleinunternehmer-Grenzen (§ 19 UStG) und RKSV-Grenzen (AT): gesetzliche EUR-Beträge
  'settings.organizationGeneral.vatStatus.limits',
  'operatingMode.countryNotice.at.text',
];

function entries(lang: 'de' | 'en'): Array<[string, string]> {
  const file = path.join(process.cwd(), 'src', 'messages', `${lang}.json`);
  const out: Array<[string, string]> = [];
  const walk = (value: unknown, key: string) => {
    if (typeof value === 'string') out.push([key, value]);
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, key ? `${key}.${k}` : k);
    }
  };
  walk(JSON.parse(readFileSync(file, 'utf8')), '');
  return out;
}

test.describe('currency-neutral messages', () => {
  for (const lang of ['de', 'en'] as const) {
    test(`${lang}: no fixed euro sign or EUR currency skeleton outside the allow-list`, () => {
      const hits = entries(lang)
        .filter(([key, value]) => EURO_PATTERN.test(value) && !EURO_ALLOW_LIST.some((a) => key === a || (a.endsWith('.') && key.startsWith(a))))
        .map(([key]) => key);
      expect(hits).toEqual([]);
    });
  }

  test('the allow-list has no dead entries', () => {
    const keys = entries('de').filter(([, v]) => EURO_PATTERN.test(v)).map(([k]) => k);
    for (const allowed of EURO_ALLOW_LIST) {
      expect(keys.some((k) => k === allowed || (allowed.endsWith('.') && k.startsWith(allowed)))).toBe(true);
    }
  });

  test('amount labels and the step error use placeholders', () => {
    for (const lang of ['de', 'en'] as const) {
      const map = new Map(entries(lang));
      expect(map.get('apiErrors.AMOUNT_NOT_ON_STEP')).toContain('{step}');
      expect(map.get('apiErrors.REFUND_EXCEEDS_PAYMENT')).toContain('{max}');
      expect(map.get('apiErrors.TOKEN_OVERPAYMENT')).toContain('{excess}');
      expect(map.get('apiErrors.TOKEN_AMOUNT_INSUFFICIENT')).toContain('{missing}');
      expect(map.get('products.form.optionPrice')).toContain('({currency})');
    }
  });
});

/*
 * Schweizer Texte nennen keine festen Sätze: sie kommen als
 * `{rates}`/`{rate}` von der API und stimmen so auch nach einer Satzänderung.
 */
test.describe('Swiss texts without fixed VAT rates', () => {
  for (const lang of ['de', 'en'] as const) {
    test(`${lang}: no CH key contains a literal Swiss rate`, () => {
      const hits = entries(lang)
        .filter(([key]) => key.split('.').some((part) => /Ch$/.test(part)))
        .filter(([, value]) => /\b(8[.,]1|2[.,]6|3[.,]8|7[.,]7|2[.,]5|3[.,]7)\b/.test(value))
        .map(([key]) => key);
      expect(hits).toEqual([]);
    });
  }
});
