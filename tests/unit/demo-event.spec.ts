import { expect, test } from '@playwright/test';

import {
  defaultCopySourceId,
  demoDaysLeft,
  forgetDemoPins,
  isDemoEvent,
  recallDemoPins,
  rememberDemoPins,
} from '@/lib/demo-event';
import { withDemoEvent } from '@/app/[locale]/(dashboard)/dashboard/components/dashboard-range';

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

test.describe('demo event helpers', () => {
  test('recognises demo events only by the flag', () => {
    expect(isDemoEvent({ isDemo: true })).toBe(true);
    expect(isDemoEvent({ isDemo: false })).toBe(false);
    expect(isDemoEvent({})).toBe(false);
    expect(isDemoEvent(null)).toBe(false);
  });

  test('never picks the demo as the default template, but keeps it selectable', () => {
    const events = [
      { id: 'demo', isDemo: true },
      { id: 'fest-2026', isDemo: false },
      { id: 'fest-2025' },
    ];
    expect(defaultCopySourceId(events)).toBe('fest-2026');
    expect(defaultCopySourceId([{ id: 'demo', isDemo: true }])).toBe('');
    expect(defaultCopySourceId([])).toBe('');
  });

  test('keeps waiter PINs per demo in the session store and drops them on delete', () => {
    const store = memoryStore();
    rememberDemoPins('e1', [{ name: 'Anna (Demo)', shortName: 'Anna', pin: '4821' }], store);
    expect(recallDemoPins('e1', store)).toEqual([{ name: 'Anna (Demo)', shortName: 'Anna', pin: '4821' }]);
    expect(recallDemoPins('e2', store)).toEqual([]);
    forgetDemoPins('e1', store);
    expect(recallDemoPins('e1', store)).toEqual([]);
  });

  test('ignores broken or foreign session data', () => {
    const store = memoryStore();
    store.setItem('openeos.demoEvent.pins.e1', '{nope');
    expect(recallDemoPins('e1', store)).toEqual([]);
    store.setItem('openeos.demoEvent.pins.e1', JSON.stringify([{ name: 'X', pin: 'abcd' }, { name: 'Ben', shortName: null, pin: '1234' }]));
    expect(recallDemoPins('e1', store)).toEqual([{ name: 'Ben', shortName: null, pin: '1234' }]);
    expect(recallDemoPins('e1', null)).toEqual([]);
  });

  test('counts the days until the automatic deletion', () => {
    const now = new Date('2026-12-02T12:00:00Z');
    expect(demoDaysLeft('2026-12-02T10:00:00Z', now)).toBe(30);
    expect(demoDaysLeft('2026-11-03T12:00:00Z', now)).toBe(1);
    expect(demoDaysLeft('2026-10-01T12:00:00Z', now)).toBe(0);
    expect(demoDaysLeft(null, now)).toBeNull();
    expect(demoDaysLeft('kaputt', now)).toBeNull();
  });

  test('scopes the dashboard to the demo only while the demo is the running event', () => {
    const range = { key: 'today' as const, query: { startDate: '2026-12-02', endDate: '2026-12-02' } };
    expect(withDemoEvent(range, { id: 'd1', isDemo: true }).query).toEqual({
      startDate: '2026-12-02',
      endDate: '2026-12-02',
      eventId: 'd1',
    });
    expect(withDemoEvent(range, { id: 'e1', isDemo: false })).toBe(range);
    expect(withDemoEvent(range, null)).toBe(range);
  });
});
