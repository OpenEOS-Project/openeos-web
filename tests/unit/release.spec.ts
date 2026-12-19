import { expect, test } from '@playwright/test';

import {
  dateOfVersion,
  formatReleaseDate,
  groupByRelease,
  isDateVersion,
  releaseOf,
  shownVersion,
  versionTag,
} from '@/lib/release';
import type { ChangelogEintrag } from '@/types/changelog';

import { inTimeZone, TIME_ZONES } from './helpers';

const eintrag = (datum: string, version: string | null, versionType?: 'legacy' | 'date'): ChangelogEintrag => ({
  datum,
  art: 'neu',
  titel: { de: datum, en: datum },
  text: { de: 'x', en: 'x' },
  version,
  ...(versionType ? { versionType } : {}),
});

test.describe('release: date labels after 2.0', () => {
  test('recognizes date labels', () => {
    expect(isDateVersion('2026.12.21')).toBe(true);
    expect(isDateVersion('2026.12.21.2')).toBe(true);
    expect(isDateVersion('2.0')).toBe(false);
    expect(isDateVersion('1.0.123')).toBe(false);
    expect(isDateVersion('dev')).toBe(false);
    expect(dateOfVersion('2026.12.21.3')).toBe('2026-12-21');
    expect(dateOfVersion('1.0.123')).toBeNull();
  });

  test('reads the new API shape', () => {
    expect(releaseOf({ datum: '2026-12-18', version: '2.0', versionType: 'legacy' })).toEqual({
      version: '2.0',
      art: 'legacy',
    });
    expect(releaseOf({ datum: '2026-12-19', version: '2026.12.19', versionType: 'date' })).toEqual({
      version: '2026.12.19',
      art: 'date',
      datum: '2026-12-19',
    });
  });

  test('tolerates the old API shape (no versionType, null after 2.0)', () => {
    expect(releaseOf({ datum: '2026-10-29', version: '1.7' })).toEqual({ version: '1.7', art: 'legacy' });
    expect(releaseOf({ datum: '2026-12-19', version: null })).toEqual({
      version: '2026.12.19',
      art: 'date',
      datum: '2026-12-19',
    });
    expect(releaseOf({ datum: null, version: null })).toBeNull();
    expect(releaseOf({})).toBeNull();
  });

  test('formats the release date per language, in every time zone', () => {
    for (const zone of TIME_ZONES) {
      inTimeZone(zone, () => {
        expect(formatReleaseDate('2026-12-19', 'de')).toBe('19. Dezember 2026');
        expect(formatReleaseDate('2026-12-19', 'en')).toBe('19 December 2026');
      });
    }
  });

  test('a production build shows its own date label', () => {
    expect(shownVersion('2026.12.21', '2026.12.19')).toBe('2026.12.21');
    expect(shownVersion('2026.12.21.2', null)).toBe('2026.12.21.2');
    // Dev-Builds und lokal: neuester Stand aus dem Changelog, sonst Build
    expect(shownVersion('1.0.456', '2026.12.19')).toBe('2026.12.19');
    expect(shownVersion('1.0.456', null)).toBe('1.0.456');
    expect(shownVersion('dev', '2.0')).toBe('2.0');
    expect(shownVersion('dev', null)).toBe('dev');
    expect(versionTag('2026.12.21')).toBe('v2026.12.21');
    expect(versionTag('dev')).toBe('dev');
  });

  test('groups entries by release', () => {
    const gruppen = groupByRelease([
      eintrag('2026-12-21', '2026.12.21', 'date'),
      eintrag('2026-12-19', null),
      eintrag('2026-12-19', '2026.12.19', 'date'),
      eintrag('2026-12-18', '2.0', 'legacy'),
      eintrag('2026-12-18', '2.0'),
    ]);
    expect(gruppen.map((g) => [g.release?.version, g.eintraege.length])).toEqual([
      ['2026.12.21', 1],
      ['2026.12.19', 2],
      ['2.0', 2],
    ]);
  });
});
