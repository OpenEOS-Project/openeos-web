/**
 * Muster für den Datenschutzhinweis im Shop eines Vereins.
 *
 * Das Muster (src/content/legal/…md) besteht aus drei Teilen: einer
 * Einleitung für den Verein, dem Text, der veröffentlicht wird, und
 * „Hinweisen für den Kunden (nicht veröffentlichen)“. Im veröffentlichten
 * Teil stehen Platzhalter: `{{kunde.…}}` für Angaben der Organisation und
 * `[…]` für alles, was der Verein selbst entscheiden muss.
 */
import { SHOP_PRIVACY_TEMPLATE_SOURCE } from '@/content/legal/muster-datenschutzhinweise-shop';

export const PUBLISH_START = '# Datenschutzhinweise für Online-Bestellungen, Helferanmeldung und Kasse';
export const GUIDANCE_HEADING = '## Hinweise für den Kunden (nicht veröffentlichen)';

export type TemplateFieldKind = 'name' | 'address' | 'email' | 'text' | 'payment';

export interface TemplateField {
  /** Schlüssel im Formular. */
  id: string;
  /** Platzhalter, wie er im Muster steht (`{{kunde.name}}`, `[…]`). */
  placeholder: string;
  kind: TemplateFieldKind;
  /** Beschriftung: bei `[…]` der Text in der Klammer. */
  label: string;
}

export interface ShopPrivacyTemplate {
  title: string;
  /** „Stand: 4. November 2026“ (ohne Sternchen). */
  stand: string | null;
  /** Einleitung für den Verein (nicht veröffentlicht). */
  intro: string[];
  /** Der Text zum Veröffentlichen, mit Platzhaltern. */
  body: string;
  fields: TemplateField[];
  /** „Hinweise für den Kunden“ als Aufzählung (nicht veröffentlicht). */
  guidance: string[];
}

/**
 * Auswahl für einen Zahlungsdienstleister-Platzhalter im Muster. Nur SumUp:
 * die PayPal-Anbindung ist seit 1.8 entfernt.
 */
export const PAYMENT_PROVIDER_OPTIONS = ['SumUp'] as const;

const ORG_PLACEHOLDERS: Record<string, TemplateFieldKind> = {
  '{{kunde.name}}': 'name',
  '{{kunde.anschrift}}': 'address',
  '{{kunde.email}}': 'email',
};

const PLACEHOLDER_PATTERN = /\{\{kunde\.[a-z]+\}\}|\[[^\]\n]+\]/g;

export function parseShopPrivacyTemplate(source: string = SHOP_PRIVACY_TEMPLATE_SOURCE): ShopPrivacyTemplate {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.trim() === PUBLISH_START);
  const guidanceAt = lines.findIndex((line) => line.trim() === GUIDANCE_HEADING);
  if (start < 0 || guidanceAt < 0 || guidanceAt < start) {
    throw new Error('Muster: Abschnitte nicht gefunden');
  }
  // Ende des veröffentlichten Teils: der Trennstrich vor den Hinweisen.
  let end = guidanceAt;
  for (let i = guidanceAt - 1; i > start; i--) {
    if (lines[i].trim() === '---') {
      end = i;
      break;
    }
  }

  const head = lines.slice(0, start);
  const title = (head.find((line) => line.startsWith('# ')) ?? '').replace(/^#\s+/, '');
  const standLine = head.find((line) => /^\*\*Stand:/.test(line.trim()));
  const stand = standLine ? standLine.trim().replace(/^\*\*|\*\*$/g, '') : null;
  const intro = head
    .filter((line) => line.trim() && !line.startsWith('#') && line !== standLine && line.trim() !== '---')
    .map((line) => line.trim());

  const body = lines.slice(start, end).join('\n').trim();

  const fields: TemplateField[] = [];
  const seen = new Set<string>();
  for (const match of body.matchAll(PLACEHOLDER_PATTERN)) {
    const placeholder = match[0];
    if (seen.has(placeholder)) continue;
    seen.add(placeholder);
    const orgKind = ORG_PLACEHOLDERS[placeholder];
    if (orgKind) {
      fields.push({ id: placeholder.slice(2, -2), placeholder, kind: orgKind, label: placeholder });
      continue;
    }
    if (placeholder.startsWith('{{')) continue;
    const label = placeholder.slice(1, -1);
    fields.push({
      id: `field-${fields.length}`,
      placeholder,
      kind: /SumUp/.test(label) ? 'payment' : 'text',
      label,
    });
  }

  const guidance = lines
    .slice(guidanceAt + 1)
    .filter((line) => line.trim().startsWith('- '))
    .map((line) => line.trim().slice(2));

  return { title, stand, intro, body, fields, guidance };
}

/** Abschnitt 3 („Wer die Daten für uns verarbeitet“) auf einer eigenen Installation. */
const SELF_HOSTED_SECTION_3 = `## 3. Wer die Daten für uns verarbeitet

Unser Kassensystem und der Online-Shop laufen auf der Open-Source-Software OpenEOS, die [Name und Anschrift des Betreibers der Installation – euer Verein selbst oder ein Dienstleister] betreibt. Die Server stehen bei [Name und Anschrift deines Hosters, Standort der Server]. Soweit ein Dienstleister Ihre Daten dabei in unserem Auftrag verarbeitet, geschieht das nur nach unseren Weisungen auf Grundlage eines Auftragsverarbeitungsvertrags. E-Mails werden über [Mailserver bzw. E-Mail-Dienstleister mit Anschrift] versandt. Nehmen wir Bargeld an, erfolgt die Signatur der Kassenvorgänge über [Anbieter der TSE, z. B. Hersteller der eingesetzten TSE]. Beim Aufruf des Online-Shops und der Helferseiten speichert der Server technische Zugriffsdaten (IP-Adresse, Zeitpunkt, aufgerufene Adresse, Browser) in Logfiles, um die Sicherheit des Servers zu gewährleisten, und löscht sie nach [Speicherdauer der Logfiles, z. B. 14 Tagen]. Rechtsgrundlage dafür ist Art. 6 Abs. 1 Buchstabe f DSGVO (berechtigtes Interesse an einem sicheren Betrieb).`;

const SELF_HOSTED_INTRO =
  'Dieses Muster stellt LUXCODE by Lukas Lukic-Spitznagel für Organisationen bereit, die OpenEOS selbst betreiben (eigene Installation). Verantwortlich für die Datenverarbeitung im Shop ist die Organisation. Fülle die Felder in eckigen Klammern aus – vor allem Abschnitt 3 mit deinem Hoster, Mailserver und TSE-Anbieter – und prüfe das Muster auf deine Verhältnisse. Die Felder mit geschweiften Klammern sind die Angaben der Organisation (Name, Anschrift, Kontakt-E-Mail).';

const SELF_HOSTED_GUIDANCE = [
  'Eigene Installation: Die Speicherfristen in Abschnitt 4 und 7 gelten nur, wenn die automatische Löschung auf dem Server eingeschaltet ist (`RETENTION_ENABLED`, auf eigenen Installationen standardmäßig aus). Sonst passe die Fristen an deine tatsächliche Löschpraxis an.',
  'Eigene Installation: Läuft der Shop hinter einem weiteren Dienst (z. B. einem CDN oder Proxy eines Anbieters), nenne ihn in Abschnitt 3 mit – einschließlich einer Übermittlung in Drittländer.',
];

/**
 * Muster für eine eigene Installation (`DEPLOYMENT_MODE=selfhosted`): Das
 * gehostete Muster nennt LUXCODE als Auftragsverarbeiter und dessen
 * Dienstleister (IONOS, Hetzner, Swissbit, Cloudflare) — auf einer eigenen
 * Installation stimmt davon nichts. Abschnitt 3 wird deshalb durch
 * Platzhalter für Betreiber, Hoster, Mailserver und TSE ersetzt; die
 * Einleitung spricht den Betreiber an, die Hinweise bekommen zwei Punkte
 * dazu. Alles andere (auch SumUp als Zahlungsdienstleister) bleibt wörtlich.
 */
export function selfHostedShopPrivacySource(source: string = SHOP_PRIVACY_TEMPLATE_SOURCE): string {
  const text = source.replace(/\r\n?/g, '\n');
  const section3 = text.indexOf('\n## 3. ');
  const section4 = text.indexOf('\n## 4. ');
  const introStart = text.indexOf('\nDieses Muster stellt ');
  const introEnd = introStart >= 0 ? text.indexOf('\n', introStart + 1) : -1;
  if (section3 < 0 || section4 < section3 || introStart < 0 || introEnd < 0) {
    throw new Error('Muster: Abschnitte für die eigene Installation nicht gefunden');
  }
  const guidance = SELF_HOSTED_GUIDANCE.map((line) => `- ${line}`).join('\n');
  return (
    text.slice(0, introStart + 1) +
    SELF_HOSTED_INTRO +
    text.slice(introEnd, section3 + 1) +
    SELF_HOSTED_SECTION_3 +
    '\n' +
    text.slice(section4).replace(/\n*$/, '\n') +
    guidance +
    '\n'
  );
}

/** Muster passend zur Betriebsart der Installation. */
export function shopPrivacyTemplateFor(selfHosted: boolean): ShopPrivacyTemplate {
  return parseShopPrivacyTemplate(selfHosted ? selfHostedShopPrivacySource() : SHOP_PRIVACY_TEMPLATE_SOURCE);
}

/** Werte bereinigen: Mehrzeiliges ohne Leerzeilen (sonst bricht der Absatz). */
function cleanValue(field: TemplateField, value: string): string {
  const trimmed = value.replace(/\r\n?/g, '\n').trim();
  if (field.kind === 'address' || field.kind === 'text') {
    return trimmed
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n');
  }
  return trimmed.replace(/\s*\n\s*/g, ' ');
}

/**
 * Platzhalter durch die Eingaben ersetzen. Leere Felder bleiben als
 * Platzhalter stehen — so sieht man in der Vorschau, was noch fehlt.
 */
export function fillShopPrivacyTemplate(
  template: ShopPrivacyTemplate,
  values: Record<string, string>,
): string {
  let text = template.body;
  for (const field of template.fields) {
    const value = cleanValue(field, values[field.id] ?? '');
    if (!value) continue;
    text = text.split(field.placeholder).join(value);
  }
  return text;
}

export function missingTemplateFields(template: ShopPrivacyTemplate, values: Record<string, string>): TemplateField[] {
  return template.fields.filter((field) => !cleanValue(field, values[field.id] ?? ''));
}

/**
 * Platzhalter des Musters, die in einem Text noch stehen (`{{kunde.…}}`
 * oder eine der Klammern aus dem Muster). Solche Texte gehören nicht in
 * den Shop — die API lehnt `{{kunde.` ebenfalls ab.
 */
export function unfilledTemplatePlaceholders(
  text: string,
  template: ShopPrivacyTemplate = parseShopPrivacyTemplate(),
): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/\{\{kunde\.[^}]*\}\}/g)) found.add(match[0]);
  if (text.includes('{{kunde.') && found.size === 0) found.add('{{kunde.');
  for (const field of template.fields) {
    if (field.placeholder.startsWith('[') && text.includes(field.placeholder)) found.add(field.placeholder);
  }
  return [...found];
}

export interface OrganizationTemplateSource {
  name?: string | null;
  settings?: {
    legalName?: string;
    address?: { street?: string; zip?: string; city?: string };
    contact?: { address?: string; zipCode?: string; city?: string };
    legal?: { contactEmail?: string };
  } | null;
  billingEmail?: string | null;
}

/** Vorbelegung der `{{kunde.…}}`-Felder aus den Angaben der Organisation. */
export function organizationTemplateValues(org: OrganizationTemplateSource | null | undefined): Record<string, string> {
  const settings = org?.settings ?? {};
  const name = settings.legalName?.trim() || org?.name?.trim() || '';
  const address = settings.address;
  const contact = settings.contact;
  const street = address?.street?.trim() || contact?.address?.trim() || '';
  const zip = address?.zip?.trim() || contact?.zipCode?.trim() || '';
  const city = address?.city?.trim() || contact?.city?.trim() || '';
  const place = [zip, city].filter(Boolean).join(' ');
  const email = settings.legal?.contactEmail?.trim() || org?.billingEmail?.trim() || '';
  return {
    'kunde.name': name,
    'kunde.anschrift': [street, place].filter(Boolean).join('\n'),
    'kunde.email': email,
  };
}
