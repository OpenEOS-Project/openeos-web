/**
 * Geschäftstage im Dauerbetrieb (Vereinsheim, Kiosk, Kantine).
 *
 * Ein Geschäftstag läuft vom Tageswechsel (Server: `BUSINESS_DAY_START_HOUR`,
 * Standard 6 Uhr) bis zum nächsten — der Verkauf um 2 Uhr nachts zählt noch
 * zum Vortag. „Heute“, „Gestern“, „Diese Woche“ und „Dieser Monat“ sind
 * deshalb keine Kalendertage, sondern Geschäftstage.
 *
 * Die Berichte rechnen das auf dem Server um (`businessDays=true` mit reinen
 * Daten). Für Endpunkte ohne diesen Schalter (Bestellliste im Dashboard)
 * gibt es `businessDayBounds` mit Zeitpunkten in der Zone des Browsers.
 */
import { addDays, dayKeyOf, parseDayKey, type DayKey } from '@/utils/calendar-date';
import type { Event } from '@/types/event';

export const DEFAULT_DAY_START_HOUR = 6;

export type BusinessRange = 'today' | 'yesterday' | 'week' | 'month';

/** Läuft die Veranstaltung im Dauerbetrieb (auch beendet)? */
export function isPermanentEvent(event: Pick<Event, 'isPermanent'> | null | undefined): boolean {
  return event?.isPermanent === true;
}

/** Dauerbetrieb ohne Ende — läuft offen weiter. */
export function isOpenPermanent(event: Pick<Event, 'isPermanent' | 'endDate'> | null | undefined): boolean {
  return event?.isPermanent === true && !event.endDate;
}

/** Den Tageswechsel auf 1–23 bringen, sonst 6 (wie der Server). */
export function normalizeDayStartHour(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 23
    ? value
    : DEFAULT_DAY_START_HOUR;
}

/** Geschäftstag eines Zeitpunkts (Zone des Browsers): vor dem Tageswechsel der Vortag. */
export function businessDayKey(now: Date, dayStartHour: number = DEFAULT_DAY_START_HOUR): DayKey {
  const today = dayKeyOf(now);
  return now.getHours() < normalizeDayStartHour(dayStartHour) ? addDays(today, -1) : today;
}

/**
 * Erster und letzter Geschäftstag eines Schnellbereichs, bezogen auf den
 * Geschäftstag `today`. Die Woche beginnt am Montag, der Monat am 1.; beide
 * enden mit heute.
 */
export function businessRangeKeys(range: BusinessRange, today: DayKey): { start: DayKey; end: DayKey } {
  switch (range) {
    case 'yesterday': {
      const yesterday = addDays(today, -1);
      return { start: yesterday, end: yesterday };
    }
    case 'week': {
      const weekday = parseDayKey(today).getDay(); // 0 = Sonntag
      return { start: addDays(today, -((weekday + 6) % 7)), end: today };
    }
    case 'month':
      return { start: `${today.slice(0, 8)}01`, end: today };
    default:
      return { start: today, end: today };
  }
}

/**
 * Geschäftstage `start` bis einschließlich `end` als Zeitpunkte (ISO) in der
 * Zone des Browsers: vom Tageswechsel am ersten Tag bis eine Millisekunde
 * vor dem Tageswechsel nach dem letzten (die API filtert einschließlich).
 * Über die Wanduhr gebaut, damit die Nacht der Zeitumstellung stimmt.
 */
export function businessDayBounds(
  start: DayKey,
  end: DayKey,
  dayStartHour: number = DEFAULT_DAY_START_HOUR,
): { startDate: string; endDate: string } {
  const hour = normalizeDayStartHour(dayStartHour);
  const [first, last] = start <= end ? [start, end] : [end, start];
  const from = parseDayKey(first);
  from.setHours(hour, 0, 0, 0);
  const to = parseDayKey(addDays(last, 1));
  to.setHours(hour, 0, 0, 0);
  return { startDate: from.toISOString(), endDate: new Date(to.getTime() - 1).toISOString() };
}

/** „06:00“ für den Tageswechsel. */
export function formatDayStartHour(hour: number): string {
  return `${String(normalizeDayStartHour(hour)).padStart(2, '0')}:00`;
}

/**
 * Vorverkauf im Shop: nur bei einem Zeitraum. Im Dauerbetrieb gibt es kein
 * „vor der Veranstaltung“ — der Schalter ist ausgeblendet und wird beim
 * Speichern ausgeschaltet, damit kein verdeckter Wert stehen bleibt.
 */
export function presaleFor(permanent: boolean, presale: boolean | undefined): boolean {
  return !permanent && presale === true;
}
