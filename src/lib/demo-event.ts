import type { Event } from '@/types/event';

/**
 * Demo-Veranstaltung mit Beispieldaten (API: `/organizations/:id/demo-event`).
 * Reine Hilfen ohne React, damit sie sich testen lassen.
 */

export function isDemoEvent(event: Pick<Event, 'isDemo'> | null | undefined): boolean {
  return event?.isDemo === true;
}

/**
 * Vorlage beim Anlegen einer eigenen Veranstaltung: die mit dem jüngsten
 * Beginn — aber nie ungefragt die Demo. Sonst bekäme das erste echte Fest
 * still die Beispielkarte; wer sie will, wählt sie aus („Als Vorlage nutzen“).
 */
export function defaultCopySourceId<T extends Pick<Event, 'id' | 'isDemo'>>(eventsByStart: T[]): string {
  return eventsByStart.find((event) => !isDemoEvent(event))?.id ?? '';
}

/** Eine Demo-Bedienung mit PIN (nur direkt nach dem Anlegen bekannt). */
export interface DemoWaiterPin {
  name: string;
  shortName: string | null;
  pin: string;
}

const PIN_STORAGE_PREFIX = 'openeos.demoEvent.pins.';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function sessionStore(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/**
 * Die PINs der Demo-Bedienungen gibt der Server nur einmal heraus. Für die
 * Anleitung bleiben sie in dieser Browser-Sitzung (sessionStorage) — nicht
 * dauerhaft und nie auf dem Server im Klartext.
 */
export function rememberDemoPins(eventId: string, pins: DemoWaiterPin[], store: StorageLike | null = sessionStore()): void {
  if (!store || pins.length === 0) return;
  try {
    store.setItem(PIN_STORAGE_PREFIX + eventId, JSON.stringify(pins));
  } catch {
    // Speicher voll oder gesperrt: dann eben ohne PINs in der Anleitung.
  }
}

export function recallDemoPins(eventId: string, store: StorageLike | null = sessionStore()): DemoWaiterPin[] {
  if (!store) return [];
  try {
    const raw = store.getItem(PIN_STORAGE_PREFIX + eventId);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is DemoWaiterPin =>
        !!p && typeof p === 'object' && typeof (p as DemoWaiterPin).name === 'string' && /^\d{4,6}$/.test(String((p as DemoWaiterPin).pin)),
    );
  } catch {
    return [];
  }
}

export function forgetDemoPins(eventId: string, store: StorageLike | null = sessionStore()): void {
  try {
    store?.removeItem(PIN_STORAGE_PREFIX + eventId);
  } catch {
    // egal
  }
}

/** Tage bis zum automatischen Löschen (Server: DEMO_EVENT_RETENTION_DAYS, Standard 30). */
export function demoDaysLeft(createdAt: string | null | undefined, now: Date = new Date(), retentionDays = 30): number | null {
  if (!createdAt) return null;
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(created)) return null;
  const left = Math.ceil((created + retentionDays * 86_400_000 - now.getTime()) / 86_400_000);
  return Math.max(0, left);
}

/** Wege zum Ausprobieren — alles bestehende Seiten. */
export const DEMO_LINKS = {
  pairPos: '/device/pair?type=pos',
  pairDisplay: '/device/pair?type=display',
  devices: '/devices',
  waiters: '/waiters',
  tables: '/tables',
  shifts: '/shifts',
  reports: '/reports',
  orders: '/orders',
  dashboard: '/dashboard',
} as const;
