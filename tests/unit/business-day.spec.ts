import { expect, test } from '@playwright/test';

import {
  businessDayBounds,
  businessDayKey,
  businessRangeKeys,
  formatDayStartHour,
  isOpenPermanent,
  isPermanentEvent,
  normalizeDayStartHour,
  presaleFor,
} from '@/lib/business-day';

import { inTimeZone, TIME_ZONES } from './helpers';

test.describe('business days (Dauerbetrieb)', () => {
  test('recognises permanent and open permanent events', () => {
    expect(isPermanentEvent({ isPermanent: true })).toBe(true);
    expect(isPermanentEvent({})).toBe(false);
    expect(isOpenPermanent({ isPermanent: true, endDate: null })).toBe(true);
    expect(isOpenPermanent({ isPermanent: true, endDate: '2026-12-31T23:00:00.000Z' })).toBe(false);
    expect(isOpenPermanent({ isPermanent: false, endDate: null })).toBe(false);
  });

  test('normalises the cut-off hour like the server', () => {
    expect(normalizeDayStartHour(5)).toBe(5);
    expect(normalizeDayStartHour(0)).toBe(6);
    expect(normalizeDayStartHour(24)).toBe(6);
    expect(normalizeDayStartHour(undefined)).toBe(6);
    expect(formatDayStartHour(6)).toBe('06:00');
  });

  for (const timeZone of TIME_ZONES) {
    test(`before the cut-off it is still the previous business day (${timeZone})`, () => {
      inTimeZone(timeZone, () => {
        expect(businessDayKey(new Date(2026, 11, 4, 3, 30), 6)).toBe('2026-12-03');
        expect(businessDayKey(new Date(2026, 11, 4, 6, 0), 6)).toBe('2026-12-04');
        expect(businessDayKey(new Date(2026, 11, 4, 5, 30), 5)).toBe('2026-12-04');
      });
    });
  }

  test('quick ranges: yesterday, week from Monday, month from the 1st', () => {
    // 3.12.2026 ist ein Donnerstag.
    expect(businessRangeKeys('today', '2026-12-03')).toEqual({ start: '2026-12-03', end: '2026-12-03' });
    expect(businessRangeKeys('yesterday', '2026-12-03')).toEqual({ start: '2026-12-02', end: '2026-12-02' });
    expect(businessRangeKeys('week', '2026-12-03')).toEqual({ start: '2026-11-30', end: '2026-12-03' });
    expect(businessRangeKeys('week', '2026-12-06')).toEqual({ start: '2026-11-30', end: '2026-12-06' }); // Sonntag
    expect(businessRangeKeys('week', '2026-11-30')).toEqual({ start: '2026-11-30', end: '2026-11-30' }); // Montag
    expect(businessRangeKeys('month', '2026-12-03')).toEqual({ start: '2026-12-01', end: '2026-12-03' });
    expect(businessRangeKeys('yesterday', '2027-01-01')).toEqual({ start: '2026-12-31', end: '2026-12-31' });
  });

  test('bounds follow the wall clock across daylight saving changes (Berlin)', () => {
    inTimeZone('Europe/Berlin', () => {
      // 24.10.2026: 6 Uhr MESZ bis 25.10. 6 Uhr MEZ — 25 Stunden.
      expect(businessDayBounds('2026-10-24', '2026-10-24', 6)).toEqual({
        startDate: '2026-10-24T04:00:00.000Z',
        endDate: '2026-10-25T04:59:59.999Z',
      });
      // 28.03.2026: 6 Uhr MEZ bis 29.03. 6 Uhr MESZ — 23 Stunden.
      expect(businessDayBounds('2026-03-28', '2026-03-28', 6)).toEqual({
        startDate: '2026-03-28T05:00:00.000Z',
        endDate: '2026-03-29T03:59:59.999Z',
      });
      // Vertauschte Tage werden getauscht.
      expect(businessDayBounds('2026-12-03', '2026-12-01', 6).startDate).toBe('2026-12-01T05:00:00.000Z');
    });
  });

  test('no shop presale in permanent operation', () => {
    expect(presaleFor(false, true)).toBe(true);
    expect(presaleFor(false, undefined)).toBe(false);
    expect(presaleFor(true, true)).toBe(false);
  });
});
