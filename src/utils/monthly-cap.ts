/**
 * Monatsdeckel der Freischaltung (API: BILLING_MONTHLY_CAP_EUR, 149 €):
 * der Tagespreis kostet je Organisation und Kalendermonat höchstens den
 * Deckel. Die API liefert die Aufteilung je Monat; hier nur die Aufbereitung
 * für Kaufdialog, Buchungsübersicht und Formular.
 */
import type { EventPriceMonth } from '@/types/billing';

/** Was eine Preisangabe der API zum Deckel mitbringt (ältere API: nichts). */
export interface CappedPrice {
  price: number;
  monthlyCap?: number;
  months?: EventPriceMonth[];
  cappedPrice?: number;
}

export type MonthCapState =
  /** Kein Deckel erreicht: Tage × Tagespreis. */
  | 'full'
  /** Diese Veranstaltung allein erreicht den Deckel. */
  | 'capped'
  /** Andere Freischaltungen im Monat haben schon einen Teil bezahlt. */
  | 'shared'
  /** Im Monat ist der Deckel schon voll: nichts mehr zu zahlen. */
  | 'free';

export interface MonthCapRow extends EventPriceMonth {
  state: MonthCapState;
  /** Was andere Freischaltungen im Monat schon auf den Deckel angerechnet haben. */
  paidElsewhere: number;
}

const EPSILON = 0.005;

/** Gilt ein Deckel (API mit Deckel und > 0)? */
export function hasMonthlyCap(price: CappedPrice): boolean {
  return (price.monthlyCap ?? 0) > 0 && Array.isArray(price.months);
}

/** Summe nach Deckel, vor Nachlass (ältere API: Tage × Tagespreis). */
export function cappedPriceOf(price: CappedPrice): number {
  return hasMonthlyCap(price) && typeof price.cappedPrice === 'number' ? price.cappedPrice : price.price;
}

/** Spart der Deckel bei dieser Veranstaltung etwas? */
export function capReduces(price: CappedPrice): boolean {
  return cappedPriceOf(price) + EPSILON < price.price;
}

/** Zeilen je Monat für die Anzeige. */
export function monthCapRows(price: CappedPrice): MonthCapRow[] {
  if (!hasMonthlyCap(price)) return [];
  const cap = price.monthlyCap ?? 0;
  return (price.months ?? []).map((m) => {
    const covered = Math.min(cap, m.base);
    const paidElsewhere = Math.max(0, Math.round((cap - m.charged) * 100) / 100);
    let state: MonthCapState = 'full';
    if (m.charged + EPSILON >= m.base) state = 'full';
    else if (m.charged <= EPSILON) state = 'free';
    else if (m.charged + EPSILON < covered) state = 'shared';
    else state = 'capped';
    return { ...m, state, paidElsewhere: state === 'shared' || state === 'free' ? paidElsewhere : 0 };
  });
}

/**
 * Die Monatszeilen lohnen sich, wenn der Deckel etwas abzieht oder die
 * Veranstaltung über einen Monatswechsel geht.
 */
export function showMonthRows(price: CappedPrice): boolean {
  const rows = monthCapRows(price);
  return rows.length > 1 || rows.some((r) => r.state !== 'full');
}

/** 'YYYY-MM' → „Dezember 2026“ bzw. „December 2026“. */
export function monthLabel(month: string, locale: string): string {
  const [year, mm] = month.split('-').map(Number);
  if (!year || !mm) return month;
  return new Intl.DateTimeFormat(locale.startsWith('en') ? 'en-GB' : 'de-DE', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, mm - 1, 15)));
}

/** Die Veranstaltungen, denen ein Storno-Einbehalt angerechnet wird (ohne Doppelte). */
export function capRetentionEvents(months: { events: string[] }[]): string[] {
  return [...new Set(months.flatMap((m) => m.events))];
}
