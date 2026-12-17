import { formatMoney } from '@/lib/money/format-money';
import type { CurrencyDefinition } from '@/lib/money/types';
import type { TemplateElement, PrintTemplateDesign } from '@/types/print-template';

import { currencyAwareReceipt } from './template-generator';

interface PreviewLine {
  text: string;
  bold?: boolean;
  big?: boolean;
  align?: 'left' | 'center' | 'right';
  elementId: string;
  isSpecial?: boolean; // For cut, feed etc.
  isQrCode?: boolean;
  isBarcode?: boolean;
  barcodeValue?: string;
}

type AmountFormatter = (value: number) => string;

const SAMPLE_DATA = {
  organization: { name: 'Mein Verein e.V.', address: 'Hauptstr. 1, 12345 Musterstadt', phone: '0123 456789', vat_number: 'CHE-123.456.789 MWST' },
  event_name: 'Sommerfest 2026',
  order_number: '2026-0042',
  daily_number: '42',
  table_number: '12',
  customer_name: 'Max Mustermann',
  // Bedienung/Geraet, das die Bestellung aufgenommen hat.
  waiter_name: 'Markus',
  device_name: 'Tablet 2',
  created_at: '12.02.2026 14:30',
  items: [
    { quantity: 2, name: 'Bratwurst', total: 7.0, notes: null, kitchen_notes: null, options: [] },
    { quantity: 1, name: 'Pommes Frites', total: 3.5, notes: 'ohne Ketchup', kitchen_notes: null, options: ['gross'] },
    { quantity: 3, name: 'Bier 0,5l', total: 10.5, notes: null, kitchen_notes: null, options: [] },
  ],
  subtotal: 17.65,
  tax_rate: '19',
  tax_amount: 3.35,
  // Beispiel fuer gemischte Steuersaetze (Speisen 7%, Getraenke 19%) — so wie
  // sie bei gemischten Bestellungen von der API kommen; in dem Fall gibt es
  // kein einzelnes tax_rate mehr.
  tax_lines: [
    { rate: 7, net: 10.0, tax: 0.7, gross: 10.7 },
    { rate: 19, net: 7.65, tax: 2.65, gross: 10.3 },
  ],
  total: 21.0,
  // Nur im waehrungsfaehigen Beleg (nicht Euro): Schweizer Saetze mit dem
  // Bruttobetrag je Satz und die Rundung auf 0.05 vor der Summe.
  swiss_tax_lines: [
    { rate: 2.6, tax: 0.27, gross: 10.7 },
    { rate: 8.1, tax: 0.77, gross: 10.3 },
  ],
  rounding_amount: 0.02,
  payment_method: 'Bar',
  paid_amount: 25.0,
  change: 4.0,
  qr_url: 'https://example.com/order/42',
  order_item_id: 'oi-42-bratwurst-2x',
  priority: 'normal',
  notes: null,
};

/**
 * Hinweise, die nur im Designer stehen (Papiervorschub, Schnitt) — sie werden
 * nicht gedruckt und folgen deshalb der Oberflaechensprache. Der Rest der
 * Vorschau zeigt den gedruckten Bon und bleibt in der Sprache des Bons.
 */
export interface PreviewMarkers {
  feed: (lines: number) => string;
  cut: string;
}

/**
 * Vorschau wie der Bondruck: Beträge in der ASCII-Form der Währung („12,50 EUR“,
 * „CHF 12.50“), weil Bondrucker kein „€“ zuverlässig drucken.
 */
export function renderPreview(
  design: PrintTemplateDesign,
  markers: PreviewMarkers,
  currency: CurrencyDefinition,
): PreviewLine[] {
  const fmt: AmountFormatter = (value) => formatMoney(value, currency, 'ascii');
  const cols = design.paperWidth === 80 ? 42 : 32;
  const lines: PreviewLine[] = [];

  for (const element of design.elements) {
    const elementLines = renderElement(element, cols, markers, fmt, currency);
    lines.push(...elementLines);
  }

  return lines;
}

function renderElement(el: TemplateElement, cols: number, markers: PreviewMarkers, fmt: AmountFormatter, currency: CurrencyDefinition): PreviewLine[] {
  switch (el.type) {
    case 'separator':
      return [{ text: (el.char === '-' ? '-' : '=').repeat(cols), elementId: el.id }];

    case 'text':
      return [{ text: el.content || '', bold: el.bold, big: el.big, align: el.align as PreviewLine['align'] as PreviewLine['align'], elementId: el.id }];

    case 'spacer': {
      const count = el.lines || 1;
      return Array.from({ length: count }, () => ({ text: '', elementId: el.id }));
    }

    case 'feed':
      return [{ text: markers.feed(el.lines || 3), elementId: el.id, isSpecial: true }];

    case 'cut':
      return [{ text: markers.cut, elementId: el.id, isSpecial: true }];

    case 'field':
      return renderField(el, cols, fmt, currency);

    default:
      return [];
  }
}

function renderField(el: TemplateElement, cols: number, fmt: AmountFormatter, currency: CurrencyDefinition): PreviewLine[] {
  const field = el.field;
  if (!field) return [];

  const label = el.label || '';

  switch (field) {
    case 'organization_name':
      return [{ text: SAMPLE_DATA.organization.name, bold: el.bold, big: el.big, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'organization_address':
      return [{ text: SAMPLE_DATA.organization.address, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'organization_phone':
      return [{ text: `${label || 'Tel: '}${SAMPLE_DATA.organization.phone}`, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'vat_number':
      // Der echte Bon druckt die Nummer nur im waehrungsfaehigen Beleg (nicht Euro).
      if (!currencyAwareReceipt(currency)) return [];
      return [{ text: SAMPLE_DATA.organization.vat_number, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'event_name':
      return [{ text: SAMPLE_DATA.event_name, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'order_number':
      return [{ text: `${label || '#'}${SAMPLE_DATA.order_number}`, bold: el.bold, big: el.big, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'daily_number':
      return [{ text: `${label || '#'}${SAMPLE_DATA.daily_number}`, bold: el.bold, big: el.big, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'table_number':
      return [{ text: `${label || 'Tisch: '}${SAMPLE_DATA.table_number}`, bold: el.bold, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'customer_name':
      return [{ text: `${label || 'Kunde: '}${SAMPLE_DATA.customer_name}`, bold: el.bold, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'waiter_name':
      return [{ text: `${label || 'Bedienung: '}${SAMPLE_DATA.waiter_name}`, bold: el.bold, big: el.big, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'device_name':
      return [{ text: `${label || 'Gerät: '}${SAMPLE_DATA.device_name}`, bold: el.bold, big: el.big, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'production_station':
      return [{ text: 'GETRÄNKE', bold: el.bold, big: el.big, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'order_channel':
      return [{ text: 'ONLINE - ABHOLUNG', bold: el.bold, big: el.big, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'date_time':
      return [{ text: `${label || 'Datum: '}${SAMPLE_DATA.created_at}`, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'items_list':
      return renderItemsList(el, cols, fmt);

    case 'subtotal':
      return [renderAmountLine(label || 'Zwischensumme:', SAMPLE_DATA.subtotal, el, cols, fmt)];

    case 'tax':
      if (currencyAwareReceipt(currency)) {
        // Wie der erzeugte Beleg: „enth. MWST 8.1% auf CHF 10.30:“, passt es
        // nicht in eine Zeile, steht der Betrag rechtsbuendig darunter.
        return SAMPLE_DATA.swiss_tax_lines.flatMap((taxLine) =>
          renderSwissTaxLine(`enth. MWST ${taxLine.rate}% auf ${fmt(taxLine.gross)}:`, fmt(taxLine.tax), el, cols),
        );
      }
      if (SAMPLE_DATA.tax_lines.length > 0) {
        return SAMPLE_DATA.tax_lines.map((taxLine) =>
          renderAmountLine(`enth. MwSt ${taxLine.rate}%:`, taxLine.tax, el, cols, fmt),
        );
      }
      return [renderAmountLine(label || `MwSt ${SAMPLE_DATA.tax_rate}%:`, SAMPLE_DATA.tax_amount, el, cols, fmt)];

    case 'pfand':
      return [renderAmountLine(label || 'Pfand:', 4.0, el, cols, fmt)];

    case 'total': {
      const total = { ...renderAmountLine(label || 'GESAMT:', SAMPLE_DATA.total, el, cols, fmt), bold: el.bold !== false };
      if (!currencyAwareReceipt(currency)) return [total];
      // Rundungszeile direkt ueber der Summe (wie der erzeugte Beleg).
      return [renderAmountLine('Rundung:', SAMPLE_DATA.rounding_amount, { ...el, bold: undefined }, cols, fmt), total];
    }

    case 'payment_method':
      return [{ text: `${label || 'Zahlungsart: '}${SAMPLE_DATA.payment_method}`, align: el.align as PreviewLine['align'], elementId: el.id }];

    case 'paid_amount':
      return [renderAmountLine(label || 'Bezahlt:', SAMPLE_DATA.paid_amount, el, cols, fmt)];

    case 'change':
      return [renderAmountLine(label || 'Rueckgeld:', SAMPLE_DATA.change, el, cols, fmt)];

    case 'qr_code':
      return [{ text: '', elementId: el.id, isQrCode: true }];

    case 'barcode':
      return [{
        text: SAMPLE_DATA.order_item_id,
        elementId: el.id,
        isBarcode: true,
        barcodeValue: SAMPLE_DATA.order_item_id,
        align: 'center',
      }];

    case 'priority':
      return [{ text: '!!! EILIG !!!', bold: true, big: true, align: 'center', elementId: el.id, isSpecial: true }];

    case 'notes':
      return [{ text: `${label || 'Hinweis: '}Beispielnotiz`, elementId: el.id }];

    default:
      return [];
  }
}

function renderAmountLine(lbl: string, amount: number, el: TemplateElement, cols: number, fmt: AmountFormatter): PreviewLine {
  const align = el.align || 'justify';
  if (align === 'justify') {
    const paddedLbl = lbl.padEnd(cols - 12);
    return { text: `${paddedLbl}${fmt(amount).padStart(12)}`, bold: el.bold, big: el.big, elementId: el.id };
  }
  return { text: `${lbl} ${fmt(amount)}`, bold: el.bold, big: el.big, align, elementId: el.id };
}

function renderSwissTaxLine(lbl: string, amount: string, el: TemplateElement, cols: number): PreviewLine[] {
  if (lbl.length + amount.length + 1 <= cols) {
    return [{ text: `${lbl.padEnd(cols - amount.length)}${amount}`, elementId: el.id }];
  }
  const lines: PreviewLine[] = [];
  let current = '';
  for (const word of lbl.split(' ')) {
    if (current && current.length + 1 + word.length > cols) {
      lines.push({ text: current, elementId: el.id });
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push({ text: current, elementId: el.id });
  lines.push({ text: amount.padStart(cols), elementId: el.id });
  return lines;
}

function renderItemsList(el: TemplateElement, cols: number, fmt: AmountFormatter): PreviewLine[] {
  const lines: PreviewLine[] = [];

  for (const item of SAMPLE_DATA.items) {
    if (el.showPrice !== false) {
      const qty = `${item.quantity}x`.padEnd(4);
      const price = fmt(item.total).padStart(10);
      const nameWidth = cols - 14;
      const name = item.name.length > nameWidth ? item.name.slice(0, nameWidth) : item.name.padEnd(nameWidth);
      lines.push({ text: `${qty}${name}${price}`, bold: el.bold, big: el.big, elementId: el.id });
    } else {
      lines.push({ text: `${item.quantity}x ${item.name}`, bold: el.bold, big: el.big, elementId: el.id });
    }

    if (el.showNotes !== false && item.notes) {
      lines.push({ text: `     Hinweis: ${item.notes}`, elementId: el.id });
    }

    if (el.showKitchenNotes && item.kitchen_notes) {
      lines.push({ text: `     KUECHE: ${item.kitchen_notes}`, elementId: el.id });
    }

    if (el.showOptions !== false && item.options.length > 0) {
      for (const opt of item.options) {
        lines.push({ text: `   + ${opt}`, elementId: el.id });
      }
    }
  }

  return lines;
}
