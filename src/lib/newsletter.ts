/**
 * Newsletter nach Themen (Datenschutzerklärung 4.5, 13.3).
 *
 * Drei Themen statt eines Schalters; je Thema speichert die API Zeitpunkt
 * und Herkunft von Einwilligung und Widerruf als Nachweis. Pflichtmails
 * (Abrechnung, Sicherheit, TSE, Änderungen an Rechtstexten, Konto) sind
 * kein Thema und kommen immer.
 */

export const NEWSLETTER_TOPICS = ['releases', 'tips', 'seasonal'] as const;
export type NewsletterTopic = (typeof NEWSLETTER_TOPICS)[number];

/** Wo eine Einwilligung oder ein Widerruf herkam. */
export type NewsletterSource = 'registration' | 'settings' | 'prompt' | 'website' | 'unsubscribe_link';

export interface NewsletterTopicStatus {
  topic: NewsletterTopic;
  subscribed: boolean;
  optedInAt: string | null;
  optInSource: NewsletterSource | null;
  optedOutAt: string | null;
  optOutSource: NewsletterSource | null;
}

export interface NewsletterStatus {
  /** Immer alle drei Themen, in der Reihenfolge von NEWSLETTER_TOPICS. */
  topics: NewsletterTopicStatus[];
  /** Mindestens ein Thema abonniert. */
  subscribed: boolean;
  consentedAt: string | null;
  withdrawnAt: string | null;
  emailVerified: boolean;
  /** Einmaliger Hinweis steht noch aus (API prüft bestätigte Adresse, nie entschieden, nie weggeklickt). */
  promptPending: boolean;
  promptDismissedAt: string | null;
}

export interface UpdateNewsletterBody {
  topics?: Partial<Record<NewsletterTopic, boolean>>;
  /** Alt: alle Themen auf einmal. */
  subscribed?: boolean;
  source?: 'settings' | 'prompt';
}

/** Öffentlicher Stand hinter einem Abmeldelink. */
export interface NewsletterSubscription {
  kind: 'account' | 'subscriber';
  topics: Array<{ topic: NewsletterTopic; subscribed: boolean }>;
}

export interface NewsletterUnsubscribeResult {
  unsubscribed: true;
  topics: Array<{ topic: NewsletterTopic; subscribed: boolean }>;
}

export function isNewsletterTopic(value: unknown): value is NewsletterTopic {
  return typeof value === 'string' && (NEWSLETTER_TOPICS as readonly string[]).includes(value);
}

/** Body für einen einzelnen Schalter in den Einstellungen. */
export function topicToggleBody(topic: NewsletterTopic, subscribed: boolean): UpdateNewsletterBody {
  return { topics: { [topic]: subscribed }, source: 'settings' };
}

/**
 * Body für „Speichern“ im einmaligen Hinweis: jedes Thema ausdrücklich,
 * nicht angehakte als `false`. Ohne Haken gibt es nichts zu speichern —
 * dann ist es ein „Nicht jetzt“ (`null`).
 */
export function promptBody(selected: Iterable<NewsletterTopic>): UpdateNewsletterBody | null {
  const chosen = new Set(selected);
  if (chosen.size === 0) return null;
  const topics = Object.fromEntries(NEWSLETTER_TOPICS.map((topic) => [topic, chosen.has(topic)])) as Record<
    NewsletterTopic,
    boolean
  >;
  return { topics, source: 'prompt' };
}

/** Pfad ohne Sprachpräfix (`/en/dashboard` → `/dashboard`). */
function stripLocale(pathname: string): string {
  return pathname.replace(/^\/(de|en)(?=\/|$)/, '') || '/';
}

/**
 * Bereiche, in denen der Hinweis nie erscheint: Kasse und Geräte
 * (`/device/...`), Gäste- und Helferseiten (`/s/...`, Bestellung am Tisch,
 * Belege, Berichte per Link), Anmeldung, Registrierung, Einrichtung.
 */
const EXCLUDED_PREFIXES = [
  '/device',
  '/devices/verify',
  '/s',
  '/beleg',
  '/report',
  '/setup',
  '/login',
  '/register',
  '/newsletter',
  '/magic-link',
];

export interface NewsletterPromptContext {
  status: Pick<NewsletterStatus, 'promptPending' | 'emailVerified'> | null | undefined;
  pathname: string;
  /** Mit einem Benutzerkonto angemeldet (nicht Helfer-Link, nicht Kassen-PIN). */
  isAuthenticated: boolean;
  /** Der Browser ist als Kasse/Gerät gekoppelt. */
  isPairedDevice: boolean;
  /** Eigene Installation: der Newsletter ist ein Angebot des gehosteten Betriebs. */
  selfHosted: boolean;
  /** Neue AGB warten noch auf Bestätigung — die gehen vor. */
  legalPending: boolean;
  /** Schon in dieser Sitzung beantwortet oder weggeklickt. */
  closed: boolean;
}

/**
 * Den einmaligen Newsletter-Hinweis zeigen? Nur im Dashboard eines
 * angemeldeten Kontos mit bestätigter Adresse, das noch nie entschieden
 * und den Hinweis nie weggeklickt hat (das prüft die API über
 * `promptPending`), nie an Kasse/Gerät und nie vor offenen Rechtstexten.
 */
export function shouldShowNewsletterPrompt(ctx: NewsletterPromptContext): boolean {
  if (ctx.closed || ctx.selfHosted || !ctx.isAuthenticated || ctx.isPairedDevice || ctx.legalPending) return false;
  if (!ctx.status?.promptPending || !ctx.status.emailVerified) return false;
  const path = stripLocale(ctx.pathname);
  if (EXCLUDED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return false;
  return path === '/dashboard' || path.startsWith('/dashboard/');
}

/** Themen, die hinter dem Abmeldelink noch abonniert sind. */
export function subscribedTopics(subscription: Pick<NewsletterSubscription, 'topics'> | null | undefined): NewsletterTopic[] {
  return (subscription?.topics ?? []).filter((t) => t.subscribed).map((t) => t.topic);
}

/**
 * `?topic=` aus dem Abmeldelink: nur ein bekanntes Thema, das noch
 * abonniert ist, wird hervorgehoben.
 */
export function highlightedTopic(
  param: string | null | undefined,
  subscription: Pick<NewsletterSubscription, 'topics'> | null | undefined,
): NewsletterTopic | null {
  if (!isNewsletterTopic(param)) return null;
  return subscribedTopics(subscription).includes(param) ? param : null;
}
