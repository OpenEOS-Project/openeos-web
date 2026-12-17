/** Bekannte Lücken in der Reihenfolge der Anzeige (Anschrift einmal). */
const KEYS = ['legalName', 'address', 'taxNumber', 'taxState', 'legalForm', 'notices'] as const;

export type KassenmeldungMissingKey = (typeof KEYS)[number];

/**
 * `missing` der API (`street`, `zip`, `city` einzeln) → Schlüssel für die
 * Anzeige: Anschrift einmal, Unbekanntes fällt weg.
 */
export function kassenmeldungMissingKeys(missing: string[]): KassenmeldungMissingKey[] {
  const mapped = new Set(
    missing.map((m) => (m === 'street' || m === 'zip' || m === 'city' ? 'address' : m))
  );
  return KEYS.filter((key) => mapped.has(key));
}
