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
