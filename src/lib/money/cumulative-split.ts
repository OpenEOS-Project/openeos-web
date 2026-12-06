import { toCents } from './rounding';

function floorToStep(value: number, stepCents: number): number {
  return Math.floor(value / stepCents) * stepCents;
}

/**
 * Kumulative Teilzahlung (gleiche Regel wie `steppedPart` der API): Die Positionen
 * werden nacheinander bezahlt. Jeder nicht abschliessende Teil ist
 * floor(P_nachher) - floor(P_vorher) auf den Schritt, der letzte Teil begleicht
 * Summe + Rundungsbetrag minus die Summe der frueheren Teile.
 */
export function cumulativeSplitParts(
  itemSums: number[],
  roundingAmount: number,
  step: number,
): number[] {
  const stepCents = Math.max(1, toCents(step));
  const rounding = toCents(roundingAmount);
  const sums = itemSums.map(toCents);
  const total = sums.reduce((a, b) => a + b, 0);
  const parts: number[] = [];
  let before = 0;
  let paidParts = 0;
  sums.forEach((sum, index) => {
    const after = before + sum;
    const part =
      index === sums.length - 1
        ? total + rounding - paidParts
        : floorToStep(after, stepCents) - floorToStep(before, stepCents);
    parts.push(part / 100);
    paidParts += part;
    before = after;
  });
  return parts;
}

/**
 * Ein einzelner Teil (wie `steppedPart` der API): nicht abschliessend
 * floor(P_nachher) - floor(P_vorher), abschliessend Warenwert aller Positionen
 * + Rundungsbetrag - floor(P_vorher). Alle Betraege in Franken/Euro.
 */
export function splitPartAmount(args: {
  paidBefore: number;
  current: number;
  allItems: number;
  roundingAmount: number;
  step: number;
  settles: boolean;
}): number {
  const stepCents = Math.max(1, toCents(args.step));
  const before = toCents(args.paidBefore);
  const after = before + toCents(args.current);
  const part = args.settles
    ? toCents(args.allItems) + toCents(args.roundingAmount) - floorToStep(before, stepCents)
    : floorToStep(after, stepCents) - floorToStep(before, stepCents);
  return part / 100;
}

export interface SplitOrderLike {
  roundingAmount?: number | string | null;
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
 * Zu zahlender Teil einer Bestellung fuer die gewaehlten Mengen
 * (`selection`: Positions-ID -> Menge). P_vorher stammt aus den bezahlten
 * Mengen der Positionen; abschliessend ist der Teil, nach dem keine Einheit
 * offen bleibt. Entspricht `steppedPart` der API.
 */
export function orderSplitPart(
  order: SplitOrderLike,
  selection: Record<string, number>,
  step: number,
): number {
  let paidBefore = 0;
  let current = 0;
  let allItems = 0;
  let settles = true;
  for (const item of order.items ?? []) {
    if (item.status === 'cancelled') continue;
    const unit = toCents(Number(item.unitPrice) + Number(item.optionsPrice || 0));
    const paid = item.paidQuantity ?? 0;
    const sel = selection[item.id] || 0;
    paidBefore += unit * paid;
    current += unit * sel;
    allItems += unit * item.quantity;
    if (paid + sel < item.quantity) settles = false;
  }
  return splitPartAmount({
    paidBefore: paidBefore / 100,
    current: current / 100,
    allItems: allItems / 100,
    roundingAmount: Number(order.roundingAmount || 0),
    step,
    settles,
  });
}
