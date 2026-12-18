import { expect, test } from '@playwright/test';

import { getDefaultElements } from '@/app/[locale]/(dashboard)/printers/templates/[id]/utils/default-templates';
import { PALETTE_ITEMS, paletteItemsFor } from '@/app/[locale]/(dashboard)/printers/templates/[id]/utils/palette-items';
import { renderPreview } from '@/app/[locale]/(dashboard)/printers/templates/[id]/utils/preview-renderer';
import { generateTemplate } from '@/app/[locale]/(dashboard)/printers/templates/[id]/utils/template-generator';
import { EUR_FALLBACK } from '@/lib/money/currencies';
import type { CurrencyDefinition } from '@/lib/money/types';
import de from '@/messages/de.json';
import en from '@/messages/en.json';
import type { PrintTemplateDesign, PrintTemplateType, TemplateElement } from '@/types/print-template';

import { generateTemplate as generateDevTemplate } from './fixtures/dev-template-generator';

const CHF: CurrencyDefinition = {
  code: 'CHF',
  minorUnits: 2,
  symbol: 'CHF',
  short: 'Fr.',
  ascii: 'CHF',
  roundingStep: 0.05,
  format: { decimalSeparator: '.', groupSeparator: "'", symbolFirst: true },
};

// Verbatim aus openeos-api src/modules/print-jobs/builtin-templates.ts (CURRENCY_DEFAULT).
const CURRENCY_DEFAULT =
  "{% set currency = currency if currency is defined and currency is mapping else {'ascii':'EUR','short':'EUR','format':{'decimalSeparator':',','groupSeparator':'.','symbolFirst':False}} %}";

const receipt = generateTemplate({ paperWidth: 80, elements: getDefaultElements('receipt', CHF) }, CHF);

test.describe('Designer-Beleg: waehrungsfaehig (CHF)', () => {
  test('enthaelt die CURRENCY_DEFAULT-Zeile der API', () => {
    expect(receipt).toContain(CURRENCY_DEFAULT);
  });

  test('jeder Betrag nutzt |currency(currency.ascii), nirgends |currency ohne Argument', () => {
    expect(receipt).toContain('|currency(currency.ascii)');
    expect(receipt).not.toMatch(/\|(\s*)currency(?!\w|\s*\()/);
  });

  test('Rundungszeile steht vor der Summe', () => {
    const rounding = receipt.indexOf('rounding_amount');
    const total = receipt.indexOf('"GESAMT:"');
    expect(rounding).toBeGreaterThan(-1);
    expect(total).toBeGreaterThan(rounding);
    expect(receipt).toContain('rounding_amount|float|currency(currency.ascii)');
    expect(receipt).toContain('Rundung:');
  });

  test('Steuerwort aus tax_label, kein fester 19-%-Rueckfall', () => {
    expect(receipt).toContain('{% set tax_word = tax_label|default("MwSt", true) %}');
    expect(receipt).not.toMatch(/tax_rate\s*\|\s*default\(/);
    expect(receipt).not.toContain('"MwSt "');
  });

  test('MWST-Nummer im Kopf', () => {
    expect(receipt).toContain('organization.vat_number');
    const vat = receipt.indexOf('organization.vat_number');
    expect(vat).toBeLessThan(receipt.indexOf('"GESAMT:"'));
  });

  test('Steuerzeilen je Satz, bei MWST mit Brutto', () => {
    expect(receipt).toContain('{% for tax_line in tax_lines %}');
    expect(receipt).toContain('tax_word == "MWST" and tax_line.gross is defined');
    expect(receipt).toContain('% auf " ~ tax_line.gross|currency(currency.ascii)');
  });

  test('Rundung auch bei einem Beleg nur mit Summe', () => {
    const out = generateTemplate(
      {
        paperWidth: 58,
        elements: [{ id: 't', type: 'field', field: 'total' } as TemplateElement],
      },
      CHF,
    );
    expect(out.indexOf('rounding_amount')).toBeLessThan(out.indexOf('"GESAMT:"'));
  });

  test('Palette bietet die MWST-Nummer, mit Beschriftung in de und en', () => {
    expect(paletteItemsFor(CHF).some((p) => p.field === 'vat_number')).toBe(true);
    expect(de.printTemplates.designer.fields.vat_number).toBeTruthy();
    expect(en.printTemplates.designer.fields.vat_number).toBeTruthy();
  });

  test('Vorschau mit dem Standard-Beleg laeuft', () => {
    const out = renderPreview(
      { paperWidth: 80, elements: getDefaultElements('receipt', EUR_FALLBACK) },
      { feed: (n) => `${n}`, cut: 'x' },
      EUR_FALLBACK,
    );
    expect(out.some((l) => l.text.includes('MwSt'))).toBe(true);
  });
});

// Erkennungsregeln des Versand-Patches der API (openeos-api
// src/modules/print-jobs/builtin-templates.ts: withCurrency, withRoundingRow,
// withVatNumber, withTaxLabel, withoutGuessedTaxRate). Neu erzeugte Vorlagen
// muessen sie so erfuellen, dass der Patch nichts mehr aendert.
test.describe('Versand-Patch der API ist fuer neue Vorlagen ein No-op', () => {
  const BARE_CURRENCY = /\|(\s*)currency(?!\w|\s*\()/g;
  const OWN_CURRENCY =
    /\{%-?\s*(?:set\s+(?:\w+\s*,\s*)*currency\s*(?:=|,|-?%\})|with\s+(?:[^%]*?,\s*)?currency\s*=|for\s+(?:\w+\s*,\s*)*currency\b(?:\s*,\s*\w+)*\s+in\b|macro\s+\w+\s*\([^)]*\bcurrency\b)/;
  const FIXED_TAX_WORD = /(["'])(enth\. )?MwSt \1/g;
  const LEGACY_TAX_RATE =
    /tax_rate\s*\|\s*default\(\s*(["']?)19(?:[.,]0+)?\1\s*(?:,\s*(?:true|True|false|False)\s*)?\)/g;

  test('withCurrency: CURRENCY_DEFAULT vorhanden, kein |currency ohne Argument', () => {
    // setsOwnCurrency prueft den Quelltext ohne CURRENCY_DEFAULT.
    expect(receipt.includes(CURRENCY_DEFAULT)).toBe(true);
    expect(receipt.split(CURRENCY_DEFAULT).join('')).not.toMatch(OWN_CURRENCY);
    expect(receipt.match(BARE_CURRENCY)).toBeNull();
  });

  test('withRoundingRow / withVatNumber: Marker rounding_amount und vat_number da, je einmal', () => {
    expect(receipt.includes('rounding_amount')).toBe(true);
    expect(receipt.includes('vat_number')).toBe(true);
    expect(receipt.split('rounding_amount|float != 0').length - 1).toBe(1);
    expect(receipt.split('{{ organization.vat_number }}').length - 1).toBe(1);
  });

  test('withTaxLabel / withoutGuessedTaxRate: nichts zu ersetzen', () => {
    expect(receipt.match(FIXED_TAX_WORD)).toBeNull();
    expect(receipt.search(LEGACY_TAX_RATE)).toBe(-1);
  });
});

// Euro-Organisationen bekommen genau die Vorlage, die der Designer bisher
// erzeugt hat (Vergleich mit einer eingefrorenen Kopie des bisherigen
// Generators). Nur andere Waehrungen bekommen den waehrungsfaehigen Beleg.
test.describe('Designer-Beleg: Euro unveraendert', () => {
  const TYPES: PrintTemplateType[] = ['receipt', 'kitchen_ticket', 'order_ticket'];
  const WIDTHS: PrintTemplateDesign['paperWidth'][] = [80, 58];

  test('Standardvorlagen: Zeichen fuer Zeichen wie bisher', () => {
    for (const type of TYPES) {
      for (const paperWidth of WIDTHS) {
        const design = { paperWidth, elements: getDefaultElements(type, EUR_FALLBACK) };
        expect(generateTemplate(design, EUR_FALLBACK)).toBe(generateDevTemplate(design));
        // auch eine Standardvorlage mit MWST-Nummer (z. B. nach Wechsel zu Euro) bleibt die bisherige
        const swissDesign = { paperWidth, elements: getDefaultElements(type, CHF) };
        expect(generateTemplate(swissDesign, EUR_FALLBACK)).toBe(generateDevTemplate(design));
      }
    }
  });

  test('Euro: keine MWST-Nummer in Palette, Standardbeleg und Vorlage', () => {
    expect(paletteItemsFor(EUR_FALLBACK).some((p) => p.field === 'vat_number')).toBe(false);
    expect(paletteItemsFor(EUR_FALLBACK)).toEqual(PALETTE_ITEMS.filter((p) => p.field !== 'vat_number'));
    // Summe: Euro-Symbol wie bisher, sonst neutral
    expect(paletteItemsFor(EUR_FALLBACK).find((p) => p.field === 'total')?.icon).toBe('currency-euro');
    expect(paletteItemsFor(CHF).find((p) => p.field === 'total')?.icon).toBe('bank-note');
    expect(getDefaultElements('receipt', EUR_FALLBACK).some((e) => e.field === 'vat_number')).toBe(false);
    expect(getDefaultElements('receipt', CHF).some((e) => e.field === 'vat_number')).toBe(true);
    const eur = generateTemplate({ paperWidth: 80, elements: getDefaultElements('receipt', CHF) }, EUR_FALLBACK);
    expect(eur).not.toContain('vat_number');
    expect(eur).not.toContain('rounding_amount');
    expect(eur).not.toContain('currency(currency.ascii)');
  });

  test('jedes Palettenelement mit allen Darstellungen: wie bisher', () => {
    const variants: Partial<TemplateElement>[] = [
      {},
      { bold: true },
      { bold: false },
      { big: true },
      { align: 'left' },
      { align: 'center' },
      { align: 'right' },
      { align: 'justify' },
      { label: 'Eigene Beschriftung: ' },
      { condition: 'order_number' },
      { showPrice: false },
      { showNotes: false, showKitchenNotes: true, showOptions: false },
      { content: 'Danke!', char: '-', lines: 2, bold: true },
    ];
    let compared = 0;
    for (const item of PALETTE_ITEMS) {
      for (const variant of variants) {
        for (const paperWidth of WIDTHS) {
          const element = { id: 'el', type: item.type, ...(item.field ? { field: item.field } : {}), ...variant };
          const design = { paperWidth, elements: [element as TemplateElement] };
          expect(generateTemplate(design, EUR_FALLBACK), `${item.field ?? item.type} ${JSON.stringify(variant)}`).toBe(
            generateDevTemplate(design),
          );
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(100);
  });

  test('andere Waehrungen: waehrungsfaehig', () => {
    const design = { paperWidth: 80 as const, elements: getDefaultElements('receipt', CHF) };
    expect(generateTemplate(design, CHF)).not.toBe(generateDevTemplate(design));
    expect(generateTemplate(design, CHF)).toContain(CURRENCY_DEFAULT);
  });
});
