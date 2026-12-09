import { expect, test } from '@playwright/test';

import { renderPreview } from '@/app/[locale]/(dashboard)/printers/templates/[id]/utils/preview-renderer';
import { EUR_FALLBACK } from '@/lib/money/currencies';
import type { CurrencyDefinition } from '@/lib/money/types';
import type { PrintTemplateDesign } from '@/types/print-template';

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
