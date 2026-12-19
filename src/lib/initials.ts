/**
 * Initialen aus einem Namen: erster Buchstabe des ersten und des letzten
 * Wortes, höchstens zwei Zeichen, in Großbuchstaben.
 *
 * Nur Buchstaben und Ziffern zählen — Klammern, Anführungszeichen und
 * andere Satzzeichen nie („Anna (Demo)“ ergab vorher „A(“). Zusätze in
 * Klammern („(Demo)“, „(Aushilfe)“) gehören nicht zum Namen und fallen
 * weg, solange außerhalb noch etwas übrig bleibt. Ziffern bleiben, damit
 * anonymisierte Profile („Bedienung 3“) unterscheidbar sind.
 */
export function initials(name: string | null | undefined): string {
  const raw = (name ?? '').trim();
  const withoutBrackets = raw.replace(/[([{][^)\]}]*[)\]}]/g, ' ');
  const words = (hasWordChar(withoutBrackets) ? withoutBrackets : raw)
    .split(/\s+/)
    .map(firstWordChar)
    .filter((c): c is string => c !== null);
  if (words.length === 0) return '';
  const first = words[0];
  const last = words.length > 1 ? words[words.length - 1] : '';
  return `${first}${last}`.toLocaleUpperCase();
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

function hasWordChar(text: string): boolean {
  return WORD_CHAR.test(text);
}

function firstWordChar(word: string): string | null {
  return WORD_CHAR.exec(word)?.[0] ?? null;
}
