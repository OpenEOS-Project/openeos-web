import { isCashPaymentMethod } from '@/lib/money/split-parts';
import { roundToStep, toCents, isOnStep } from '@/lib/money/rounding';
import type { CurrencyDefinition } from '@/lib/money/types';
import { cartItemsTotal, cartPfandOffset, cartPfandTotal, type CartContents } from '@/stores/cart-store';
import type { BatchQuoteData } from '@/types/table';
import type { PaymentMethod } from '@/types/payment';
import { newChargeRequestId } from './pay-result';
import type { PayResult } from '../components/pay-sheet';

/*
 * Zahlbetrag der Kasse. Bestellungen sind centgenau; nur Bargeld wird auf
 * den Rundungsschritt der Währung gerundet (CHF 0.05, Schweizer Praxis:
 * Bar gerundet, Karte und online genau). Die API rundet beim Kassieren mit
 * Bargeld je Bestellung den Geldanteil (nach Marken) und bucht die
 * Differenz als Rundung der Bestellung. Alles Rechnen steht hier (rein,
 * getestet), die React-Teile rufen es nur auf.
 */

const fromCents = (cents: number) => cents / 100;

/** Was die Rechnungen hier von der Währung brauchen: nur den Rundungsschritt. */
export type StepCurrency = Pick<CurrencyDefinition, 'roundingStep'>;

export { isCashPaymentMethod };

export interface DueParts {
  /** Waren (ohne Pfand). */
  goods: number;
  pfand?: number;
  /** Rabatt (bereits gedeckelt). */
  discount?: number;
  /** Trinkgeld. */
  tip?: number;
}

/** Zahlbetrag einer neuen Bestellung, centgenau: Waren + Pfand − Rabatt (nie negativ), dazu das Trinkgeld. */
export function checkoutDue(parts: DueParts): number {
  const baseCents = Math.max(0, toCents(parts.goods) + toCents(parts.pfand ?? 0) - toCents(parts.discount ?? 0));
  return fromCents(baseCents + toCents(parts.tip ?? 0));
}

/**
 * Barbetrag für einen offenen Betrag (Vektoren `cashDue`): auf den Schritt
 * gerundet, halb weg von null (CHF 7.33 → 7.35, 7.32 → 7.30). EUR: genau.
 */
export function cashAmount(remaining: number, currency: StepCurrency): number {
  return roundToStep(remaining, currency.roundingStep);
}

/**
 * Geldanteil je Bestellung nach den Wertmarken: die API verteilt freie
 * Marken in der Reihenfolge der Bestellungen (die erste zuerst). Für
 * eingeschränkte Marken ist das eine Schätzung — der Server rechnet genau.
 */
export function moneyPartsAfterTokens(parts: number[], tokenCents: number): number[] {
  let left = Math.max(0, Math.round(tokenCents));
  return parts.map((part) => {
    const cents = Math.max(0, toCents(part));
    const take = Math.min(cents, left);
    left -= take;
    return fromCents(cents - take);
  });
}

/**
 * Was die Zahlart kassiert (ohne Trinkgeld): Bargeld je Bestellung auf den
 * Schritt gerundet und addiert (wie die API), alles andere genau.
 */
export function methodDue(
  parts: number[],
  tokenCents: number,
  method: string | null | undefined,
  currency: StepCurrency,
): number {
  const money = moneyPartsAfterTokens(parts, tokenCents);
  const cash = isCashPaymentMethod(method);
  return fromCents(money.reduce((sum, part) => sum + toCents(cash ? cashAmount(part, currency) : part), 0));
}

/** Rundung, die eine Barzahlung bucht (Barbetrag − genauer Betrag); 0 bei Karte und EUR. */
export function cashRounding(
  parts: number[],
  tokenCents: number,
  method: string | null | undefined,
  currency: StepCurrency,
): number {
  if (!isCashPaymentMethod(method)) return 0;
  const exact = moneyPartsAfterTokens(parts, tokenCents).reduce((sum, part) => sum + toCents(part), 0);
  return fromCents(toCents(methodDue(parts, tokenCents, method, currency)) - exact);
}

/**
 * Höchster Rabatt beim Kassieren: neue Positionen plus der rabattierbare
 * Teil der offenen Bestellungen (wie bisher). Mit Rundungsschritt (CHF) auf
 * den Schritt abgerundet: der Rabatt wird gewählt, bevor die Zahlart
 * feststeht, und bei Bargeld prüft die API ihn auf den Schritt.
 */
export function discountLimit(goods: number, sentDiscountable: number, currency: StepCurrency): number {
  const limit = Math.max(0, toCents(goods) + toCents(sentDiscountable));
  const stepCents = toCents(currency.roundingStep);
  if (stepCents <= 1) return fromCents(limit);
  return fromCents(Math.floor(limit / stepCents) * stepCents);
}

/** Pfand des Warenkorbs nach Verrechnung zurückgegebener Marken (nie negativ); 0 ohne Pfand. */
export function cartNetPfand(cart: CartContents, chargePfand: boolean): number {
  if (!chargePfand) return 0;
  return Math.max(cartPfandTotal(cart.items) - cartPfandOffset(cart.items, cart.pfandReturns).convertedSum, 0);
}

/** Rabatt des Warenkorbs, gedeckelt wie beim Kassieren (`discountLimit`). */
export function cartDiscount(cart: CartContents, currency: StepCurrency): number {
  const requested = cart.appliedVouchers.reduce((sum, v) => sum + v.amount, 0);
  return Math.min(requested, discountLimit(cartItemsTotal(cart.items), 0, currency));
}

/**
 * Was der Warenkorb kostet (Warenkorb, Kundenanzeige, offene Tische):
 * centgenau, wie die Bestellung angelegt wird. Gerundet wird erst beim
 * Kassieren mit Bargeld.
 */
export function cartDue(cart: CartContents, chargePfand: boolean, currency: StepCurrency): number {
  return checkoutDue({
    goods: cartItemsTotal(cart.items),
    pfand: cartNetPfand(cart, chargePfand),
    discount: cartDiscount(cart, currency),
  });
}

/** Zahlbetrag mit offenen Bestellungen (ohne Trinkgeld), centgenau: offen + Warenkorb − Rabatt. */
export function tabDue(input: { sentOpen: number; goods: number; pfand: number; discount: number }): number {
  return Math.max(
    0,
    fromCents(toCents(input.sentOpen) + toCents(input.goods) + toCents(input.pfand) - toCents(input.discount)),
  );
}

/**
 * Rabatt bei neuen Positionen plus offenen Bestellungen: die API verteilt von
 * der letzten Bestellung rückwärts, die neue ist die letzte — sie bekommt
 * zuerst (bis zum Warenwert), der Rest geht auf die offenen Bestellungen.
 * Mit Rundungsschritt (CHF) ist der Anteil der neuen Positionen auf den
 * Schritt abgerundet: so liegt auch der Rest für die offenen Bestellungen auf
 * dem Schritt (der Rabatt ist es schon, `discountLimit`), und eine Abfrage
 * mit Bargeld lehnt ihn nicht mit AMOUNT_NOT_ON_STEP ab. Ohne Angabe der
 * Währung und für EUR wie bisher.
 */
export function discountSplit(
  discount: number,
  goods: number,
  hasNewItems: boolean,
  currency?: StepCurrency,
): { forNew: number; forOpen: number } {
  const stepCents = currency && currency.roundingStep > 0.01 ? toCents(currency.roundingStep) : 1;
  const newCap = fromCents(Math.floor(Math.max(0, toCents(goods)) / stepCents) * stepCents);
  const forNew = hasNewItems ? Math.min(discount, stepCents > 1 ? newCap : goods) : 0;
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
  /** Zahlart, für die abgefragt wurde: Bargeld rundet auch die neue Bestellung. */
  paymentMethod?: string | null;
}

/**
 * Zahlbetrag (ohne Trinkgeld) für das Kassieren-Blatt.
 *  - nur neue Positionen: lokal (`checkoutDue`, bei Bargeld gerundet)
 *  - nur offene Bestellungen: genau die Abfrage der API (für die Zahlart)
 *  - gemischt: Abfrage der offenen + die neue Bestellung lokal. Das ist eine
 *    Schätzung (die API verteilt einen Rabatt über alle Bestellungen);
 *    weicht sie ab, gilt der Vertrag der API — Karte: gebucht bis zum
 *    Zahlbetrag und zur Prüfung markiert, Bar: PAYABLE_TOTAL_MISMATCH mit
 *    `params.due`.
 * `null`, solange die Abfrage fehlt.
 */
export function payableDue(input: PayableInput): number | null {
  const hasOpen = input.hasOpen ?? input.quotedOpen !== null;
  const { forNew } = discountSplit(input.discount, input.goods, input.hasNewItems, input.currency);
  const exactFresh = input.hasNewItems ? checkoutDue({ goods: input.goods, pfand: input.pfand, discount: forNew }) : 0;
  const fresh = isCashPaymentMethod(input.paymentMethod) ? cashAmount(exactFresh, input.currency) : exactFresh;
  if (!hasOpen) return fresh;
  if (input.quotedOpen === null) return null;
  return fromCents(toCents(input.quotedOpen) + toCents(fresh));
}

/**
 * Body der Abfrage `POST /device-api/orders/quote` für die offenen
 * Bestellungen (der Rabatt-Rest nach den neuen Positionen, `discountSplit`)
 * mit der gewählten Zahlart (Bargeld: `due` gerundet, sonst genau).
 * `null`: keine Abfrage — keine offenen Bestellungen oder `serverQuote` aus
 * (EUR-Organisation oder eine API ohne `payment-quote`).
 */
export function quoteRequest(
  totals: { openOrderIds: string[]; discount: number; goods: number; hasNewItems: boolean },
  serverQuote: boolean,
  currency: StepCurrency,
  paymentMethod?: PaymentMethod | null,
): BatchQuoteData | null {
  if (!serverQuote || totals.openOrderIds.length === 0) return null;
  const { forOpen } = discountSplit(totals.discount, totals.goods, totals.hasNewItems, currency);
  return {
    orderIds: totals.openOrderIds,
    ...(forOpen > 0 ? { discountAmount: forOpen } : {}),
    ...(paymentMethod ? { paymentMethod } : {}),
  };
}

/**
 * Was das Kassieren-Blatt zeigt und ob es kassieren darf. Ohne Abfrage der
 * API (`serverQuote` aus, z. B. jede EUR-Organisation): der lokal gerechnete
 * Betrag (`totals.due`), nie gesperrt — wie bisher. Mit Abfrage: ein Betrag
 * der API (`override` nach PAYABLE_TOTAL_MISMATCH) geht vor, sonst
 * `payableDue`; solange die Abfrage läuft oder scheiterte, der genaue lokale
 * Betrag als Schätzung, gesperrt.
 */
export function payableState(input: {
  serverQuote: boolean;
  totals: { due: number; goods: number; pfand: number; discount: number; hasNewItems: boolean; openOrderIds: string[] };
  currency: CurrencyDefinition;
  quote: { due: number | null; pending: boolean; error: boolean; fetching: boolean };
  override: number | null;
  paymentMethod?: string | null;
}): { due: number; blocked: boolean; error: boolean } {
  const { serverQuote, totals, currency, quote, override } = input;
  if (!serverQuote) return { due: totals.due, blocked: false, error: false };
  const hasOpen = totals.openOrderIds.length > 0;
  const computed = payableDue({
    currency,
    goods: totals.goods,
    pfand: totals.pfand,
    discount: totals.discount,
    hasNewItems: totals.hasNewItems,
    quotedOpen: hasOpen ? quote.due : null,
    hasOpen,
    paymentMethod: input.paymentMethod,
  });
  return {
    due: override ?? computed ?? totals.due,
    blocked: hasOpen && override === null && (quote.pending || quote.error || quote.fetching),
    error: hasOpen && override === null && quote.error,
  };
}

/**
 * Ergebnis des Kassieren-Blatts für die Belastung. Mit `serverQuote`:
 * `expectedTotal` (der angezeigte Betrag), Bestellungen und Zahlbetrag der
 * Belastung (`stampCharge`) und die `requestId` — bei „Erneut speichern“
 * die des ersten Versuchs. Ohne: unverändert wie bisher (keine neuen
 * Felder, keine Kennung).
 */
export function prepareCharge(
  result: PayResult,
  charge: { serverQuote: boolean; due: number; orderIds?: string[]; pendingRequestId: string | null },
  make: () => string = newChargeRequestId,
): PayResult {
  if (!charge.serverQuote) return result;
  const withTotal = stampCharge(
    {
      ...result,
      expectedTotal:
        result.expectedTotal ?? expectedTotalOf({ due: charge.due, tip: result.tip, tokenValue: result.tokenValue ?? 0 }),
    },
    { orderIds: charge.orderIds, due: charge.due },
  );
  return withChargeRequestId(withTotal, charge.pendingRequestId, make);
}

/**
 * `expectedTotal`: was die Zahlart kassiert (die API vergleicht ihn mit
 * dem Geld nach den Marken, inkl. Trinkgeld).
 */
export function expectedTotalOf({ due, tip, tokenValue }: { due: number; tip: number; tokenValue: number }): number {
  return fromCents(Math.max(0, toCents(due) + toCents(tip) - toCents(tokenValue)));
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
 * Beträge für den Hinweis nach PAYABLE_TOTAL_MISMATCH in derselben Sicht wie
 * das Kassieren-Blatt (`dueFromMismatch`: mit Marken, ohne Trinkgeld) —
 * nicht die rohen `params` der API (Geld nach Marken, mit Trinkgeld), sonst
 * nennen Hinweis und Blatt verschiedene Beträge. `expected`: was das Blatt
 * kassieren wollte (`payableDue`), sonst aus `params.expected`.
 */
export function mismatchNotice(
  params: Record<string, unknown> | undefined,
  result: { tokenValue?: number; tip: number; payableDue?: number },
): { due: number; expected: number | null } | null {
  const apiDue = Number(params?.due);
  if (!Number.isFinite(apiDue)) return null;
  const adjust = { tokenValue: result.tokenValue ?? 0, tip: result.tip };
  const apiExpected = Number(params?.expected);
  const expected =
    result.payableDue ?? (params?.expected != null && Number.isFinite(apiExpected) ? dueFromMismatch(apiExpected, adjust) : null);
  return { due: dueFromMismatch(apiDue, adjust), expected };
}

/**
 * Genaue Beträge je Bestellung in der Reihenfolge der Zahlung (offene
 * Bestellungen, die neue zuletzt) nach Verteilung des Rabatts von hinten,
 * je Bestellung gedeckelt auf ihren rabattierbaren Teil — wie die API.
 * Daraus rechnet das Kassieren-Blatt den Barbetrag (`methodDue`).
 */
export function checkoutParts(input: {
  open: Array<{ remaining: number; discountable: number }>;
  fresh: number | null;
  freshDiscountable: number;
  discount: number;
}): number[] {
  const parts = [
    ...input.open.map((o) => ({ cents: toCents(o.remaining), cap: toCents(o.discountable) })),
    ...(input.fresh !== null ? [{ cents: toCents(input.fresh), cap: toCents(input.freshDiscountable) }] : []),
  ];
  let left = toCents(input.discount);
  for (let i = parts.length - 1; i >= 0 && left > 0; i -= 1) {
    const take = Math.max(0, Math.min(left, parts[i].cap, parts[i].cents));
    parts[i].cents -= take;
    left -= take;
  }
  return parts.map((p) => fromCents(Math.max(0, p.cents)));
}

/**
 * Regeln des Teilzahlungs-Blatts. Nur mit Rundungsschritt (CHF): kein
 * Trinkgeld auf der Karte (die API bucht bei Teilzahlungen keins), eine
 * Bestellung mit Teil 0 sperrt das Kassieren (die API lehnt sie ab), und
 * „Auswahl löschen“ geht, sobald etwas gewählt ist. Ohne Rundung (EUR) wie
 * bisher: Trinkgeld angeboten, keine Sperre, löschen ab einem Betrag über 0.
 */
export function splitSheetRules(
  input: { parts: number[]; selectedTotal: number; hasSelection: boolean },
  currency: StepCurrency,
): { allowTip: boolean; hasZeroPart: boolean; canClear: boolean } {
  if (currency.roundingStep <= 0.01) {
    return { allowTip: true, hasZeroPart: false, canClear: input.selectedTotal > 0 };
  }
  return {
    allowTip: false,
    hasZeroPart: input.parts.some((part) => part < 0.01),
    canClear: input.hasSelection,
  };
}

/**
 * Eigener Rabatt (Tastatur) auf dem Rundungsschritt: der Rabatt steht vor
 * der Zahlart fest, und bei Bargeld lehnt die API einen Rabatt daneben ab
 * (400 AMOUNT_NOT_ON_STEP).
 */
export function isManualDiscountValid(amount: number, currency: StepCurrency): boolean {
  return isOnStep(amount, currency.roundingStep);
}

/** Erhaltener Barbetrag muss auf dem Rundungsschritt liegen (nur Bargeld; sonst 400 AMOUNT_NOT_ON_STEP). */
export function isCashReceivedValid(amount: number, currency: StepCurrency): boolean {
  return isOnStep(amount, currency.roundingStep);
}

/**
 * Eigenes Trinkgeld (nur Karte): leer/ungültig/negativ = 0, sonst auf Cent.
 * Karten werden genau belastet, auch in CHF — kein Rundungsschritt.
 */
export function parseCustomTip(raw: string): number {
  const parsed = parseFloat(raw.replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.round(parsed * 100) / 100;
}
