/** Alle Integrationen, die der Katalog kennt (src/config/integrations.ts). */
export type IntegrationId = 'sumup' | 'stripe' | 'tse';

export interface IntegrationState {
  enabled: boolean;
  /** Zeitpunkt der letzten Aktivierung (ISO), setzt die API. */
  enabledAt?: string;
}

export interface OrganizationSettings {
  currency: string;
  timezone: string;
  locale: string;
  taxId?: string;
  /** Offizieller Name (Kassenabschluss, DSFinV-K); leer = Name der Organisation. */
  legalName?: string;
  /** Steuernummer (Finanzamt). Für die Cloud-TSE: diese oder `vatId`. */
  taxNumber?: string;
  /** Bundesland der Steuernummer (`BY`, `NW`, …); beim 13-stelligen Format automatisch. */
  taxState?: string | null;
  /** Wirtschafts-Identifikationsnummer (§ 139c AO), optional. */
  wIdNr?: string;
  /** Umsatzsteuer-Identifikationsnummer (z. B. DE123456789). */
  vatId?: string;
  description?: string;
  address?: {
    street: string;
    city: string;
    zip: string;
    country: string;
  };
  contact?: {
    address?: string;
    city?: string;
    zipCode?: string;
    country?: string;
    phone?: string;
    website?: string;
  };
  receipt?: {
    headerText?: string;
    footerText?: string;
    showTaxDetails: boolean;
  };
  /** Weist die Organisation Umsatzsteuer aus? Vereine und Kleinunternehmer nicht. */
  vatExempt?: boolean;
  /** „Erinnerungen zu Veranstaltungen“ an die Admins; fehlt ein Wert, ist die Mail an. */
  eventReminders?: EventReminderSettings;
  /** Impressum und Datenschutzhinweis fuer Shop und Helferseiten. */
  legal?: import('@/lib/legal').OrganizationLegalSettings;
  pos?: {
    requireTableNumber: boolean;
    autoPrintReceipt: boolean;
    soundEnabled: boolean;
    orderingMode?: 'immediate' | 'tab';
  };
  pfand?: {
    tableService?: boolean;
    counterPickup?: boolean;
  };
  /**
   * Assistent-Funktionen (Speisekarten-Import, Icon-Vorschläge): Opt-in
   * der Organisation, schaltet ein Admin über `PATCH …/assistant`.
   */
  assistant?: {
    enabled: boolean;
    enabledAt?: string;
    enabledByUserId?: string;
  };
  onlineOrdering?: {
    enabled: boolean;
    requirePayment: boolean;
    maxItemsPerOrder: number;
  };
  /**
   * Ein- und ausgeschaltete Integrationen. Aktiv ist eine Integration nur bei
   * `enabled === true`; die Zugangsdaten (z. B. `sumup`) bleiben beim
   * Ausschalten stehen, damit ein erneutes Einschalten ohne Neueinrichtung
   * geht.
   */
  integrations?: Partial<Record<IntegrationId, IntegrationState>>;
  sumup?: {
    apiKey: string;
    merchantCode: string;
    affiliateKey?: string;
    appId?: string;
    /** Währung des SumUp-Kontos, von der API beim Verbindungstest abgelegt. */
    merchantCurrency?: string;
  };
  orderFlow?: {
    receiptPrinting?: {
      enabled: boolean;
      trigger: 'payment_received' | 'order_completed' | 'manual';
      printerId: string | null;
      templateId: string | null;
    };
    kitchenTicketPrinting?: {
      enabled: boolean;
      printerId: string | null;
      templateId: string | null;
      /** per_order = full order on one ticket (default), per_item = one ticket per
       *  OrderItem (incl. barcode), per_station = one ticket per production station. */
      mode?: 'per_order' | 'per_item' | 'per_station';
      /** Drucker für Shop- und QR-Bestellungen (ohne Kasse); leer = wie bisher. */
      guestPrinterId?: string | null;
    };
    orderTicketPrinting?: {
      enabled: boolean;
      printerId: string | null;
      templateId: string | null;
    };
    kitchenDisplay?: { enabled: boolean };
    customerDisplay?: { enabled: boolean };
    autoComplete?: { enabled: boolean };
  };
  /** Bedienungen (Kassenprofile mit PIN). */
  waiters?: import('./waiter').OrganizationWaiterSettings;
}

export interface BillingAddress {
  company?: string;
  street: string;
  city: string;
  zip: string;
  country: string;
}

export type DiscountType = 'all' | 'credits' | 'hardware';

/**
 * Gelöschte bzw. geschlossene Organisation (AGB 10.4): bis zur endgültigen
 * Löschung nur noch lesend nutzbar, damit die Admins exportieren können.
 */
export interface OrganizationClosure {
  closedAt: string;
  finalDeletionAt: string;
  /** Endgültig gelöscht – nur noch die gesperrte Hülle mit Steuerarchiv. */
  purged: boolean;
  readOnly: true;
}

export interface Organization {
  id: string;
  name: string;
  /** Gesetzt, wenn die Organisation gelöscht wurde. */
  deletedAt?: string | null;
  /** Nur bei gelöschten Organisationen, sonst null. */
  closure?: OrganizationClosure | null;
  slug: string;
  logoUrl: string | null;
  settings: OrganizationSettings;
  eventCredits: number;
  billingEmail: string | null;
  billingAddress: BillingAddress | null;
  vatId: string | null;
  supportPin: string;
  discountPercent: number | null;
  discountType: DiscountType | null;
  discountValidUntil: string | null;
  discountNote: string | null;
  /** Kauf auf Rechnung (Phase 1): wie Events dieser Organisation abgerechnet werden. */
  billingMode?: 'prepaid' | 'invoice';
  /** Individueller Preis pro Veranstaltung; leer/null = Standardpreis. */
  eventPriceOverride?: number | null;
  /** Zahlungsziel für Rechnungen in Tagen; null = Standard der Plattform. */
  invoiceDaysUntilDue?: number | null;
  /** Bevorzugte Bearbeitung im Support-Chat (Super-Admin-Flag). */
  prioritySupport?: boolean;
  /**
   * Höchstzahl an Mitgliedern (aktive plus offene Einladungen). In
   * GET /organizations/:id die wirksame Schranke (0 = unbegrenzt); im
   * Adminbereich der rohe Wert, null = Standard der Installation.
   */
  memberLimit?: number | null;
  /** Höchstzahl an Bedienungen (Super-Admin); null = Standard (200), 0 = unbegrenzt. */
  waiterLimit?: number | null;
  /** Nur in GET /organizations/:id: belegte Plätze inkl. offener Einladungen. */
  memberCount?: number;
  /**
   * Land (ISO 3166-1 alpha-2), einzige Quelle — `settings.address.country`
   * ist nur eine Kopie. Bei Bestandsorganisationen evtl. noch leer.
   */
  country?: string | null;
  /** Aufgelöster Währungsdeskriptor; fehlt bei älterer API (dann EUR). */
  currency?: import('@/lib/money/types').CurrencyDefinition;
  /** Fähigkeiten des API-Stands (src/lib/api-capabilities.ts); fehlt bei älterer API. */
  capabilities?: string[];
  /** Betriebsart (siehe src/lib/operating-mode.ts). */
  operatingMode?: import('@/lib/operating-mode').OperatingMode;
  /** Bestand: läuft als „Alle Funktionen“ ohne TSE, bis eine Betriebsart gewählt ist. */
  operatingModeLegacy?: boolean;
  /** Letzter Wechsel der Betriebsart (ISO). */
  operatingModeSince?: string | null;
  /** Cloud-TSE aktiv (Integration an und TSE `active`). */
  tseActive?: boolean;
  /** Zustand der Cloud-TSE (Integration, Anlage, Seriennummer). */
  tse?: import('@/types/tse').OrganizationTseSummary | null;
  /** Bargeld an den Kassen erlaubt (vom Server abgeleitet). */
  cashAllowed?: boolean;
  /**
   * Bargeld nur, weil der Betreiber der eigenen Installation es mit
   * `ALLOW_CASH_WITHOUT_TSE` ohne TSE freigegeben hat (Deutschland).
   */
  cashWithoutTseByOperator?: boolean;
  /**
   * Wertmarken erlaubt (vom Server abgeleitet): nur „Alle Funktionen“, in
   * Deutschland nur mit aktiver Cloud-TSE.
   */
  tokensAllowed?: boolean;
  /** Preise sichtbar (alles außer „Nur Bons“). */
  pricesVisible?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** POST /organizations/:id/vat-status — Kassenabschluss, dann Statuswechsel. */
export interface VatStatusChangeResult {
  vatExempt: boolean;
  /** false: der Status war schon so (kein Abschluss). */
  changed: boolean;
  closings: import('@/types/dsfinvk').CashPointClosingView[];
}

export interface CreateOrganizationData {
  name: string;
  /** Pflicht: Land der Organisation (ISO 3166-1 alpha-2). */
  country: string;
  settings?: Partial<OrganizationSettings>;
}

/** Schalter je Erinnerungsmail (Einstellungen → Organisation → Benachrichtigungen). */
export interface EventReminderSettings {
  weekBefore?: boolean;
  dayBefore?: boolean;
  afterEvent?: boolean;
  notBooked?: boolean;
}

export interface UpdateOrganizationData {
  name?: string;
  logoUrl?: string | null;
  settings?: Partial<OrganizationSettings>;
  billingEmail?: string;
  billingAddress?: BillingAddress;
  vatId?: string;
}

/** Eintrag im Verlauf der Betriebsart. */
export interface OperatingModeChange {
  id: string;
  createdAt: string;
  fromMode: import('@/lib/operating-mode').OperatingModeHistoryValue | null;
  toMode: import('@/lib/operating-mode').OperatingModeHistoryValue;
  reason: string | null;
  /** Durch den Support (oder die Umstellung auf Betriebsarten). */
  bySupport: boolean;
  /** Für die Organisation bei Support-Änderungen „OpenEOS-Support“, im Adminbereich der echte Name. */
  changedByName: string | null;
}

/** GET/PATCH /organizations/:id/operating-mode. */
export interface OperatingModeState {
  country: string | null;
  operatingMode: import('@/lib/operating-mode').OperatingMode;
  operatingModeLegacy: boolean;
  operatingModeSince: string | null;
  tseActive: boolean;
  cashAllowed: boolean;
  /** Fehlt bei älteren Servern. */
  cashWithoutTseByOperator?: boolean;
  pricesVisible: boolean;
  options: import('@/lib/operating-mode').OperatingModeOption[];
  certificateAvailable: boolean;
  /**
   * Deutschland ohne aktive TSE mit bezahlter Veranstaltung: wann die
   * Cloud-TSE automatisch eingerichtet wird. „Alle Funktionen“ ist dann
   * schon wählbar.
   */
  tseSetup?: {
    eventId: string;
    eventName: string;
    eventStartDate: string;
    /** YYYY-MM-DD (Berlin). */
    scheduledFor: string;
    missing: string[];
  } | null;
  history: OperatingModeChange[];
}

/** Eintrag im Verlauf des Landes (Adminbereich). */
export interface CountryChange {
  id: string;
  createdAt: string;
  fromValue: string | null;
  toValue: string;
  reason: string | null;
  bySupport?: boolean;
  changedByName: string | null;
}

/** GET /admin/organizations/:id/operating-mode/history. */
export interface AdminOperatingModeHistory {
  state: OperatingModeState;
  history: OperatingModeChange[];
  countryHistory: CountryChange[];
}
