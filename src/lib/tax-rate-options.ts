import { countryTaxRates, pfandVatRateOptions, taxRatesFor } from '@/lib/legacy-tax-rates';
import type { TaxRateOption } from '@/lib/money/types';
import { toIntlLocale } from '@/utils/format';

/**
 * Satz als Zahl ohne „%“ für Beschriftungen: nach der Sprache der Oberfläche
 * (`locale` wie von next-intl: „19“, „5,5“ / „5.5“), Schweizer Organisationen
 * (`country` CH) schweizerisch („8.1“).
 */
export function formatRateNumber(rate: number, locale: string, country?: string | null): string {
  const swiss = (country ?? '').trim().toUpperCase() === 'CH';
  const tag = swiss ? toIntlLocale(locale, 'CH') : locale === 'en' ? 'en-US' : 'de-DE';
  return new Intl.NumberFormat(tag, { maximumFractionDigits: 2 }).format(rate);
}

/**
 * Sätze für die Auswahl im Produktformular. Der Sondersatz (CH 3,8 %,
 * Beherbergung) gilt für Leistungen, nicht für Verkaufsartikel einer
 * Kasse — er wird Produkten nicht angeboten.
 */
export function productRateOptions(rates: TaxRateOption[]): TaxRateOption[] {
  return rates.filter((option) => option.labelKey !== 'special');
}

/**
 * Vorgabe für neue Produkte: Schweiz = Normalsatz der API (v1: 8,1 %),
 * sonst wie bisher 0 (Vereine sind überwiegend nicht steuerpflichtig).
 */
export function defaultProductTaxRate(country: string | null | undefined, rates: TaxRateOption[]): number {
  if ((country ?? '').toUpperCase() !== 'CH') return 0;
  return rates.find((option) => option.labelKey === 'standard')?.rate ?? 0;
}

/**
 * Pfand trägt in der Schweiz keine Umsatzsteuer (Pfand ist kein Entgelt):
 * das Formular blendet den Satz aus und sendet kein `vatRate`.
 */
export function pfandSendsVatRate(country: string | null | undefined): boolean {
  return (country ?? '').toUpperCase() !== 'CH';
}

/**
 * Spalte „Steuersatz“ in der Pfandliste: entfällt nur in der Schweiz und nur
 * mit der Fähigkeit `tax-rates` — eine ältere API führt den Satz wie bisher.
 */
export function pfandListShowsVatRate(capable: boolean, country: string | null | undefined): boolean {
  return !capable || pfandSendsVatRate(country);
}

/** Eintrag der Pfandsatz-Auswahl; `labelKey: null` = nur die Zahl zeigen. */
export interface PfandRateOption {
  rate: number;
  labelKey: 'standard' | 'reduced' | 'zero' | null;
}

/**
 * Pfandsätze einer umsatzsteuerpflichtigen Organisation: die Sätze der API
 * (`GET …/tax-rates` — dieselben Sätze des Landes, die die API für Pfand
 * annimmt). 0 % heißt im Pfandformular immer „nicht steuerbar“; ein Satz
 * ohne eigenen Pfandtext (Sondersatz) steht nur als Zahl da. Ein
 * gespeicherter Satz, den die Liste nicht (mehr) führt, bleibt wählbar,
 * damit das Formular ihn nicht still ändert (die API nimmt ihn unverändert an).
 */
export function pfandRateOptions(rates: TaxRateOption[], storedRate: number | null): PfandRateOption[] {
  const options = rates.map((option): PfandRateOption => ({
    rate: option.rate,
    labelKey:
      option.labelKey === 'standard' || option.labelKey === 'reduced'
        ? option.labelKey
        : option.labelKey === 'special'
          ? null
          : 'zero',
  }));
  return storedRate !== null && !options.some((option) => option.rate === storedRate)
    ? [...options, { rate: storedRate, labelKey: null }]
    : options;
}

/** Voreingestellter Pfandsatz: Regelsatz aus der Liste der API, sonst 0 (wie die API). */
export function defaultPfandVatRate(rates: TaxRateOption[]): number {
  return rates.find((option) => option.labelKey === 'standard')?.rate ?? 0;
}

/** Was der Rückfall von einer Organisation braucht (Antwort von `GET /organizations/:id`). */
export interface LegacyTaxRateOrg {
  country?: string | null;
  settings?: { vatExempt?: boolean; address?: { country?: string | null } | null } | null;
}

/** Land wie in den Formularen bisher: `country`, sonst das Land der Anschrift. */
function legacyCountry(organization: LegacyTaxRateOrg | null | undefined): string | undefined {
  return organization?.country ?? organization?.settings?.address?.country ?? undefined;
}

/**
 * Sätze ohne die Fähigkeit `tax-rates` (ältere API): die feste Liste aus
 * `src/lib/legacy-tax-rates.ts`, so wie die Formulare sie vorher genutzt
 * haben. `scope: 'country'`: die Sätze des Landes ohne Blick auf den
 * Steuerstatus (leer ohne geprüfte Sätze), sonst die wählbaren Sätze.
 */
export function legacyTaxRateOptions(
  organization: LegacyTaxRateOrg | null | undefined,
  scope?: 'country',
): TaxRateOption[] {
  const country = legacyCountry(organization);
  if (scope === 'country') return countryTaxRates(country) ?? [];
  return taxRatesFor(country, organization?.settings?.vatExempt);
}

/** Satzfeld im Pfandformular. */
export interface PfandRateSetup {
  /** Feld sichtbar (Schweiz mit der Fähigkeit `tax-rates`: nein, Pfand trägt dort keine Steuer). */
  showField: boolean;
  /** Auswahl bedienbar (nicht steuerbefreit). */
  editable: boolean;
  /** `vatRate` im Request mitschicken und gegen `options` prüfen. */
  sendRate: boolean;
  options: PfandRateOption[];
  /** Vorgabe für neue Pfandarten; `undefined` = setzt die API. */
  defaultRate: number | undefined;
  /** Sätze der API fehlen noch (Laden, Fehler): Speichern sperren. */
  unavailable: boolean;
}

/** Fragt das Pfandformular die Sätze bei der API ab? (Nur mit `tax-rates`, außerhalb der Schweiz, steuerpflichtig.) */
export function pfandQueriesTaxRates(capable: boolean, country: string | null | undefined, vatExempt: boolean): boolean {
  return capable && pfandSendsVatRate(country) && !vatExempt;
}

/**
 * Satzfeld im Pfandformular. Mit der Fähigkeit `tax-rates`: die Sätze der
 * API, in der Schweiz kein Feld, steuerbefreit kein `vatRate` im Request.
 * Ohne (ältere API): wie bisher alle Sätze des Landes aus der festen Liste,
 * gesperrt bei Steuerbefreiung, und der Satz geht immer mit.
 */
export function pfandRateSetup(input: {
  capable: boolean;
  organization: LegacyTaxRateOrg | null | undefined;
  vatExempt: boolean;
  apiRates: TaxRateOption[] | undefined;
  storedRate: number | null;
}): PfandRateSetup {
  const { capable, organization, vatExempt, apiRates, storedRate } = input;
  if (!capable) {
    const rates = pfandVatRateOptions(legacyCountry(organization));
    return {
      showField: true,
      editable: !vatExempt,
      sendRate: true,
      options: pfandRateOptions(rates, storedRate),
      defaultRate: defaultPfandVatRate(rates),
      unavailable: false,
    };
  }
  const editable = pfandQueriesTaxRates(true, organization?.country, vatExempt);
  return {
    showField: pfandSendsVatRate(organization?.country),
    editable,
    sendRate: editable,
    options: pfandRateOptions(editable ? (apiRates ?? []) : [], storedRate),
    defaultRate: editable ? defaultPfandVatRate(apiRates ?? []) : undefined,
    unavailable: editable && !apiRates,
  };
}

/** Wird `GET …/tax-rates` abgefragt? Nur mit der Fähigkeit `tax-rates` und einer Organisation. */
export function taxRatesQueryEnabled(capable: boolean, organizationId: string | undefined): boolean {
  return capable && !!organizationId;
}
