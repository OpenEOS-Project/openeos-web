import { formatAmount } from './format-money';
import { isOnStep, toCents } from './rounding';
import type { CurrencyDefinition } from './types';

export type PriceInputCheck =
  | { ok: true; value: number }
  | { ok: false; error: 'invalid' }
  /** `value` ist der gelesene Betrag, damit das Formular ihn nicht stillschweigend durch einen alten ersetzt. */
  | { ok: false; error: 'notOnStep'; value: number };

/** Anzeige im Feld: Dezimaltrenner der Waehrung, ohne Tausendertrenner (sonst springt der Cursor). */
export function formatPriceInput(value: number | string, currency: CurrencyDefinition): string {
  const amount = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.'));
  if (!Number.isFinite(amount)) return '';
  return formatAmount(amount, { ...currency, format: { ...currency.format, groupSeparator: '' } });
}

const DISPLAY_SPACES = /['’\s  ]/g;

/**
 * Liest die Eingabe (auch „5.-“, „5,–“ und „4,50 Euro“): `,` oder `.` als Dezimaltrenner (stehen beide da, gilt der
 * letzte), alles andere (`'`, `’`, Leerzeichen, der jeweils andere Trenner)
 * ist ein Tausendertrenner. Zu viele Nachkommastellen werden auf die kleinste
 * Einheit gerundet; liegt das Ergebnis dann nicht auf dem Schritt der Waehrung
 * (CHF 0.05), ist es `notOnStep`.
 */
export function checkPriceInput(text: string, currency: CurrencyDefinition): PriceInputCheck {
  let cleaned = text;
  // Längste Beschriftung zuerst, damit „CHF“ nicht vor „CHF“-Teilen anderer Formen greift.
  const labels = [...new Set([currency.symbol, currency.short, currency.ascii, '€'])].sort((a, b) => b.length - a.length);
  for (const label of labels) cleaned = cleaned.split(label).join('');
  // Schweizer/deutsche Schreibweisen: „5.-“, „5,–“, „4,50 Euro“, „Fr. 5“. Reine Wörter fallen weg.
  cleaned = cleaned.replace(/[A-Za-zÄÖÜäöüß]+\.?/g, '');
  const raw = cleaned.replace(DISPLAY_SPACES, '').replace(/(?<=\d)[.,]?[-–—]+$/, '');
  if (!/^-?[\d.,]*\d[\d.,]*$|^-?\d+[.,]$/.test(raw)) return { ok: false, error: 'invalid' };

  const negative = raw.startsWith('-');
  const body = negative ? raw.slice(1) : raw;
  const lastDot = body.lastIndexOf('.');
  const lastComma = body.lastIndexOf(',');

  let decimal: string | null = null;
  if (lastDot >= 0 && lastComma >= 0) {
    decimal = lastDot > lastComma ? '.' : ',';
  } else {
    const sep = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null;
    if (sep) {
      const count = body.split(sep).length - 1;
      const looksGrouped = /^\d{1,3}[.,]\d{3}$/.test(body) && sep === currency.format.groupSeparator;
      decimal = count === 1 && !looksGrouped ? sep : null;
    }
  }

  const group = decimal === '.' ? ',' : '.';
  const [intRaw, fracRaw = ''] = decimal ? splitAtLast(body, decimal) : [body, ''];
  const intParts = intRaw.split(group);
  if (intParts.slice(1).some((part) => part.length !== 3) || intParts[0] === '') {
    if (!(intParts.length === 1 && intParts[0] === '')) return { ok: false, error: 'invalid' };
  }
  if (/[.,]/.test(fracRaw)) return { ok: false, error: 'invalid' };

  const amount = Number(`${intParts.join('') || '0'}.${fracRaw || '0'}`);
  if (!Number.isFinite(amount)) return { ok: false, error: 'invalid' };
  const value = (negative ? -1 : 1) * (toCents(amount) / 100);
  if (currency.roundingStep > 0.01 && !isOnStep(value, currency.roundingStep)) {
    return { ok: false, error: 'notOnStep', value };
  }
  return { ok: true, value: value || 0 };
}

function splitAtLast(text: string, sep: string): [string, string] {
  const index = text.lastIndexOf(sep);
  return [text.slice(0, index), text.slice(index + 1)];
}

/** Betrag aus der Eingabe, `null` wenn nicht lesbar oder nicht auf dem Schritt der Waehrung. */
export function parsePriceInput(text: string, currency: CurrencyDefinition): number | null {
  const result = checkPriceInput(text, currency);
  return result.ok ? result.value : null;
}
