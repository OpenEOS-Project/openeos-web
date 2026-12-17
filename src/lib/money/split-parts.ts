import { roundToStep, toCents } from './rounding';

/**
 * Teilzahlung nach Positionen (gleiche Regel wie `planSplitPayment` der API):
 * der genaue Teil ist immer die Summe der gewählten Positionen. Nur Bargeld
 * (`cash`, `test_cash`) wird auf den Schritt der Währung gerundet (CHF 0.05,
 * Schweizer Praxis); die API bucht die Differenz als Rundung der Bestellung.
 * Karte und alles andere: genau. EUR (Schritt 0.01): immer genau.
 */
export function splitPartFor(itemSum: number, method: string, step: number): number {
  return isCashPaymentMethod(method) ? roundToStep(itemSum, step) : toCents(itemSum) / 100;
}

/** Teile mehrerer Teilzahlungen (Vektoren `splitParts` in `rounding-vectors.json`). */
export function splitPaymentAmounts(itemSums: number[], methods: string[], step: number): number[] {
  return itemSums.map((sum, i) => splitPartFor(sum, methods[i] ?? 'card', step));
}

/** Bargeld: `cash` und `test_cash` (Ergebnis des Kassieren-Blatts bzw. Zahlart der API). */
export function isCashPaymentMethod(method: string | null | undefined): boolean {
  return method === 'cash' || method === 'test_cash';
}

export interface SplitOrderLike {
  items?: Array<{
    id: string;
    quantity: number;
    paidQuantity?: number | null;
    unitPrice: number | string;
    optionsPrice?: number | string | null;
    status?: string;
  }> | null;
}

/**
 * Genauer Teil einer Bestellung für die gewählten Mengen (`selection`:
 * Positions-ID → Menge): Stückpreis inkl. Optionen × Menge, in Cent addiert.
 */
export function orderSplitItemSum(order: SplitOrderLike, selection: Record<string, number>): number {
  let current = 0;
  for (const item of order.items ?? []) {
    if (item.status === 'cancelled') continue;
    const unit = toCents(Number(item.unitPrice) + Number(item.optionsPrice || 0));
    current += unit * (selection[item.id] || 0);
  }
  return current / 100;
}
