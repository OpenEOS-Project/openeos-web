import { ApiException } from '@/types/api';

/**
 * SumUp einrichten: Nach dem Speichern der Zugangsdaten läuft sofort der
 * Verbindungstest. Die API lehnt dort ein SumUp-Konto ab, dessen Währung von
 * der der Organisation abweicht (400 SUMUP_CURRENCY_MISMATCH, params
 * `merchantCurrency` und `currency`); die Zugangsdaten bleiben gespeichert.
 */

export const SUMUP_CURRENCY_MISMATCH = 'SUMUP_CURRENCY_MISMATCH';

/** Nach dem Speichern: testen, sobald ein Händlercode hinterlegt ist. */
export function nextActionAfterSave(saved: { merchantCode?: string | null } | null | undefined): 'test' | 'none' {
  return saved?.merchantCode ? 'test' : 'none';
}

export type SumUpTestOutcome =
  | { kind: 'ok' }
  | { kind: 'currency-mismatch'; merchantCurrency?: string; currency?: string }
  | { kind: 'other' };

/** Ordnet den Fehler des Verbindungstests ein (`null`/`undefined`: kein Fehler). */
export function testOutcomeOf(error: unknown): SumUpTestOutcome {
  if (error === null || error === undefined) return { kind: 'ok' };
  if (error instanceof ApiException && (error.code === SUMUP_CURRENCY_MISMATCH || error.reason === SUMUP_CURRENCY_MISMATCH)) {
    const { merchantCurrency, currency } = error.params ?? {};
    return {
      kind: 'currency-mismatch',
      ...(typeof merchantCurrency === 'string' ? { merchantCurrency } : {}),
      ...(typeof currency === 'string' ? { currency } : {}),
    };
  }
  return { kind: 'other' };
}
