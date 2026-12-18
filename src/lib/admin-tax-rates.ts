/**
 * Reine Helfer der Super-Admin-Seite "Steuersätze" (/admin/tax-rates).
 *
 * Spiegelt die Regeln der API (tax-rates-admin.service): `validFrom` gilt
 * einschliesslich, `validTo` ausschliesslich; Kalendertage `YYYY-MM-DD` in
 * Europe/Berlin; Sätze werden nie bearbeitet oder gelöscht.
 */
import { normalizeCountry } from '@/lib/countries';
import { ApiException } from '@/types/api';

/**
 * Kennt die API die Steuersatz-Verwaltung nicht (ältere API ohne die
 * Fähigkeit `tax-rates`: 404 auf `/admin/tax-rates`)? Dann zeigt die Seite
 * einen Hinweis statt eines Fehlers und fragt nicht erneut.
 */
export function adminTaxRatesUnsupported(error: unknown): boolean {
  return error instanceof ApiException && error.status === 404;
}

/** Reihenfolge wie die API (LABEL_ORDER) und die Auswahl. */
export const ADMIN_TAX_LABEL_ORDER = ['standard', 'reduced', 'special', 'zero', 'zeroNotTaxable', 'exempt'] as const;
export type AdminTaxLabelKey = (typeof ADMIN_TAX_LABEL_ORDER)[number];

export interface AdminTaxRate {
  id: string;
  country: string;
  rate: number;
  labelKey: AdminTaxLabelKey;
  /** YYYY-MM-DD, einschliesslich. */
  validFrom: string;
  /** YYYY-MM-DD, ausschliesslich; null = unbefristet. */
  validTo: string | null;
  createdAt?: string;
}

export interface CreateTaxRateBody {
  country: string;
  rate: number;
  labelKey: AdminTaxLabelKey;
  validFrom: string;
  /** Nur wenn es für Land und Label schon Sätze gibt: genau eines von beiden. */
  replacesId?: string;
  replacesNone?: true;
}

/** Auswahlwert für "Zusätzlicher Satz (ersetzt nichts)". */
export const REPLACES_NONE = 'none';

export interface CloseTaxRateBody {
  validTo: string;
}

export interface AdminTaxRateGroup {
  country: string;
  rates: AdminTaxRate[];
}

export type TaxRateStatus = 'upcoming' | 'open' | 'closed';

export type CreateTaxRateError = 'country' | 'rate' | 'labelKey' | 'validFrom' | 'validFromPast' | 'replaces';
export type CloseTaxRateError = 'validTo' | 'validToBeforeFrom' | 'validToPast' | 'alreadyClosed';

type Result<B, E> = { ok: true; body: B } | { ok: false; error: E };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ADMIN_TIMEZONE = 'Europe/Berlin';

/** Heutiger Kalendertag, wie ihn die API für die Admin-Prüfungen nimmt. */
export function adminToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ADMIN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function isRealDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function labelIndex(key: string): number {
  const index = (ADMIN_TAX_LABEL_ORDER as readonly string[]).indexOf(key);
  return index < 0 ? ADMIN_TAX_LABEL_ORDER.length : index;
}

/** Nach Land gruppiert (A–Z), je Land Art in API-Reihenfolge, neueste Gültigkeit zuerst. */
export function groupTaxRatesByCountry(rows: readonly AdminTaxRate[]): AdminTaxRateGroup[] {
  const byCountry = new Map<string, AdminTaxRate[]>();
  for (const row of rows) {
    const list = byCountry.get(row.country) ?? [];
    list.push(row);
    byCountry.set(row.country, list);
  }
  return [...byCountry.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map((country) => ({
      country,
      rates: [...(byCountry.get(country) ?? [])].sort(
        (a, b) => labelIndex(a.labelKey) - labelIndex(b.labelKey) || b.validFrom.localeCompare(a.validFrom),
      ),
    }));
}

/** Zukünftig, heute gültig (auch mit künftigem Ende) oder beendet. */
export function taxRateStatus(row: Pick<AdminTaxRate, 'validFrom' | 'validTo'>, today: string): TaxRateStatus {
  if (row.validTo != null && row.validTo <= today) return 'closed';
  if (row.validFrom > today) return 'upcoming';
  return 'open';
}

/** Nur ein Satz ohne Ende kann geschlossen werden. */
export function canCloseTaxRate(row: Pick<AdminTaxRate, 'validTo'>): boolean {
  return row.validTo == null;
}

/** Sätze von Land und Label, offene zuerst, dann neueste Gültigkeit zuerst. */
export function taxRateSeries(rows: readonly AdminTaxRate[], country: string, labelKey: string): AdminTaxRate[] {
  const normalized = normalizeCountry(country);
  if (!normalized) return [];
  return rows
    .filter((r) => r.country === normalized && r.labelKey === labelKey)
    .sort((a, b) => Number(b.validTo == null) - Number(a.validTo == null) || b.validFrom.localeCompare(a.validFrom));
}

/**
 * Prüft wie CreateTaxRateDto/Service und baut den Request-Body.
 * `existing` sind die Sätze von Land und Label; gibt es welche, ist `replaces`
 * Pflicht: die id des abgelösten Satzes oder REPLACES_NONE.
 * `rateText` darf Komma oder Punkt haben, höchstens 2 Nachkommastellen, 0..100.
 */
export function buildCreateTaxRateBody(
  input: {
    country: string;
    rateText: string;
    labelKey: string;
    validFrom: string;
    existing?: readonly Pick<AdminTaxRate, 'id'>[];
    replaces?: string;
  },
  today: string,
): Result<CreateTaxRateBody, CreateTaxRateError> {
  const country = normalizeCountry(input.country);
  if (!country) return { ok: false, error: 'country' };

  const text = input.rateText.trim();
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(text)) return { ok: false, error: 'rate' };
  const rate = Number(text.replace(',', '.'));
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) return { ok: false, error: 'rate' };

  if (!(ADMIN_TAX_LABEL_ORDER as readonly string[]).includes(input.labelKey)) {
    return { ok: false, error: 'labelKey' };
  }
  if (!isRealDay(input.validFrom)) return { ok: false, error: 'validFrom' };
  if (input.validFrom < today) return { ok: false, error: 'validFromPast' };

  const body: CreateTaxRateBody = {
    country,
    rate,
    labelKey: input.labelKey as AdminTaxLabelKey,
    validFrom: input.validFrom,
  };
  if (input.existing && input.existing.length > 0) {
    if (input.replaces === REPLACES_NONE) {
      body.replacesNone = true;
    } else if (input.replaces && input.existing.some((r) => r.id === input.replaces)) {
      body.replacesId = input.replaces;
    } else {
      return { ok: false, error: 'replaces' };
    }
  }
  return { ok: true, body };
}

/** Prüft wie CloseTaxRateDto/Service und baut den Request-Body. */
export function buildCloseTaxRateBody(
  row: Pick<AdminTaxRate, 'validFrom' | 'validTo'>,
  validTo: string,
  today: string,
): Result<CloseTaxRateBody, CloseTaxRateError> {
  if (row.validTo != null) return { ok: false, error: 'alreadyClosed' };
  if (!isRealDay(validTo)) return { ok: false, error: 'validTo' };
  if (validTo <= row.validFrom) return { ok: false, error: 'validToBeforeFrom' };
  if (validTo < today) return { ok: false, error: 'validToPast' };
  return { ok: true, body: { validTo } };
}
