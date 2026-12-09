import { roundToStep, toCents, isOnStep } from '@/lib/money/rounding';
import type { CurrencyDefinition } from '@/lib/money/types';
import { newChargeRequestId } from './pay-result';
import type { PayResult } from '../components/pay-sheet';

/*
 * Zahlbetrag der Kasse. Den Betrag bucht die API (CHF: auf 0.05 gerundet);
 * die Kasse zeigt und kassiert genau diesen Betrag. Alles Rechnen steht hier
 * (rein, getestet), die React-Teile rufen es nur auf.
 */

const fromCents = (cents: number) => cents / 100;

export interface DueParts {
  /** Waren (ohne Pfand). */
  goods: number;
  pfand?: number;
  /** Rabatt (bereits gedeckelt). */
  discount?: number;
  /** Trinkgeld: liegt außerhalb der Rundungsbasis. */
  tip?: number;
}

/**
 * Zahlbetrag einer neuen Bestellung: Waren + Pfand − Rabatt auf den
 * Rundungsschritt der Währung (wie die API beim Anlegen), danach das
 * Trinkgeld. `rounding` = Rundungsbetrag (rund − roh).
 */
export function checkoutDue(parts: DueParts, currency: CurrencyDefinition): { due: number; rounding: number } {
  const baseCents = Math.max(0, toCents(parts.goods) + toCents(parts.pfand ?? 0) - toCents(parts.discount ?? 0));
  const roundedCents = toCents(roundToStep(fromCents(baseCents), currency.roundingStep));
  return {
    due: fromCents(roundedCents + toCents(parts.tip ?? 0)),
    rounding: fromCents(roundedCents - baseCents),
  };
}

/**
 * Rabatt bei neuen Positionen plus offenen Bestellungen: die API verteilt von
 * der letzten Bestellung rückwärts, die neue ist die letzte — sie bekommt
 * zuerst (bis zum Warenwert), der Rest geht auf die offenen Bestellungen.
 */
export function discountSplit(discount: number, goods: number, hasNewItems: boolean): { forNew: number; forOpen: number } {
  const forNew = hasNewItems ? Math.min(discount, goods) : 0;
  return { forNew, forOpen: fromCents(toCents(discount) - toCents(forNew)) };
}

export interface PayableInput {
  currency: CurrencyDefinition;
  goods: number;
  pfand: number;
  discount: number;
  hasNewItems: boolean;
  /** `due` der Abfrage für die offenen Bestellungen (ohne Trinkgeld); null: keine/noch keine. */
  quotedOpen: number | null;
  /** Offene Bestellungen vorhanden (Standard: es gibt eine Abfrage). */
  hasOpen?: boolean;
}

/**
 * Zahlbetrag (ohne Trinkgeld) für das Kassieren-Blatt.
 *  - nur neue Positionen: lokal (`checkoutDue`)
 *  - nur offene Bestellungen: genau die Abfrage der API
 *  - gemischt: Abfrage der offenen + `checkoutDue` der neuen Positionen. Das
 *    ist eine Schätzung (die API verteilt einen Rabatt über alle Bestellungen
 *    und rundet jede einzeln); weicht sie ab, gilt der Vertrag der API —
 *    Karte: gebucht und markiert, Bar: PAYABLE_TOTAL_MISMATCH mit `params.due`.
 * `null`, solange die Abfrage fehlt.
 */
export function payableDue(input: PayableInput): number | null {
  const hasOpen = input.hasOpen ?? input.quotedOpen !== null;
  const { forNew } = discountSplit(input.discount, input.goods, input.hasNewItems);
  const fresh = input.hasNewItems
    ? checkoutDue({ goods: input.goods, pfand: input.pfand, discount: forNew }, input.currency).due
    : 0;
  if (!hasOpen) return fresh;
  if (input.quotedOpen === null) return null;
  return fromCents(toCents(input.quotedOpen) + toCents(fresh));
}

/**
 * `expectedTotal`: was die Zahlart kassiert (die API vergleicht ihn mit
 * dem Geld nach den Marken, inkl. Trinkgeld).
 */
export function expectedTotalOf({ due, tip, tokenValue }: { due: number; tip: number; tokenValue: number }): number {
  return fromCents(Math.max(0, toCents(due) + toCents(tip) - toCents(tokenValue)));
}

/** Betrag, den Kassierer und Gast sehen: auf den Rundungsschritt der Währung gerundet (CHF 0.05, EUR unverändert). */
export function roundedPayable(amount: number, currency: CurrencyDefinition): number {
  return roundToStep(amount, currency.roundingStep);
}

/** Anzeige „zu zahlen“: Warenkorb gerundet, offene Bestellungen (liegen schon auf dem Schritt) dazu. */
export function displayPayable(cartPart: number, openAmount: number, currency: CurrencyDefinition): number {
  return fromCents(toCents(roundedPayable(cartPart, currency)) + toCents(openAmount));
}

/**
 * Beim Start einer Belastung festhalten, was belastet wird (Bestellungen und
 * Betrag). Das Ergebnis liegt bei Fehlern im sessionStorage; „Erneut
 * speichern“ bucht damit dieselben Bestellungen, auch wenn sie lokal nach dem
 * ersten (gebuchten, aber unbeantworteten) Versuch nicht mehr offen aussehen.
 * Schon Gestempeltes bleibt.
 */
export function stampCharge(result: PayResult, charge: { orderIds?: string[]; due: number }): PayResult {
  const orderIds = result.orderIds ?? charge.orderIds;
  return {
    ...result,
    ...(orderIds ? { orderIds } : {}),
    payableDue: result.payableDue ?? charge.due,
  };
}

/** Bestellungen, die kassiert werden: die gespeicherten der Belastung, sonst die lokal offenen. */
export function chargeTargetIds(result: PayResult, localOpenIds: string[]): string[] {
  return result.orderIds ?? localOpenIds;
}

/** Eigener Rabatt (Tastatur) muss auf dem Rundungsschritt liegen (sonst 400 AMOUNT_NOT_ON_STEP bei der Abfrage). */
export function isManualDiscountValid(amount: number, currency: CurrencyDefinition): boolean {
  return isOnStep(amount, currency.roundingStep);
}

/** Erhaltener Barbetrag muss auf dem Rundungsschritt liegen (sonst 400 AMOUNT_NOT_ON_STEP). */
export function isCashReceivedValid(amount: number, currency: CurrencyDefinition): boolean {
  return isOnStep(amount, currency.roundingStep);
}

/** Kennung der Belastung: neu, wenn weder das Ergebnis (Wiederholung) noch ein offener Versuch eine hat. */
export function withChargeRequestId(
  result: PayResult,
  pending: string | null,
  make: () => string = newChargeRequestId,
): PayResult {
  return { ...result, requestId: result.requestId ?? pending ?? make() };
}

/**
 * Zahlung bei „Bestellung anlegen und bezahlen“: nur `expectedTotal`, keine
 * `requestId` (die API lehnt unbekannte Felder ab; ihre Idempotenz ist die
 * `clientRequestId` der Bestellung).
 */
export function createAndPayFields<T extends { requestId?: string }>(fields: T): Omit<T, 'requestId'> {
  const rest: { requestId?: string } = { ...fields };
  delete rest.requestId;
  return rest as Omit<T, 'requestId'>;
}

export interface SettledAmounts {
  amount: number;
  tip: number;
  change: number;
  tokenValue: number | undefined;
}

/**
 * Gebuchte Beträge aus der Antwort einer Sammelzahlung (Wiederholung):
 * `totalPaid` ist das Geld inkl. Trinkgeld, die Marken kommen dazu.
 */
export function settledFromBatch(response: {
  totalPaid: number;
  change: number;
  payments: Array<{ amount?: number | string; tipAmount?: number | string; tokenAmount?: number | string }>;
}): SettledAmounts {
  const sum = (pick: (p: (typeof response.payments)[number]) => number | string | undefined) =>
    response.payments.reduce((acc, p) => acc + toCents(Number(pick(p) ?? 0)), 0);
  const tipCents = sum((p) => p.tipAmount);
  const tokenCents = sum((p) => p.tokenAmount);
  return {
    amount: fromCents(toCents(response.totalPaid) - tipCents + tokenCents),
    tip: fromCents(tipCents),
    change: response.change,
    tokenValue: tokenCents > 0 ? fromCents(tokenCents) : undefined,
  };
}

/** Gebuchte Beträge einer neu angelegten Bestellung (Wiederholung, `paymentReplayed`). */
export function settledFromOrder(order: { total: number | string; tipAmount?: number | string | null }): {
  amount: number;
  tip: number;
} {
  const tipCents = toCents(Number(order.tipAmount ?? 0));
  return { amount: fromCents(toCents(Number(order.total)) - tipCents), tip: fromCents(tipCents) };
}

/**
 * Rundung fürs Abschluss-Blatt (vorzeichenbehaftet): neue Bestellung = der
 * gebuchte Wert der Antwort (`booked`), sonst die lokale Schätzung
 * (`checkoutDue(...).rounding`); dazu die Rundung der mitbezahlten Bestellungen.
 */
export function doneRounding(input: {
  fresh: number;
  booked?: number | string | null;
  open: Array<number | string | null | undefined>;
}): number {
  const fresh = input.booked === undefined || input.booked === null ? input.fresh : Number(input.booked);
  return fromCents(input.open.reduce<number>((acc, v) => acc + toCents(Number(v ?? 0)), toCents(fresh)));
}

type RoundedOrder = { id: string; roundingAmount?: number | string | null };

/**
 * Rundung der mitbezahlten offenen Bestellungen: die Antwort der Zahlung
 * (die API rundet beim Verteilen eines Rabatts jede Bestellung neu) hat
 * Vorrang vor den Bestellungen vor der Zahlung. `excludeId` = die neue
 * Bestellung (deren Wert kommt gesondert). Ohne Antwort-Bestellungen
 * (Anlage mit Zahlung): Stand vor der Zahlung — dann bleibt es eine Schätzung.
 */
export function openRoundingOf(input: {
  response: RoundedOrder[];
  local: RoundedOrder[];
  localIds: string[];
  excludeId?: string;
}): Array<number | string | null | undefined> {
  if (input.response.length > 0) {
    return input.response.filter((o) => o.id !== input.excludeId).map((o) => o.roundingAmount);
  }
  return input.local.filter((o) => input.localIds.includes(o.id)).map((o) => o.roundingAmount);
}

export type PayErrorAction = 'refresh-total' | 'abandon-retry' | 'already-paid' | 'none';

/** Was die kassierende Stelle nach einem API-Fehler tut. */
export function payErrorAction(reason: string | null): PayErrorAction {
  switch (reason) {
    case 'PAYABLE_TOTAL_MISMATCH':
      return 'refresh-total';
    case 'PAYMENT_TRANSACTION_ALREADY_BOOKED':
      return 'abandon-retry';
    case 'ORDER_ALREADY_PAID':
      return 'already-paid';
    default:
      return 'none';
  }
}

/**
 * `params.due` der API ist das Geld der Zahlart (nach Marken, inkl.
 * Trinkgeld); das Blatt zeigt den Betrag davor.
 */
export function dueFromMismatch(paramsDue: number, { tokenValue, tip }: { tokenValue: number; tip: number }): number {
  return fromCents(toCents(paramsDue) + toCents(tokenValue) - toCents(tip));
}

/**
 * Eigenes Trinkgeld: leer/ungültig/negativ = 0 (gültig); sonst muss der
 * Betrag auf dem Rundungsschritt liegen (CHF 0.05), sonst `valid: false`
 * (die Kasse zeigt AMOUNT_NOT_ON_STEP und startet nicht).
 */
export function parseCustomTip(raw: string, currency: CurrencyDefinition): { tip: number; valid: boolean } {
  const parsed = parseFloat(raw.replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0) return { tip: 0, valid: true };
  if (!isOnStep(parsed, currency.roundingStep)) return { tip: 0, valid: false };
  return { tip: roundToStep(parsed, currency.roundingStep), valid: true };
}
