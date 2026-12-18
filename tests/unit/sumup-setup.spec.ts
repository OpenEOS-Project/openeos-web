import { expect, test } from '@playwright/test';

import { nextActionAfterSave, testOutcomeOf } from '@/utils/sumup-setup';
import { ApiException } from '@/types/api';

/*
 * SumUp einrichten: nach dem Speichern der Zugangsdaten läuft sofort der
 * Verbindungstest; eine andere Kontowährung als die der Organisation wird
 * als eigener Fall erkannt (Zugangsdaten bleiben gespeichert).
 */

test('nach erfolgreichem Speichern läuft der Verbindungstest', () => {
  expect(nextActionAfterSave({ merchantCode: 'M1' }, true)).toBe('test');
});

test('ohne Händlercode gibt es nichts zu testen', () => {
  expect(nextActionAfterSave({ merchantCode: '' }, true)).toBe('none');
  expect(nextActionAfterSave(undefined, true)).toBe('none');
});

test('ältere API ohne Fähigkeit `currency`: kein automatischer Test (wie bisher)', () => {
  expect(nextActionAfterSave({ merchantCode: 'M1' }, false)).toBe('none');
});

test('Testergebnis ohne Fehler ist ok', () => {
  expect(testOutcomeOf(null)).toEqual({ kind: 'ok' });
});

test('SUMUP_CURRENCY_MISMATCH liefert die Währungen', () => {
  const error = new ApiException('SUMUP_CURRENCY_MISMATCH', 'x', 400, undefined, undefined, {
    merchantCurrency: 'EUR',
    currency: 'CHF',
  });
  expect(testOutcomeOf(error)).toEqual({ kind: 'currency-mismatch', merchantCurrency: 'EUR', currency: 'CHF' });
});

test('Währungskonflikt ohne params bleibt erkennbar', () => {
  const error = new ApiException('SUMUP_CURRENCY_MISMATCH', 'x', 400);
  expect(testOutcomeOf(error)).toEqual({ kind: 'currency-mismatch' });
});

test('Reason SUMUP_CURRENCY_MISMATCH zählt auch', () => {
  const error = new ApiException('BAD_REQUEST', 'x', 400, undefined, 'SUMUP_CURRENCY_MISMATCH');
  expect(testOutcomeOf(error).kind).toBe('currency-mismatch');
});

test('andere Fehler bleiben other', () => {
  expect(testOutcomeOf(new ApiException('SUMUP_API_ERROR', 'x', 502)).kind).toBe('other');
  expect(testOutcomeOf(new Error('boom')).kind).toBe('other');
});
