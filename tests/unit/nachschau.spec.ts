import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { berlinDay, durationParts, mappeFallbackFilename, nachschauPresets } from '@/lib/nachschau';

/*
 * Nachschau-Mappe auf der Seite „Cloud-TSE“: Zeiträume für den Download,
 * Dauer der Ausfälle, Ersatz-Dateinamen und beide Sprachen vollständig.
 */

const withTse = (firstActivatedAt: string | null) => ({
  tse: { current: null, units: [], firstActivatedAt },
});

test.describe('nachschauPresets', () => {
  test('„Dieses Jahr“ starts on 1 January when the TSE is older', () => {
    const p = nachschauPresets(withTse('2025-06-01T10:00:00.000Z'), '2026-12-19');
    expect(p.year).toEqual({ from: '2026-01-01', to: '2026-12-19' });
    expect(p.sinceTse).toEqual({ from: '2025-06-01', to: '2026-12-19' });
  });

  test('„Dieses Jahr“ starts with the TSE when it came this year', () => {
    const p = nachschauPresets(withTse('2026-12-01T09:00:00.000Z'), '2026-12-19');
    expect(p.year).toEqual({ from: '2026-12-01', to: '2026-12-19' });
  });

  test('without a TSE there is no „Seit TSE-Start“', () => {
    const p = nachschauPresets(withTse(null), '2026-12-19');
    expect(p.year).toEqual({ from: '2026-01-01', to: '2026-12-19' });
    expect(p.sinceTse).toBeNull();
  });

  test('the TSE start uses the Berlin day', () => {
    // 23:30 UTC am 31.12. ist in Berlin schon der 1.1.
    expect(berlinDay('2025-12-31T23:30:00.000Z')).toBe('2026-01-01');
    const p = nachschauPresets(withTse('2025-12-31T23:30:00.000Z'), '2026-03-01');
    expect(p.sinceTse?.from).toBe('2026-01-01');
  });
});

test('durationParts splits minutes into hours and minutes', () => {
  expect(durationParts(12)).toEqual({ hours: 0, minutes: 12 });
  expect(durationParts(135)).toEqual({ hours: 2, minutes: 15 });
  expect(durationParts(-5)).toEqual({ hours: 0, minutes: 0 });
});

test('mappeFallbackFilename', () => {
  expect(mappeFallbackFilename('mappe', { from: '2026-01-01', to: '2026-12-19' })).toBe(
    'Nachschau-Mappe_2026-01-01_2026-12-19.zip',
  );
  expect(mappeFallbackFilename('vd')).toBe('Verfahrensdokumentation.pdf');
});

function keys(value: unknown, prefix = ''): string[] {
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
  }
  return [prefix];
}

test('the Nachschau-Mappe texts exist in German and English', () => {
  const load = (lang: 'de' | 'en') =>
    JSON.parse(readFileSync(path.join(process.cwd(), 'src', 'messages', `${lang}.json`), 'utf8')) as {
      integrations: { tse: { mappe: unknown } };
      errors?: Record<string, unknown>;
    };
  const de = load('de');
  const en = load('en');
  expect(keys(en.integrations.tse.mappe).sort()).toEqual(keys(de.integrations.tse.mappe).sort());
  // du-Form, kein „Sie“ in der Ansprache.
  expect(JSON.stringify(de.integrations.tse.mappe)).not.toMatch(/\b(Sie|Ihre?n?)\b/);
});
