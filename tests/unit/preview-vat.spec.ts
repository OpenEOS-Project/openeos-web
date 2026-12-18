import { expect, test } from '@playwright/test';

import { getDefaultElements } from '@/app/[locale]/(dashboard)/printers/templates/[id]/utils/default-templates';
import { PALETTE_ITEMS } from '@/app/[locale]/(dashboard)/printers/templates/[id]/utils/palette-items';
import { renderPreview } from '@/app/[locale]/(dashboard)/printers/templates/[id]/utils/preview-renderer';
import { EUR_FALLBACK } from '@/lib/money/currencies';
import type { CurrencyDefinition } from '@/lib/money/types';
import type { PrintTemplateDesign, PrintTemplateType, TemplateElement } from '@/types/print-template';

import { renderPreview as renderDevPreview } from './fixtures/dev-preview-renderer';

const CHF: CurrencyDefinition = {
  code: 'CHF',
  minorUnits: 2,
  symbol: 'CHF',
  short: 'Fr.',
  ascii: 'CHF',
  roundingStep: 0.05,
  format: { decimalSeparator: '.', groupSeparator: "'", symbolFirst: true },
};

const design = {
  paperWidth: 80,
  elements: [{ id: 'v', type: 'field', field: 'vat_number', align: 'center' }],
} as unknown as PrintTemplateDesign;
const markers = { feed: () => '', cut: '' };

test.describe('preview vat_number sample', () => {
  test('shown for CHF only', () => {
    expect(renderPreview(design, markers, CHF).map((l) => l.text).join('')).toContain('CHE-');
    expect(renderPreview(design, markers, EUR_FALLBACK)).toEqual([]);
  });
});

test.describe('preview like the printed receipt', () => {
  const field = (f: Partial<TemplateElement>, paperWidth: 80 | 58 = 80) =>
    ({ paperWidth, elements: [{ id: 'e', type: 'field', ...f } as TemplateElement] }) as PrintTemplateDesign;
  const text = (design: PrintTemplateDesign, currency: CurrencyDefinition) =>
    renderPreview(design, markers, currency).map((l) => l.text);

  test('CHF: MWST per rate with the gross amount, rounding row above the total', () => {
    const tax = text(field({ field: 'tax' }), CHF);
    expect(tax.join('\n')).toContain('enth. MWST 8.1% auf CHF 10.30:');
    expect(tax.join('\n')).not.toContain('MwSt');
    expect(tax.every((l) => l.length <= 42)).toBe(true);
    // schmales Papier: Betrag rechtsbuendig in eigener Zeile
    const narrow = text(field({ field: 'tax' }, 58), CHF);
    expect(narrow.every((l) => l.length <= 32)).toBe(true);
    expect(narrow.some((l) => /^ +CHF 0\.77$/.test(l))).toBe(true);
    const total = renderPreview(field({ field: 'total' }), markers, CHF);
    expect(total.map((l) => l.text)).toEqual([expect.stringMatching(/^Rundung: +CHF 0\.02$/), expect.stringMatching(/^GESAMT: +CHF 21\.00$/)]);
    expect(total[0].bold).toBeUndefined();
    expect(total[1].bold).toBe(true);
  });

  test('EUR: exactly the previous preview', () => {
    const TYPES: PrintTemplateType[] = ['receipt', 'kitchen_ticket', 'order_ticket'];
    for (const type of TYPES) {
      for (const paperWidth of [80, 58] as const) {
        const design = { paperWidth, elements: getDefaultElements(type, EUR_FALLBACK) };
        expect(renderPreview(design, markers, EUR_FALLBACK)).toEqual(renderDevPreview(design, markers));
      }
    }
    for (const item of PALETTE_ITEMS) {
      for (const variant of [{}, { bold: true }, { bold: false, big: true }, { align: 'center' as const }, { label: 'X: ' }, { showPrice: false }]) {
        for (const paperWidth of [80, 58] as const) {
          const design = {
            paperWidth,
            elements: [{ id: 'e', type: item.type, ...(item.field ? { field: item.field } : {}), ...variant } as TemplateElement],
          };
          expect(renderPreview(design, markers, EUR_FALLBACK), `${item.field ?? item.type}`).toEqual(
            renderDevPreview(design, markers),
          );
        }
      }
    }
  });
});
