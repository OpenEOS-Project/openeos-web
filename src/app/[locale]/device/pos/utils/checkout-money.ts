import { isCashPaymentMethod } from '@/lib/money/split-parts';
import { roundToStep, toCents, isOnStep } from '@/lib/money/rounding';
import type { CurrencyDefinition } from '@/lib/money/types';
import { cartItemsTotal, cartPfandOffset, cartPfandTotal, type CartContents } from '@/stores/cart-store';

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
 */
export function discountSplit(discount: number, goods: number, hasNewItems: boolean): { forNew: number; forOpen: number } {
  const forNew = hasNewItems ? Math.min(discount, goods) : 0;
  return { forNew, forOpen: fromCents(toCents(discount) - toCents(forNew)) };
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
