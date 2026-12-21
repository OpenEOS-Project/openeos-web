import type { EventTablesSettings } from './table';

// Matches backend EventStatus enum
export type EventStatus = 'active' | 'inactive' | 'test';

/**
 * Phase einer Veranstaltung (vom Server abgeleitet, Entscheidung 2026-11-08):
 * - `test`: Testmodus vor dem Kauf,
 * - `planned`: freigeschaltet, vor dem Verkaufsfenster — die Kasse bucht
 *   Testbestellungen, der Shop nur mit Vorverkauf,
 * - `active`: Verkaufsfenster (`realSalesFrom` bis `realSalesUntil`),
 * - `ended`: keine neuen Bestellungen mehr,
 * - `inactive`: ausgeschaltet.
 */
export type EventPhase = 'inactive' | 'test' | 'planned' | 'active' | 'ended';

export interface EventPhaseDetails {
  datePhases: boolean;
  businessDaysFrom: string | null;
  businessDaysUntil: string | null;
  earlyStartHours: number;
  graceHours: number;
  /** Cloud-TSE: der Vorlauf reicht nicht in den Vormonat. */
  earlyStartLimitedByMonth: boolean;
  presaleActive: boolean;
  /** Verkaufsfenster hat begonnen: Beginn fest, Ende nur vorziehen. */
  datesLocked: boolean;
  /** Dauerbetrieb (auch nach dem Beenden); fehlt bei älteren API-Ständen. */
  permanent?: boolean;
  /** Dauerbetrieb ohne Ende: läuft offen weiter. */
  openEnded?: boolean;
  /** Tageswechsel der Geschäftstage in Stunden (Standard 6). */
  dayStartHour?: number;
  timeZone?: string;
  /** Geschäftstag zum Zeitpunkt der Abfrage (Ende exklusiv). */
  currentBusinessDay?: { date: string; from: string; to: string };
}

export type ShopWeekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface ShopTimeWindow {
  start: string; // 'HH:mm'
  end: string;
}

export type ShopOpeningHours = Partial<Record<ShopWeekday, ShopTimeWindow | null>>;

/** Ein konkretes Zeitfenster mit ISO-Zeitpunkten. Kann über Mitternacht laufen. */
export interface ShopWindow {
  start: string;
  end: string;
}

/**
 * 'event': Öffnungszeiten je Veranstaltungstag (`days`).
 * 'weekly': feste Wochentags-Tabelle (Bestandsshops).
 */
export type ShopHoursMode = 'event' | 'weekly';

/**
 * Ein Öffnungstag des Shops. Nur geöffnete Tage stehen in der Liste —
 * ein geschlossener Tag fehlt einfach.
 */
export interface ShopDaySetting {
  /** Veranstaltungstag als 'YYYY-MM-DD'. */
  date: string;
  /** 'HH:mm' */
  start: string;
  /** 'HH:mm'. Nicht später als `start` heißt: Ende am Folgetag. */
  end: string;
}

export interface EventSettings {
  orderNumberPrefix?: string;
  /** Sofort kassieren oder auf Deckel buchen — je Veranstaltung. */
  orderingMode?: 'immediate' | 'tab';
  enableOnlineOrdering?: boolean;
  enableTableService?: boolean;
  enableTakeaway?: boolean;
  maxOrdersPerHour?: number;
  /** Tischbetrieb; fehlt → `free` (freie Nummer wie bisher). */
  tables?: EventTablesSettings | null;
  /**
   * Verkaufsfenster: Vorverkauf im Shop. Der Vorlauf ist fest (12 Stunden);
   * das frühere `earlyStartHours` ignoriert die API.
   */
  sales?: {
    presale?: boolean;
  } | null;
  shop?: {
    enabled?: boolean;
    hoursMode?: ShopHoursMode;
    days?: ShopDaySetting[];
    openingHours?: ShopOpeningHours;
    serviceFee?: number;
  };
  [key: string]: unknown;
}

export interface Event {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  status: EventStatus;
  settings: EventSettings;
  /** Abweichender Festort (Betriebsstätte); `null`/fehlt = Anschrift der Organisation. */
  venue?: import('./billing').EventVenue | null;
  /** Abrechnungsstand der Freischaltung (nur im gehosteten Betrieb von Belang). */
  billingStatus?: import('./billing').EventBillingStatus;
  /** Mit Cloud-TSE freigeschaltet (`null`: ohne bzw. vor der Frage). */
  tseIncluded?: boolean | null;
  /** Phase (fehlt bei älteren API-Versionen — dann gilt der Status). */
  phase?: EventPhase;
  /** Ab hier echte Verkäufe (ISO); `null` ohne Datumsphasen. */
  realSalesFrom?: string | null;
  /** Ab hier keine neuen Bestellungen (ISO). */
  realSalesUntil?: string | null;
  presaleEnabled?: boolean;
  phaseDetails?: EventPhaseDetails;
  /**
   * Demo-Veranstaltung mit Beispieldaten: immer im Testmodus, kostenlos,
   * nicht freischaltbar, wird nach 30 Tagen gelöscht.
   */
  isDemo?: boolean;
  /**
   * Dauerbetrieb (nur eigene Installation): ohne `endDate` läuft die
   * Veranstaltung offen weiter; mit `endDate` ist sie beendet.
   */
  isPermanent?: boolean;
  /** Wirksame Betriebsart (fehlt bei älteren API-Versionen). */
  operatingMode?: import('@/lib/operating-mode').OperatingMode;
  /** Dieselben abgeleiteten Werte wie an der Organisation, für diese Veranstaltung. */
  operatingModeView?: import('@/lib/operating-mode').OperatingModeOrg | null;
  createdAt: string;
  updatedAt: string;
}

/** Warum sich die Betriebsart einer Veranstaltung nicht mehr ändern lässt. */
export type EventModeLockedReason = 'real_orders' | 'ended';

/** GET/PATCH /organizations/:id/events/:eventId/operating-mode. */
export interface EventOperatingModeState {
  country: string | null;
  operatingMode: import('@/lib/operating-mode').OperatingMode;
  operatingModeSince: string | null;
  tseActive: boolean;
  cashAllowed: boolean;
  cashWithoutTseByOperator: boolean;
  tokensAllowed: boolean;
  pricesVisible: boolean;
  /** Vorgabe der Organisation. */
  organizationOperatingMode: import('@/lib/operating-mode').OperatingMode;
  options: import('@/lib/operating-mode').OperatingModeOption[];
  lockedReason: EventModeLockedReason | null;
  history: {
    id: string;
    createdAt: string;
    eventId: string;
    eventName: string;
    /** `null`: beim Anlegen abweichend gewählt. */
    fromMode: import('@/lib/operating-mode').OperatingModeHistoryValue | null;
    toMode: import('@/lib/operating-mode').OperatingModeHistoryValue;
    changedByName: string | null;
  }[];
}

/** Antwort von `POST /organizations/:id/demo-event`. */
export interface DemoEventCreateResult {
  event: Event;
  /** false: es gab schon eine Demo (dann ohne PINs). */
  created: boolean;
  /** Im Testmodus gestartet; sonst läuft gerade eine andere Veranstaltung. */
  started: boolean;
  waiters: Array<{ id: string; name: string; shortName: string | null; role: string; pin: string }>;
  counts: { categories: number; products: number; tables: number; orders: number; shifts: number };
}

/** Antwort beim Anlegen mit Vorlage. */
export type CreatedEvent = Event & { copySummary?: CatalogCopyResult };

export interface CreateEventData {
  name: string;
  description?: string;
  /** Pflicht — Preis und Öffnungszeiten hängen daran. */
  startDate: string;
  endDate?: string;
  /** Dauerbetrieb: ohne `endDate`, nur eigene Installation. */
  isPermanent?: boolean;
  settings?: Partial<EventSettings>;
  /** Vorlage: Kategorien, Produkte und Standorte übernehmen; ohne = leer. */
  copyFromEventId?: string;
  /** Ohne Angabe die der Vorlage, sonst die Vorgabe der Organisation. */
  operatingMode?: import('@/lib/operating-mode').OperatingMode;
  /**
   * Abweichender Festort; `null` = Anschrift der Organisation. Ohne Angabe
   * übernimmt eine Vorlage ihren Festort.
   */
  venue?: import('./billing').EventVenue | null;
}

/** Ergebnis einer Übernahme (neu, zusammengeführt, übersprungen). */
export interface CatalogCopyResult {
  categoriesCopied: number;
  categoriesMerged: number;
  productsCopied: number;
  productsSkipped: number;
  skippedProducts: Array<{ name: string; category: string }>;
  stationsCopied: number;
  stationsMerged: number;
}

export interface CopyCatalogData {
  categoryIds?: string[];
  productIds?: string[];
  includeDuplicates?: boolean;
}

export interface DuplicateEventData {
  name: string;
  startDate: string;
  endDate?: string;
  /** Kopie im Dauerbetrieb (ohne `endDate`). */
  isPermanent?: boolean;
  copyStock?: boolean;
}

export interface DuplicateEventResult {
  event: Event;
  copied: CatalogCopyResult & {
    tokenTypes: number;
    shiftPlans: number;
    shifts: number;
    waiters: number;
  };
  /** Bedienungen mit neuen PINs — nur in dieser Antwort. */
  waiters: Array<{
    id: string;
    name: string;
    shortName: string | null;
    color: string | null;
    eventId: string | null;
    pin: string;
  }>;
  /** Ohne Recht nicht übernommen. */
  skipped: { shiftPlans: boolean; waiters: boolean };
}

export interface UpdateEventData {
  name?: string;
  description?: string;
  startDate?: string;
  /** Im Dauerbetrieb: Datum beendet ihn, `null` öffnet ihn wieder. */
  endDate?: string | null;
  /** Dauerbetrieb ein (Ende wird geleert) oder aus (mit `endDate`). */
  isPermanent?: boolean;
  settings?: Partial<EventSettings>;
  /** Festort (Betriebsstätte); `null` = Anschrift der Organisation. */
  venue?: import('./billing').EventVenue | null;
}
