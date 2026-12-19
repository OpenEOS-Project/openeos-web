import type { NachschauOverview } from '@/types/tse';

/**
 * Hilfen fuer die Nachschau-Mappe auf der Seite „Cloud-TSE“ (rein,
 * testbar). Zeitraeume sind Geschaeftstage (YYYY-MM-DD, 6–6 Uhr) wie bei
 * den Exporten der Kassen-Nachschau.
 */

export interface NachschauRange {
  from: string;
  to: string;
}

/** „Dieses Jahr“ (fruehestens ab der ersten TSE) und „Seit TSE-Start“. */
export function nachschauPresets(
  overview: Pick<NachschauOverview, 'tse'>,
  today: string,
): { year: NachschauRange; sinceTse: NachschauRange | null } {
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const first = overview.tse.firstActivatedAt ? berlinDay(overview.tse.firstActivatedAt) : null;
  return {
    year: { from: first && first > yearStart ? first : yearStart, to: today },
    sinceTse: first ? { from: first <= today ? first : today, to: today } : null,
  };
}

/** Tag (YYYY-MM-DD) eines Zeitpunkts in Berlin. */
export function berlinDay(iso: string | Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
}

/** Dauer in Minuten als Stunden und Minuten. */
export function durationParts(minutes: number): { hours: number; minutes: number } {
  const safe = Math.max(0, Math.round(minutes));
  return { hours: Math.floor(safe / 60), minutes: safe % 60 };
}

/** Ersatzname, falls die API den Dateinamen nicht per CORS freigibt. */
export function mappeFallbackFilename(kind: 'mappe' | 'vd', range?: NachschauRange): string {
  return kind === 'mappe' && range
    ? `Nachschau-Mappe_${range.from}_${range.to}.zip`
    : 'Verfahrensdokumentation.pdf';
}
