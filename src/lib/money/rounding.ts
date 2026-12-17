/** Betrag in ganze Rappen/Cent, half away from zero, tolerant gegen Float-Rauschen (12.325 * 100 = 1232.4999...). */
export function toCents(amount: number): number {
  const abs = Math.abs(amount) * 100;
  const rounded = Math.round(Number(abs.toPrecision(12)));
  return amount < 0 ? -rounded : rounded;
}
