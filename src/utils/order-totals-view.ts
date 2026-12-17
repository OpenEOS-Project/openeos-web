/**
 * Summenzeilen einer Bestellung (Verwaltung und Kasse): Zwischensumme, Rabatt,
 * Pfand, Trinkgeld, Rundung (nur wenn ≠ 0, z. B. CHF 0.05), Gesamt.
 * Rein, damit Reihenfolge und Sichtbarkeit getestet sind.
 */

export interface TotalRowInput {
  subtotal: number;
  discountAmount?: number;
  discountReason?: string | null;
  pfandTotal?: number;
  tipAmount?: number;
  /** Rundung auf den Währungsschritt; fehlt oder 0 = keine Zeile. */
  roundingAmount?: number;
  total: number;
}

export interface TotalRowLabels {
  subtotal: string;
  discount: string;
  pfand: string;
  tip: string;
  rounding: string;
  total: string;
}

export interface TotalRow {
  key: 'subtotal' | 'discount' | 'pfand' | 'tip' | 'rounding' | 'total';
  label: string;
  value: string;
  /** Abzug (Rabatt): rot dargestellt. */
  negative?: boolean;
  strong?: boolean;
}

export function buildTotalRows(
  input: TotalRowInput,
  labels: TotalRowLabels,
  format: (value: number) => string,
): TotalRow[] {
  const discount = Number(input.discountAmount ?? 0);
  const pfand = Number(input.pfandTotal ?? 0);
  const tip = Number(input.tipAmount ?? 0);
  const rounding = Number(input.roundingAmount ?? 0);
  const rows: TotalRow[] = [{ key: 'subtotal', label: labels.subtotal, value: format(input.subtotal) }];
  if (discount > 0) {
    rows.push({
      key: 'discount',
      label: input.discountReason ? `${labels.discount} (${input.discountReason})` : labels.discount,
      value: `-${format(discount)}`,
      negative: true,
    });
  }
  if (pfand > 0) rows.push({ key: 'pfand', label: labels.pfand, value: format(pfand) });
  if (tip > 0) rows.push({ key: 'tip', label: labels.tip, value: format(tip) });
  if (rounding !== 0) rows.push({ key: 'rounding', label: labels.rounding, value: format(rounding) });
  rows.push({ key: 'total', label: labels.total, value: format(input.total), strong: true });
  return rows;
}
