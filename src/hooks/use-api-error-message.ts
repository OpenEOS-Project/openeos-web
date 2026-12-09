import { useCallback } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import { useFormatPrice } from '@/hooks/use-format-price';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import { ApiException, type ApiErrorParams } from '@/types/api';

/**
 * Turns an error from the API into a sentence for the user.
 *
 * The API answers with `{ code, reason?, message, params? }`: `code` is the
 * general class (NOT_FOUND, VALIDATION_ERROR, …), `reason` the specific case
 * (SHIFT_NOT_FOUND, …), `message` a German text and `params` the values in
 * it. Translations live in `apiErrors.<CODE>`.
 *
 * Order:
 * 1. `apiErrors.<reason>`, then `apiErrors.<code>` if it is a specific code
 * 2. German UI: the German `message` from the API (validation: the field
 *    messages)
 * 3. the general text for the code (e.g. "Some entries are invalid")
 * 4. `fallback` from the caller, else a generic text
 */

/** Codes too general to replace a more precise message or fallback. */
const GENERAL_CODES = new Set([
  'INTERNAL_ERROR',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'CONFLICT',
  'UNKNOWN_ERROR',
]);

/** Not worth showing instead of the caller's fallback. */
const UNINFORMATIVE_CODES = new Set(['INTERNAL_ERROR', 'UNKNOWN_ERROR']);

type Translator = ReturnType<typeof useTranslations>;

/**
 * Betrags-Parameter der API (Zahl oder Zahl als Text) je Meldung; die Meldung
 * bekommt sie fertig formatiert. `max` steht auch für Anzahlen, darum je Schlüssel.
 */
const MONEY_PARAMS: Record<string, readonly string[]> = {
  REFUND_EXCEEDS_PAYMENT: ['max'],
  REFUND_EXCEEDS_REFUNDABLE: ['max'],
  TOKEN_OVERPAYMENT: ['excess'],
  TOKEN_AMOUNT_INSUFFICIENT: ['missing'],
  AMOUNT_NOT_ON_STEP: ['step'],
  PAYABLE_TOTAL_MISMATCH: ['due', 'expected'],
};

/** Formatiert einen Betrag in der Währung des Kontexts (Verwaltung: Organisation, Gerät: Gerätewährung). */
export type MoneyFormatter = (amount: number) => string;

/**
 * Listen werden mit Komma zusammengefügt, `null` wird leer; so lassen sich
 * die Werte in eine Meldung einsetzen (CURRENCY_NOT_ALLOWED: `allowed`).
 */
export function flattenApiErrorParams(params: ApiErrorParams): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [name, value] of Object.entries(params)) {
    out[name] = Array.isArray(value) ? value.join(', ') : (value ?? '');
  }
  return out;
}

function translate(
  t: Translator,
  key: string,
  params?: ApiErrorParams,
  formatMoney?: MoneyFormatter,
): string | null {
  if (!t.has(key)) return null;
  const raw = t.raw(key);
  if (typeof raw !== 'string') return null;
  // Older API versions send no params; a sentence with an empty
  // placeholder would be worse than the next fallback.
  const placeholders = Array.from(raw.matchAll(/\{(\w+)/g), (match) => match[1]);
  if (placeholders.some((name) => params?.[name] === undefined)) return null;
  const values: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(params ? flattenApiErrorParams(params) : {})) {
    const amount = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (formatMoney && MONEY_PARAMS[key]?.includes(name) && typeof amount === 'number' && Number.isFinite(amount)) {
      values[name] = formatMoney(amount);
    } else {
      values[name] = typeof value === 'boolean' ? String(value) : value;
    }
  }
  return t(key, values);
}

function isNetworkError(error: unknown): boolean {
  return error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
}

export function apiErrorMessage(
  error: unknown,
  t: Translator,
  locale: string,
  fallback?: string,
  formatMoney?: MoneyFormatter,
): string {
  if (error instanceof ApiException) {
    for (const key of [error.reason, error.code]) {
      if (key && !GENERAL_CODES.has(key)) {
        const text = translate(t, key, error.params, formatMoney);
        if (text) return text;
      }
    }

    if (locale === 'de') {
      if (error.code === 'VALIDATION_ERROR' && error.details?.length) {
        return error.details.map((detail) => detail.message).join(' · ');
      }
      if (error.message && error.code !== 'UNKNOWN_ERROR') return error.message;
    }

    if (!UNINFORMATIVE_CODES.has(error.code)) {
      const general = translate(t, error.code, error.params, formatMoney);
      if (general) return general;
    }
    return fallback ?? t('UNKNOWN_ERROR');
  }

  if (isNetworkError(error)) return t('NETWORK_ERROR');
  return fallback ?? t('UNKNOWN_ERROR');
}

/**
 * `(error, fallback?) => string` for the current locale.
 *
 * Beträge in der Meldung (`max`, `excess`, `missing`, `step`) formatiert
 * `formatMoney`; ohne Angabe in der Währung der Organisation. Geräte-
 * Bildschirme reichen `useFormatPrice()` durch.
 */
export function useApiErrorMessage(formatMoney?: MoneyFormatter) {
  const t = useTranslations('apiErrors');
  const locale = useLocale();
  const { formatCurrency } = useLocaleFormat();
  const money = formatMoney ?? formatCurrency;
  return useCallback(
    (error: unknown, fallback?: string) => apiErrorMessage(error, t, locale, fallback, money),
    [t, locale, money],
  );
}

/**
 * Wie `useApiErrorMessage`, mit Beträgen in der Währung des Geräts. Alle
 * Geräte-Bildschirme (Kasse, Station) nehmen diese Variante, denn dort gibt es
 * keine Organisation im Login-Zustand und der Standard wäre EUR.
 */
export function useDeviceApiErrorMessage() {
  return useApiErrorMessage(useFormatPrice());
}
