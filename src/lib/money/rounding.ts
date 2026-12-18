/** Betrag in ganze Rappen/Cent, half away from zero, tolerant gegen Float-Rauschen (12.325 * 100 = 1232.4999...). */
export function toCents(amount: number): number {
  const abs = Math.abs(amount) * 100;
  const rounded = Math.round(Number(abs.toPrecision(12)));
  return amount < 0 ? -rounded : rounded;
}

/** Auf den naechsten Schritt (z. B. 0.05) runden, half away from zero. Ergebnis hat max. 2 Dezimalstellen. */
export function roundToStep(amount: number, step: number): number {
  const stepCents = toCents(step);
  const cents = toCents(amount);
  const steps = Math.round(Math.abs(cents) / stepCents);
  const result = steps * stepCents;
  return (cents < 0 ? -result : result) / 100 || 0;
}

/** True, wenn der Betrag ein exaktes Vielfaches des Schritts ist (Cent-Pruefung). */
export function isOnStep(amount: number, step: number): boolean {
  return toCents(amount) % toCents(step) === 0;
}
