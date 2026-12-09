import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

/*
 * Der Verlauf in der Bestelldetailansicht uebersetzt jeden Ereignistyp der
 * API (`order_events.type`). Fehlt ein Text, steht der rohe Schluessel in
 * der Oberflaeche (Smoke-Test 2026-12-07). Diese Typen kamen mit der
 * CHF-Unterstuetzung (Betragspruefung, Wiederholung, Pruefung erledigt).
 */
const CHF_EVENT_TYPES = ['payment_total_mismatch', 'review_resolved', 'payment_repeat_ignored'];

function timelineEvents(lang: 'de' | 'en'): Record<string, string> {
  const file = path.join(process.cwd(), 'src', 'messages', `${lang}.json`);
  const messages = JSON.parse(readFileSync(file, 'utf8'));
  return messages.orders.history.timelineEvents;
}

for (const lang of ['de', 'en'] as const) {
  test(`order timeline: ${lang} names the payment review events`, () => {
    const events = timelineEvents(lang);
    for (const type of CHF_EVENT_TYPES) {
      expect(typeof events[type], `${lang}: ${type}`).toBe('string');
      expect(events[type].length, `${lang}: ${type}`).toBeGreaterThan(0);
    }
  });
}
