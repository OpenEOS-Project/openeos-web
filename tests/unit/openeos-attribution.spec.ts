import { expect, test } from '@playwright/test';

import { trailingControlStart } from '@/app/[locale]/(dashboard)/printers/templates/[id]/utils/preview-renderer';
import { getDefaultElements } from '@/app/[locale]/(dashboard)/printers/templates/[id]/utils/default-templates';
import { PRINT_ATTRIBUTION_TEXT, attributionUrl, printsAttribution } from '@/lib/openeos-attribution';
import de from '@/messages/de.json';
import en from '@/messages/en.json';

test.describe('OpenEOS-Hinweis', () => {
  test('prints by default and only stops when switched off', () => {
    expect(printsAttribution(undefined)).toBe(true);
    expect(printsAttribution({})).toBe(true);
    expect(printsAttribution({ receipt: {} })).toBe(true);
    expect(printsAttribution({ receipt: { printAttribution: true } })).toBe(true);
    expect(printsAttribution({ receipt: { printAttribution: false } })).toBe(false);
  });

  test('uses the same ASCII text as the API and fits a 58 mm line', () => {
    expect(PRINT_ATTRIBUTION_TEXT).toBe('Kasse: OpenEOS - openeos.de');
    expect(/^[\x20-\x7e]+$/.test(PRINT_ATTRIBUTION_TEXT)).toBe(true);
    expect(PRINT_ATTRIBUTION_TEXT.length).toBeLessThanOrEqual(32);
  });

  test('links to openeos.de with the place as utm_source', () => {
    expect(attributionUrl('receipt')).toBe('https://openeos.de/?utm_source=receipt');
  });

  test('has the line in both languages, never with another brand', () => {
    expect(de.openeosAttribution.line).toBe('Kasse: OpenEOS · openeos.de');
    expect(en.openeosAttribution.line).toBe('POS: OpenEOS · openeos.de');
    expect(de.printers.orderFlow.receipt.printAttribution).toBe('OpenEOS-Hinweis auf dem Bon drucken');
    expect(en.printers.orderFlow.receipt.printAttribution).toBeTruthy();
    for (const m of [de, en]) {
      expect(JSON.stringify(m.openeosAttribution)).not.toMatch(/netzint/i);
    }
  });

  test('places the preview line before the trailing feed and cut', () => {
    expect(trailingControlStart([])).toBe(0);
    expect(trailingControlStart([{ type: 'text' }, { type: 'feed' }, { type: 'cut' }])).toBe(1);
    expect(trailingControlStart([{ type: 'text' }, { type: 'separator' }])).toBe(2);
    const receipt = getDefaultElements('receipt');
    const at = trailingControlStart(receipt);
    expect(receipt.slice(at).every((el) => el.type === 'feed' || el.type === 'cut')).toBe(true);
    expect(at).toBeGreaterThan(0);
  });
});
