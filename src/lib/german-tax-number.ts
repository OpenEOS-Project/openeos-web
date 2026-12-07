/* Gespiegelt aus openeos-api src/common/utils/german-tax-number.ts – bei Änderungen beide anpassen. */
/**
 * Deutsche Steuernummer (Steuernummer des Finanzamts, nicht die
 * Steuer-IdNr. und nicht die USt-IdNr.) und Wirtschafts-Identifikations-
 * nummer (W-IdNr., § 139c AO).
 *
 * Fuer die Mitteilung nach § 146a Abs. 4 AO ist die Steuernummer der
 * Ordnungsbegriff (AEAO zu § 146a Nr. 1.16.2); ERiC erwartet sie im
 * 13-stelligen bundeseinheitlichen ELSTER-Format.
 *
 * Formate je Bundesland (Laenderformat → ELSTER-Format), Stand 2026-11-30:
 *
 *   BW  FFBBBUUUUP    → 28FF0BBBUUUUP      NI  FFBBBUUUUP    → 23FF0BBBUUUUP
 *   BY  FFFBBBUUUUP   → 9FFF0BBBUUUUP      NW  FFFBBBBUUUP   → 5FFF0BBBBUUUP
 *   BE  FFBBBUUUUP    → 11FF0BBBUUUUP      RP  FFBBBUUUUP    → 27FF0BBBUUUUP
 *   BB  0FFBBBUUUUP   → 30FF0BBBUUUUP      SL  0FFBBBUUUUP   → 10FF0BBBUUUUP
 *   HB  FFBBBUUUUP    → 24FF0BBBUUUUP      SN  2FFBBBUUUUP   → 32FF0BBBUUUUP
 *   HH  FFBBBUUUUP    → 22FF0BBBUUUUP      ST  1FFBBBUUUUP   → 31FF0BBBUUUUP
 *   HE  0FFBBBUUUUP   → 26FF0BBBUUUUP      SH  FFBBBUUUUP    → 21FF0BBBUUUUP
 *   MV  0FFBBBUUUUP   → 40FF0BBBUUUUP      TH  1FFBBBUUUUP   → 41FF0BBBUUUUP
 *
 * F = Finanzamt, B = Bezirk, U = Unterscheidungsnummer, P = Pruefziffer.
 * Das ELSTER-Format ist die 4-stellige Bundesfinanzamtsnummer + „0“ +
 * Bezirk/Unterscheidungsnummer/Pruefziffer (in NRW 4 + 3 statt 3 + 4
 * Stellen). Die ersten 4 Ziffern sind die Finanzamtsnummer, die ersten
 * Ziffern bestimmen das Land (9 = Bayern, 5 = NRW, sonst zweistellig).
 *
 * Quellen: Wikipedia „Steuernummer“ (Abschnitt „Aufbau der Steuernummer“,
 * dort mit BZSt und ELSTER-Dokumentation belegt) und die Tabelle in
 * python-stdnum `stdnum/de/stnr.py` (gleiche Zuordnung). Saarland: die
 * Quellen nennen „FF/BBB/UUUUP“ (10 Stellen) bzw. „0FF/BBB/UUUUP“
 * (11 Stellen) — beides ergibt dieselbe 13-stellige Nummer, wir nehmen
 * beides an. Die Pruefziffer wird nicht geprueft (das Verfahren ist je
 * Land verschieden, ELSTER prueft sie bei der Uebermittlung).
 *
 * Laenderformate sind mehrdeutig (10 Stellen passen zu BW, BE, HB, HH,
 * NI, RP, SH, SL; 11 Stellen zu BY, NW, BB, HE, MV, SL, SN, ST, TH),
 * deshalb braucht das Laenderformat immer das Bundesland. Beim
 * 13-stelligen Format ergibt es sich aus den ersten Ziffern.
 */

export const GERMAN_STATES = {
  BW: 'Baden-Württemberg',
  BY: 'Bayern',
  BE: 'Berlin',
  BB: 'Brandenburg',
  HB: 'Bremen',
  HH: 'Hamburg',
  HE: 'Hessen',
  MV: 'Mecklenburg-Vorpommern',
  NI: 'Niedersachsen',
  NW: 'Nordrhein-Westfalen',
  RP: 'Rheinland-Pfalz',
  SL: 'Saarland',
  SN: 'Sachsen',
  ST: 'Sachsen-Anhalt',
  SH: 'Schleswig-Holstein',
  TH: 'Thüringen',
} as const;

export type GermanState = keyof typeof GERMAN_STATES;
export const GERMAN_STATE_CODES = Object.keys(GERMAN_STATES) as GermanState[];

export function isGermanState(value: unknown): value is GermanState {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(GERMAN_STATES, value);
}

interface StateFormat {
  /** Laenderformate (Muster aus F, B, U, P und festen Ziffern). */
  regional: string[];
  /** 13-stelliges ELSTER-Format. */
  federal: string;
}

const FORMATS: Record<GermanState, StateFormat> = {
  BW: { regional: ['FFBBBUUUUP'], federal: '28FF0BBBUUUUP' },
  BY: { regional: ['FFFBBBUUUUP'], federal: '9FFF0BBBUUUUP' },
  BE: { regional: ['FFBBBUUUUP'], federal: '11FF0BBBUUUUP' },
  BB: { regional: ['0FFBBBUUUUP'], federal: '30FF0BBBUUUUP' },
  HB: { regional: ['FFBBBUUUUP'], federal: '24FF0BBBUUUUP' },
  HH: { regional: ['FFBBBUUUUP'], federal: '22FF0BBBUUUUP' },
  HE: { regional: ['0FFBBBUUUUP'], federal: '26FF0BBBUUUUP' },
  MV: { regional: ['0FFBBBUUUUP'], federal: '40FF0BBBUUUUP' },
  NI: { regional: ['FFBBBUUUUP'], federal: '23FF0BBBUUUUP' },
  NW: { regional: ['FFFBBBBUUUP'], federal: '5FFF0BBBBUUUP' },
  RP: { regional: ['FFBBBUUUUP'], federal: '27FF0BBBUUUUP' },
  SL: { regional: ['0FFBBBUUUUP', 'FFBBBUUUUP'], federal: '10FF0BBBUUUUP' },
  SN: { regional: ['2FFBBBUUUUP'], federal: '32FF0BBBUUUUP' },
  ST: { regional: ['1FFBBBUUUUP'], federal: '31FF0BBBUUUUP' },
  SH: { regional: ['FFBBBUUUUP'], federal: '21FF0BBBUUUUP' },
  TH: { regional: ['1FFBBBUUUUP'], federal: '41FF0BBBUUUUP' },
};

/** Muster → RegExp mit Gruppen fuer F, B, U, P (feste Ziffern muessen passen). */
function patternRegex(pattern: string): RegExp {
  const source = pattern.replace(/([FBUP])\1*/g, (m) => `(\\d{${m.length}})`);
  return new RegExp(`^${source}$`);
}

function parts(
  pattern: string,
  digits: string
): { f: string; b: string; u: string; p: string } | null {
  const match = patternRegex(pattern).exec(digits);
  if (!match) return null;
  const [, f, b, u, p] = match;
  return { f, b, u, p };
}

function fill(pattern: string, values: { f: string; b: string; u: string; p: string }): string {
  const order = [values.f, values.b, values.u, values.p];
  let i = 0;
  return pattern.replace(/([FBUP])\1*/g, () => order[i++]);
}

/** Nur Ziffern; erlaubt sind Schraegstriche, Leerzeichen, Punkte, Bindestriche. */
export function taxNumberDigits(value: string): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed || !/^[0-9/\s.-]+$/.test(trimmed)) return null;
  return trimmed.replace(/\D/g, '');
}

/** Land eines 13-stelligen ELSTER-Formats (aus den ersten Ziffern). */
export function stateOfFederalTaxNumber(digits: string): GermanState | null {
  if (!/^\d{13}$/.test(digits)) return null;
  for (const state of GERMAN_STATE_CODES) {
    if (parts(FORMATS[state].federal, digits)) return state;
  }
  return null;
}

export type TaxNumberFormat = 'regional' | 'federal';

export interface ParsedTaxNumber {
  /** Formal gueltig (Laenge, Muster des Landes). */
  valid: boolean;
  /** Ziffern, wie eingegeben (ohne Trennzeichen). */
  digits: string | null;
  format: TaxNumberFormat | null;
  /** Bundesland: aus dem 13-stelligen Format oder der Eingabe. */
  state: GermanState | null;
  /** 13-stelliges ELSTER-Format, wenn bestimmbar. */
  federal: string | null;
  /** Bundesfinanzamtsnummer (erste 4 Stellen des ELSTER-Formats). */
  taxOffice: string | null;
  /**
   * Warum nicht gueltig/vollstaendig:
   * - `format`: keine 10, 11 oder 13 Ziffern bzw. unbekannte Laenderkennung,
   * - `state_required`: Laenderformat ohne Bundesland,
   * - `state_mismatch`: passt nicht zum Muster des Bundeslands.
   */
  problem: 'format' | 'state_required' | 'state_mismatch' | null;
}

/**
 * Steuernummer pruefen und ins ELSTER-Format umrechnen. `state` ist das
 * Bundesland aus den Steuerangaben (nur fuer das Laenderformat noetig).
 */
export function parseGermanTaxNumber(
  value: string | null | undefined,
  state?: string | null
): ParsedTaxNumber {
  const empty: ParsedTaxNumber = {
    valid: false,
    digits: null,
    format: null,
    state: null,
    federal: null,
    taxOffice: null,
    problem: 'format',
  };
  const digits = taxNumberDigits(value ?? '');
  if (!digits) return empty;
  const given = isGermanState(state) ? state : null;

  if (digits.length === 13) {
    const derived = stateOfFederalTaxNumber(digits);
    if (!derived) return { ...empty, digits, format: 'federal' };
    return {
      valid: true,
      digits,
      format: 'federal',
      state: derived,
      federal: digits,
      taxOffice: digits.slice(0, 4),
      problem: null,
    };
  }
  if (digits.length !== 10 && digits.length !== 11) {
    return { ...empty, digits };
  }
  // Passt das Laenderformat zu irgendeinem Land?
  const fitsSomewhere = GERMAN_STATE_CODES.some((code) =>
    FORMATS[code].regional.some((pattern) => parts(pattern, digits))
  );
  if (!fitsSomewhere) return { ...empty, digits, format: 'regional' };
  if (!given) {
    return {
      ...empty,
      digits,
      format: 'regional',
      problem: 'state_required',
    };
  }
  const format = FORMATS[given];
  for (const pattern of format.regional) {
    const values = parts(pattern, digits);
    if (!values) continue;
    const federal = fill(format.federal, values);
    return {
      valid: true,
      digits,
      format: 'regional',
      state: given,
      federal,
      taxOffice: federal.slice(0, 4),
      problem: null,
    };
  }
  return {
    ...empty,
    digits,
    format: 'regional',
    state: given,
    problem: 'state_mismatch',
  };
}

/** Formal gueltig (10/11 Ziffern im Laenderformat oder 13 im ELSTER-Format)? */
export function isWellFormedGermanTaxNumber(value: string): boolean {
  const digits = taxNumberDigits(value);
  if (!digits) return false;
  if (digits.length === 13) return !!stateOfFederalTaxNumber(digits);
  return (
    (digits.length === 10 || digits.length === 11) &&
    GERMAN_STATE_CODES.some((code) =>
      FORMATS[code].regional.some((pattern) => parts(pattern, digits))
    )
  );
}

// ------------------------------------------------------------- W-IdNr.

/**
 * Wirtschafts-Identifikationsnummer (§ 139c AO): „DE“ + 9 Ziffern, dazu
 * nach einem Bindestrich ein 5-stelliges Unterscheidungsmerkmal fuer die
 * wirtschaftliche Taetigkeit, z. B. DE123456789-00001.
 */
export function normalizeWIdNr(value: string): string {
  return (value ?? '').replace(/\s+/g, '').toUpperCase();
}

export function isValidWIdNr(value: string): boolean {
  return /^DE\d{9}-\d{5}$/.test(normalizeWIdNr(value));
}
