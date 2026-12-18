import type { CurrencyDefinition } from '@/lib/money/types';
import type { TemplateElement, PrintTemplateDesign } from '@/types/print-template';

/**
 * Waehrung im Druckauftrag: verbatim `CURRENCY_DEFAULT` aus openeos-api
 * (src/modules/print-jobs/builtin-templates.ts). Der Versand-Patch der API
 * erkennt diese Zeile und aendert eine Vorlage damit nicht mehr; aeltere
 * Auftraege ohne `currency` rendern weiter in EUR.
 */
export const CURRENCY_DEFAULT =
  "{% set currency = currency if currency is defined and currency is mapping else {'ascii':'EUR','short':'EUR','format':{'decimalSeparator':',','groupSeparator':'.','symbolFirst':False}} %}";

/** Betrag mit der ASCII-Form der Waehrung (Bondrucker drucken kein „€“ zuverlaessig). */
const CUR = '|currency(currency.ascii)';

/**
 * Wie erzeugt wird: `legacy` = Euro-Organisation, die Vorlage ist Zeichen fuer
 * Zeichen die bisherige (ohne Waehrungszeile, Rundungszeile, MWST-Nummer,
 * mit `|currency` und dem bisherigen Steuer- und Positionsblock). Nur andere
 * Waehrungen bekommen den waehrungsfaehigen Beleg. So wie die API nur
 * Vorlagen ausserhalb des Euro anpasst.
 */
interface GenerateMode {
  legacy: boolean;
  /** Filter fuer Betraege: `|currency` (Euro wie bisher) bzw. mit der ASCII-Form der Waehrung. */
  cur: string;
}

/**
 * Waehrungsfaehiger Beleg (Rundungszeile, MWST je Satz, MWST-Nummer) nur
 * ausserhalb des Euro; Euro-Organisationen behalten Vorlage, Palette und
 * Standardbeleg wie bisher.
 */
export function currencyAwareReceipt(currency: Pick<CurrencyDefinition, 'code'>): boolean {
  return currency.code !== 'EUR';
}

/**
 * Generates a Jinja2 + ESC/POS markup template from designer elements.
 * This output is what the printer agent renders.
 *
 * `currency`: Waehrung der Organisation. Euro erzeugt genau die bisherige
 * Vorlage, andere Waehrungen den waehrungsfaehigen Beleg (Rundungszeile,
 * MWST je Satz, MWST-Nummer).
 */
export function generateTemplate(design: PrintTemplateDesign, currency: Pick<CurrencyDefinition, 'code'>): string {
  const legacy = !currencyAwareReceipt(currency);
  const mode: GenerateMode = { legacy, cur: legacy ? '|currency' : CUR };
  const cols = design.paperWidth === 80 ? 42 : 32;
  const lines: string[] = [];

  // Header: set column width variable
  lines.push(`{% set cols = ${cols} %}`);
  lines.push(`{% set sep = "=" * cols %}`);
  lines.push(`{% set line = "-" * cols %}`);
  if (!legacy) {
    lines.push(CURRENCY_DEFAULT);
    // Steuerwort: in der Schweiz „MWST“ (tax_label der API), sonst „MwSt“.
    lines.push('{% set tax_word = tax_label|default("MwSt", true) %}');
  }

  for (const element of design.elements) {
    const generated = generateElement(element, cols, mode);
    if (generated !== null) {
      lines.push(generated);
    }
  }

  return lines.join('\n');
}

function generateElement(el: TemplateElement, cols: number, mode: GenerateMode): string | null {
  // Wrap in condition if present
  const wrap = (content: string): string => {
    if (el.condition) {
      return `{% if ${el.condition} is defined and ${el.condition} %}\n${content}\n{% endif %}`;
    }
    return content;
  };

  switch (el.type) {
    case 'separator':
      return wrap(el.char === '-' ? '{{ line }}' : '{{ sep }}');

    case 'text':
      return wrap(formatText(el.content || '', el));

    case 'spacer':
      return '\n'.repeat((el.lines || 1) - 1);

    case 'feed':
      return `<<FEED:${el.lines || 3}>>`;

    case 'cut':
      return '<<CUT>>';

    case 'field':
      return generateField(el, cols, mode);

    default:
      return null;
  }
}

function formatText(text: string, el: TemplateElement): string {
  let result = text;

  // Angle-bracket markup avoids collision with Jinja2's `{{ ... }}` expression
  // syntax — closing tags `<</BOLD>>` and arg-bearing `<<FEED:3>>` then survive
  // template rendering on the printer agent.
  if (el.bold) result = `<<BOLD>>${result}<</BOLD>>`;
  if (el.big) result = `<<BIG>>${result}<</BIG>>`;

  if (el.align === 'center') {
    result = `<<CENTER>>${result}<</CENTER>>`;
  } else if (el.align === 'right') {
    result = `<<RIGHT>>${result}<</RIGHT>>`;
  }

  return result;
}

function generateField(el: TemplateElement, cols: number, mode: GenerateMode): string | null {
  const { cur } = mode;
  const field = el.field;
  if (!field) return null;

  const label = el.label || '';

  switch (field) {
    case 'organization_name':
      return wrapCondition(
        'organization.name',
        formatText('{{ organization.name|default("") }}', el),
        el.condition,
      );

    case 'organization_address':
      return wrapCondition(
        'organization.address',
        formatText('{{ organization.address }}', el),
        el.condition ?? 'organization.address',
      );

    case 'organization_phone':
      return wrapCondition(
        'organization.phone',
        formatText(`${label || 'Tel: '}{{ organization.phone }}`, el),
        el.condition ?? 'organization.phone',
      );

    case 'vat_number':
      // MWST-Nummer eingetragener Schweizer Organisationen (Art. 26 MWSTG).
      // Euro: wie bisher kein solches Feld (die Vorschau zeigt es dort auch nicht).
      if (mode.legacy) return null;
      return wrapCondition(
        'organization.vat_number',
        formatText('{{ organization.vat_number }}', el),
        el.condition ?? 'organization.vat_number',
      );

    case 'event_name':
      return wrapCondition(
        'event_name',
        formatText('{{ event_name }}', el),
        el.condition ?? 'event_name',
      );

    case 'order_number':
      return wrapCondition(
        'order_number',
        formatText(`${label || '#'}{{ order_number|default("---") }}`, el),
        el.condition,
      );

    case 'daily_number':
      return wrapCondition(
        'daily_number',
        formatText(`${label || '#'}{{ daily_number|default(order_number|default("---")) }}`, el),
        el.condition,
      );

    case 'table_number':
      return wrapCondition(
        'table_number',
        formatText(`${label || 'Tisch: '}{{ table_number }}`, el),
        el.condition ?? 'table_number',
      );

    case 'customer_name':
      return wrapCondition(
        'customer_name',
        formatText(`${label || 'Kunde: '}{{ customer_name }}`, el),
        el.condition ?? 'customer_name',
      );

    case 'waiter_name':
      // Bedienung: Name des Geraets, mit dem die Bestellung aufgenommen
      // wurde; nur bei Bestellungen aus der Verwaltung (ohne Geraet) der
      // Name des Nutzers (API). Ohne Namen faellt die Zeile samt
      // Beschriftung weg, auch bei einer anderen Sichtbarkeit.
      return wrapNamedField('waiter_name', label || 'Bedienung: ', el);

    case 'device_name':
      return wrapNamedField('device_name', label || 'Gerät: ', el);

    case 'production_station':
      // Kitchen banner: the production station (Standort) this ticket belongs
      // to, falling back to the generic "KÜCHE" headline when an item has no
      // station assigned. The backend sends `station_name` per ticket.
      return formatText('{{ station_name|default("KUECHE")|upper }}', el);

    case 'order_channel':
      // Where this order goes: ONLINE (Abholung / an den Tisch), BEDIENUNG
      // (table service) or THEKE/SB (counter). Derived from source +
      // fulfillment_type, so an online order is clearly marked on the ticket.
      return formatText(
        '{% if (source|default("pos")) in ["online", "qr_order"] %}ONLINE - ' +
          '{% if (fulfillment_type|default("counter_pickup")) == "table_service" and table_number %}' +
          'TISCH {{ table_number }}{% else %}ABHOLUNG{% endif %}' +
          '{% elif (fulfillment_type|default("counter_pickup")) == "table_service" %}BEDIENUNG' +
          '{% else %}THEKE / SB{% endif %}',
        el,
      );

    case 'date_time':
      return formatText(`${label || 'Datum: '}{{ created_at|strftime("%d.%m.%Y %H:%M") }}`, el);

    case 'items_list':
      return generateItemsList(el, cols, mode);

    case 'subtotal':
      return wrapCondition(
        'subtotal',
        generateAmountField(`"${label || 'Zwischensumme:'}"`, `subtotal${cur}`, el),
        el.condition ?? 'subtotal',
      );

    case 'tax': {
      if (mode.legacy) return generateLegacyTax(el, label);
      // Bei gemischten Steuersaetzen liefert die API kein einzelnes tax_rate
      // mehr (waere sonst irrefuehrend) und stattdessen tax_lines, eine Zeile
      // pro Satz. Ohne tax_lines bleibt die einzeilige Darstellung, aber nur
      // mit einem Satz, den die API schickt (kein geratener Rueckfall).
      // Schweizer Organisationen (tax_label „MWST“) zeigen je Satz den
      // Bruttobetrag, auf den er sich bezieht (wie die Vorlage der API).
      const rate = '(tax_line.rate|int if tax_line.rate == tax_line.rate|int else tax_line.rate)';
      const fallbackLbl = label ? `"${label}"` : 'tax_word ~ " " ~ tax_rate ~ "%:"';
      const fallbackLine = generateAmountField(fallbackLbl, `tax_amount${cur}`, el);
      const perRateLine = generateAmountField(
        `"enth. " ~ tax_word ~ " " ~ ${rate} ~ "%:"`,
        `tax_line.tax${cur}`,
        el,
      );
      const content = [
        '{% if tax_lines is defined and tax_lines %}',
        '{% for tax_line in tax_lines %}',
        '{% if tax_word == "MWST" and tax_line.gross is defined %}',
        `{% set tl_label = "enth. MWST " ~ ${rate} ~ "% auf " ~ tax_line.gross${cur} ~ ":" %}`,
        `{% set tl_tax = tax_line.tax${cur} %}`,
        '{% if tl_label|length + tl_tax|length + 1 <= cols %}',
        '{{ tl_label.ljust(cols - tl_tax|length) }}{{ tl_tax }}',
        '{% else %}',
        '{{ tl_label|wordwrap(cols, true, "\\n") }}',
        '{{ tl_tax|rjust(cols) }}',
        '{% endif %}',
        '{% else %}',
        perRateLine,
        '{% endif %}',
        '{% endfor %}',
        '{% elif tax_rate is defined and tax_rate %}',
        fallbackLine,
        '{% endif %}',
      ].join('\n');
      return wrapCondition('tax_amount', content, el.condition ?? 'tax_amount');
    }

    case 'pfand':
      // Deposit line. Only rendered when there is a deposit (pfand_total > 0);
      // this is the difference between subtotal and total.
      return wrapCondition(
        'pfand_total',
        generateAmountField(`"${label || 'Pfand:'}"`, `pfand_total${cur}`, el),
        el.condition ?? 'pfand_total',
      );

    case 'total': {
      const totalContent = generateAmountField(`"${label || 'GESAMT:'}"`, `total|default(0)${cur}`, el);
      if (mode.legacy) {
        return el.bold !== false
          ? `<<BOLD>>${totalContent}<</BOLD>>`
          : totalContent;
      }
      // Rundungszeile (CHF auf 0.05) direkt ueber der Summe; nur wenn die
      // Bestellung gerundet wurde (EUR nie).
      const roundingRow = [
        '{% if rounding_amount is defined and rounding_amount|float != 0 %}',
        generateAmountField('"Rundung:"', `rounding_amount|float${cur}`, { ...el, bold: undefined }),
        '{% endif %}',
      ].join('\n');
      return `${roundingRow}\n${
        el.bold !== false ? `<<BOLD>>${totalContent}<</BOLD>>` : totalContent
      }`;
    }

    case 'payment_method':
      return wrapCondition(
        'payment_method',
        // Anzeigename von der API („Bar“, „Karte (SumUp)“), Rohwert als Rückfall.
        formatText(`${label || 'Zahlungsart: '}{{ payment_label|default(payment_method) }}`, el),
        el.condition ?? 'payment_method',
      );

    case 'paid_amount':
      return wrapCondition(
        'paid_amount',
        generateAmountField(`"${label || 'Bezahlt:'}"`, `paid_amount${cur}`, el),
        el.condition ?? 'paid_amount',
      );

    case 'change': {
      const changeContent = generateAmountField(`"${label || 'Rueckgeld:'}"`, `change${cur}`, el);
      return `{% if change is defined and change > 0 %}\n${changeContent}\n{% endif %}`;
    }

    case 'qr_code':
      return wrapCondition(
        'qr_url',
        '<<CENTER>><<QRCODE:{{ qr_url }}>><</CENTER>>',
        el.condition ?? 'qr_url',
      );

    case 'barcode': {
      // Code128 barcode of the most specific identifier we have, so kitchen
      // staff can scan it to pull up exactly this order/item. Below the bars
      // we also print the raw value as a centered text line so it's
      // human-readable when no scanner is at hand.
      const value = '{{ order_item_id|default(order_id|default(order_number|default("0000"))) }}';
      const block = `<<CENTER>><<BARCODE:CODE128:${value}>><</CENTER>>\n<<CENTER>>${value}<</CENTER>>`;
      return wrapCondition('', block, el.condition);
    }

    case 'priority':
      return `{% if priority is defined and priority == "high" %}\n<<BOLD>><<BIG>>!!! EILIG !!!<</BIG>><</BOLD>>\n{% endif %}`;

    case 'notes':
      return wrapCondition(
        'notes',
        `${label || 'Hinweis: '}{{ notes }}`,
        el.condition ?? 'notes',
      );

    default:
      return null;
  }
}

/** Steuerzeilen der Euro-Vorlage, unveraendert wie bisher (inkl. `tax_rate|default("19")`). */
function generateLegacyTax(el: TemplateElement, label: string): string {
  // Bei gemischten Steuersaetzen liefert die API kein einzelnes tax_rate
  // mehr (waere sonst irrefuehrend) und stattdessen tax_lines, eine Zeile
  // pro Satz. Ohne tax_lines bleibt die alte einzeilige Darstellung.
  const fallbackLbl = label
    ? `"${label}"`
    : '"MwSt " ~ tax_rate|default("19") ~ "%:"';
  const fallbackLine = generateAmountField(fallbackLbl, 'tax_amount|currency', el);
  const perRateLine = generateAmountField(
    '"enth. MwSt " ~ tax_line.rate ~ "%:"',
    'tax_line.tax|currency',
    el,
  );
  const content = [
    '{% if tax_lines is defined and tax_lines %}',
    '{% for tax_line in tax_lines %}',
    perRateLine,
    '{% endfor %}',
    '{% else %}',
    fallbackLine,
    '{% endif %}',
  ].join('\n');
  return wrapCondition('tax_amount', content, el.condition ?? 'tax_amount');
}

/**
 * Generate an amount field with optional justify alignment.
 * @param lblJinja - Jinja2 expression for the label (e.g. `"GESAMT:"` or `"MwSt " ~ tax_rate ~ "%:"`)
 * @param valJinja - Jinja2 expression for the value (e.g. `total|default(0)|currency`)
 */
function generateAmountField(lblJinja: string, valJinja: string, el: TemplateElement): string {
  const align = el.align || 'justify';
  if (align === 'justify') {
    return `{{ (${lblJinja}).ljust(cols - 12) }}{{ (${valJinja})|rjust(12) }}`;
  }
  const text = `{{ ${lblJinja} }} {{ ${valJinja} }}`;
  return formatText(text, { ...el, bold: undefined });
}

function generateItemsList(el: TemplateElement, cols: number, mode: GenerateMode): string {
  const { cur } = mode;
  const lines: string[] = [];
  // Force left alignment for items so they're not accidentally inheriting a
  // CENTER/RIGHT state from a preceding header element.
  lines.push('<<LEFT>>');
  lines.push('{% for item in items|default([]) %}');

  const wrapEmphasis = (text: string): string => {
    let result = text;
    if (el.bold) result = `<<BOLD>>${result}<</BOLD>>`;
    if (el.big) result = `<<BIG>>${result}<</BIG>>`;
    return result;
  };

  if (el.showPrice !== false && mode.legacy) {
    const row = `{{ "%-3s"|format(item.quantity ~ "x") }} {{ item.name.ljust(cols - 14) }} {{ item.total|currency|rjust(10) }}`;
    lines.push(wrapEmphasis(row));
  } else if (el.showPrice !== false) {
    // Betrag rechtsbuendig am Zeilenende, der Name nimmt den Rest und bricht
    // in Folgezeilen um (CHF-Betraege sind laenger als EUR-Betraege).
    lines.push(`{% set amount = item.total${cur} %}`);
    lines.push('{% set qty = "%-3s"|format(item.quantity ~ "x") %}');
    lines.push('{% set name_width = cols - qty|length - amount|length - 2 %}');
    lines.push('{% set name_lines = (item.name|wordwrap(name_width, true, "\\n")).split("\\n") %}');
    lines.push(wrapEmphasis('{{ qty }} {{ name_lines[0].ljust(name_width) }} {{ amount }}'));
    lines.push('{% for rest in name_lines[1:] %}');
    lines.push('{{ " " * (qty|length + 1) }}{{ rest }}');
    lines.push('{% endfor %}');
  } else {
    lines.push(wrapEmphasis('{{ item.quantity }}x {{ item.name }}'));
  }

  if (el.showNotes !== false) {
    lines.push('{% if item.notes %}');
    lines.push('     Hinweis: {{ item.notes }}');
    lines.push('{% endif %}');
  }

  if (el.showKitchenNotes) {
    lines.push('{% if item.kitchen_notes %}');
    lines.push('     KUECHE: {{ item.kitchen_notes }}');
    lines.push('{% endif %}');
  }

  if (el.showOptions !== false) {
    lines.push('{% if item.options is defined and item.options %}');
    lines.push('{% for opt in item.options %}');
    lines.push('   + {{ opt }}');
    lines.push('{% endfor %}');
    lines.push('{% endif %}');
  }

  lines.push('{% endfor %}');
  return lines.join('\n');
}

/**
 * Namensfeld (Bedienung, Geraet): nur drucken, wenn der Name da ist; eine
 * zusaetzlich gewaehlte Sichtbarkeit gilt obendrauf.
 */
function wrapNamedField(variable: string, label: string, el: TemplateElement): string {
  const line = wrapCondition(
    variable,
    formatText(`${label}{{ ${variable} }}`, el),
    variable,
  );
  return el.condition && el.condition !== variable
    ? wrapCondition(variable, line, el.condition)
    : line;
}

function wrapCondition(
  variable: string,
  content: string,
  condition?: string,
): string {
  if (!condition) return content;
  return `{% if ${condition} is defined and ${condition} %}\n${content}\n{% endif %}`;
}
