// Event billing (Kauf auf Rechnung, Phase 1)
export type EventBillingMode = 'prepaid' | 'invoice';
export type EventBillingStatus = 'none' | 'pending' | 'paid' | 'invoice' | 'waived';

export interface BillingAddressDetails {
  name?: string;
  street: string;
  zip: string;
  city: string;
}

/** Woher der Nachlass stammt — bestimmt nur die Beschriftung. */
export type EventDiscountReason = 'first-event' | 'organization' | null;

/**
 * Cloud-TSE beim Freischalten (Deutschland): `included` = gehört dazu
 * („Alle Funktionen“), `optional` = der Dialog fragt (Bestand), `null` =
 * keine TSE. `surcharge` je Veranstaltung (0 = inklusive, nichts anzeigen).
 */
export interface EventTseTerms {
  offer: 'included' | 'optional' | null;
  surcharge: number;
  /** Fehlende Stammdaten für die TSE (`taxNumber`, `street`, `zip`, `city`). */
  missing: string[];
  /**
   * Die TSE gehörte dazu, ist aber erst angekündigt („Bald verfügbar“) —
   * dann ohne Frage (`offer` = null), nur ein Hinweis.
   */
  comingSoon?: boolean;
  /** Freigeschaltet: ob die TSE dazugehört. */
  included: boolean | null;
  /** Freigeschaltet: berechneter Zuschlag. */
  surchargeCharged: number | null;
}

/** Pflichtangaben beim Kauf (offizieller Name, Rechnungsanschrift, bei Cloud-TSE Steuernummer/USt-IdNr.). */
export type PurchaseMasterDataField =
  | 'legalName'
  | 'street'
  | 'zip'
  | 'city'
  | 'taxNumber'
  | 'taxState'
  | 'vatId'
  | 'transmissionMandate';

export interface PurchaseMasterDataValues {
  legalName: string;
  street: string;
  zip: string;
  city: string;
  taxNumber: string;
  /** Bundesland der Steuernummer (`BY`, `NW`, …) oder leer (API ab 2026-11-30). */
  taxState?: string;
  /** 13-stelliges ELSTER-Format, wenn bestimmbar. */
  taxNumberElster?: string | null;
  vatId: string;
  /** Wirtschafts-Identifikationsnummer (optional). */
  wIdNr?: string;
}

/** Stand des Auftrags zur Übermittlung der Mitteilung (§ 146a Abs. 4 AO). */
export type TaxNotificationMandateStatus = 'none' | 'granted' | 'revoked';

/** Festort einer Veranstaltung (Betriebsstätte); `null` = Anschrift der Organisation. */
export interface EventVenue {
  name: string;
  street: string;
  zip: string;
  city: string;
}

/**
 * Was vor dem Bezahlen fehlt: `missing` ohne, `missingWithTse` mit
 * Cloud-TSE (Bestand: je nach Antwort im Dialog).
 */
export interface PurchaseMasterDataStatus {
  values: PurchaseMasterDataValues;
  missing: PurchaseMasterDataField[];
  missingWithTse: PurchaseMasterDataField[];
  country: string | null;
  /** Auftrag zur Übermittlung (fehlt bei älteren API-Ständen). */
  mandate?: {
    status: TaxNotificationMandateStatus | null;
    version: string;
    text: string;
  };
  /**
   * Übermittelt OpenEOS die Mitteilung auf diesem Server automatisch?
   * Fehlt bei älteren API-Ständen (dann wie bisher: mit Auftrag).
   */
  kassenmeldung?: { automatic: boolean };
}

/** `PUT /organizations/:id/purchase-master-data` */
export interface PurchaseMasterDataInput {
  legalName: string;
  street: string;
  zip: string;
  city: string;
  taxNumber?: string;
  taxState?: string | null;
  vatId?: string;
  wIdNr?: string;
  /** Auftrag zur Übermittlung erteilen (mit Fassung). */
  transmissionMandate?: boolean;
  transmissionMandateVersion?: string;
  /** Veranstaltung des Dialogs: mit `venue` wird ihr Festort gespeichert. */
  eventId?: string;
  venue?: EventVenue | null;
}

/** Ein Kalendermonat einer Freischaltung (Monatsdeckel). */
export interface EventPriceMonth {
  /** 'YYYY-MM' */
  month: string;
  days: number;
  /** Tage × Tagespreis. */
  base: number;
  /** Nach dem Monatsdeckel, vor Nachlass. */
  charged: number;
}

/** Monatsdeckel-Angaben der API (fehlen bei älteren API-Ständen). */
export interface MonthlyCapFields {
  /** Höchstens so viel je Organisation und Kalendermonat; 0 = kein Deckel. */
  monthlyCap?: number;
  /** Aufteilung auf die Kalendermonate. */
  months?: EventPriceMonth[];
  /** Summe nach Monatsdeckel, vor Nachlass. */
  cappedPrice?: number;
}

export interface EventBilling extends MonthlyCapFields {
  /** Cloud-TSE zur Freischaltung (fehlt bei älteren API-Ständen). */
  tse?: EventTseTerms;
  /** Pflichtangaben vor dem Bezahlen (fehlt bei älteren API-Ständen = vollständig). */
  masterData?: PurchaseMasterDataStatus;
  /** Festort der Veranstaltung; `null` = Anschrift der Organisation (fehlt bei älteren API-Ständen). */
  venue?: EventVenue | null;
  /** Preis je Veranstaltungstag, vor Nachlass. */
  pricePerDay: number;
  /** Abgerechnete Veranstaltungstage (6 bis 6 Uhr, siehe businessDayStartHour). */
  days: number;
  /** Stunde, zu der ein Veranstaltungstag wechselt (Ortszeit der Organisation). */
  businessDayStartHour?: number;
  /** pricePerDay × days, vor Nachlass. */
  price: number;
  discountPercent: number;
  discountReason: EventDiscountReason;
  /** Letzter Tag des Organisations-Rabatts (JJJJ-MM-TT); fehlt bei älteren API-Ständen. */
  discountValidUntil?: string | null;
  finalPrice: number;
  /** Ob Stripe konfiguriert ist — sonst bleibt nur der Kauf auf Rechnung. */
  onlinePaymentAvailable: boolean;
  /** Letzter Veranstaltungstag vorbei: kaufen geht nicht mehr (API ab 1.8.1). */
  eventOver?: boolean;
  billingMode: EventBillingMode;
  billingStatus: EventBillingStatus;
  organizationName: string;
  billingEmail: string | null;
  billingAddress: BillingAddressDetails | null;
  /** Wann bezahlt bzw. auf Rechnung bestellt wurde. */
  paidAt: string | null;
  /** Der tatsächlich berechnete Betrag — `finalPrice` ist nur der heutige Preis. */
  priceCharged: number | null;
  /** Ob und bis wann sich die Freischaltung kostenlos stornieren lässt. */
  cancellation: EventUnlockCancellationInfo;
  /** Die letzte Stornierung dieser Veranstaltung, falls es eine gab. */
  lastCancellation: EventUnlockCancellation | null;
  /**
   * Auf Rechnung: ob Stripe die Rechnung ausstellt und verschickt. Fehlt
   * Stripe, bleibt es beim alten Weg (Rechnung von Hand).
   */
  invoiceViaStripe?: boolean;
  /** Zahlungsziel einer Rechnung in Tagen (Standard bzw. Wert der Organisation). */
  invoiceDaysUntilDue?: number;
  /** Die Stripe-Rechnung zur Freischaltung; null bei Altfällen und ohne Rechnung. */
  invoice?: EventInvoiceSummary | null;
}

/**
 * Zahlungsstand einer Stripe-Rechnung. `overdue` gibt es bei Stripe nicht als
 * Status — es ist eine offene Rechnung nach dem Fälligkeitsdatum.
 */
export type EventInvoiceStatus = 'open' | 'paid' | 'overdue' | 'void' | 'uncollectible';

/** Die Rechnung, die Stripe beim Freischalten auf Rechnung ausgestellt hat. */
export interface EventInvoiceSummary {
  id: string;
  number: string | null;
  status: EventInvoiceStatus;
  /** Fälligkeitsdatum (ISO). */
  dueAt: string | null;
  /** Wann der Zahlungseingang gemeldet wurde (ISO). */
  paidAt: string | null;
  /** Stripes Rechnungsseite — dort lässt sich auch bezahlen. */
  hostedUrl: string | null;
}

/** Warum die Freischaltung gerade nicht storniert werden kann. */
export type EventUnlockCancellationBlock =
  | 'not_paid'
  | 'deadline_passed'
  | 'has_orders'
  | 'online_refund_unavailable';

/**
 * Was ein Storno jetzt erstatten würde. Monatsdeckel: erstattet wird, um wie
 * viel die Monatsbeträge ohne diese Freischaltung sinken; der Rest bleibt
 * für die übrigen Veranstaltungen im Monat (`capRetained`).
 */
export interface EventUnlockRefundPreview {
  charged: number;
  refund: number;
  capRetained: number;
  months: { month: string; retained: number; events: string[] }[];
}

export interface EventUnlockCancellationInfo {
  allowed: boolean;
  /**
   * Bis wann kostenlos storniert werden kann (ISO). Steht auch vor dem
   * Bezahlen schon da — der Bezahldialog nennt die Frist.
   */
  deadline: string | null;
  /** Zeitzone der Organisation — die Frist wird darin angezeigt. */
  timezone: string;
  blockedReason: EventUnlockCancellationBlock | null;
  /**
   * Ein Storno jetzt meldet die Cloud-TSE ab (sie läuft, und keine andere
   * bezahlte Veranstaltung braucht sie). Nur bei `allowed`; ältere API: fehlt.
   */
  tseWillBeDeactivated?: boolean;
  /** Nur wenn stornierbar: was der Storno erstatten würde (fehlt bei älteren API-Ständen). */
  refund?: EventUnlockRefundPreview;
}

export type EventRefundStatus = 'pending' | 'succeeded' | 'failed' | 'canceled' | 'requires_action';

/**
 * Wie das Geld nach Storno/Kulanz zurückgeht (siehe API):
 * Erstattung der Checkout-Zahlung, Gutschrift mit Erstattung, Gutschrift zu
 * einer außerhalb von Stripe bezahlten Rechnung (Betreiber überweist),
 * Gutschrift auf eine offene Rechnung, stornierte Rechnung, Altfall von Hand.
 */
export type EventRefundVia =
  | 'stripe_refund'
  | 'credit_note_refund'
  | 'credit_note_out_of_band'
  | 'credit_note_open'
  | 'void'
  | 'manual';

export interface EventUnlockCancellation {
  id: string;
  cancelledAt: string;
  amount: number;
  currency: string;
  /** Wie die Freischaltung bezahlt war: über Stripe oder auf Rechnung. */
  previousBillingStatus: 'paid' | 'invoice';
  /** Stand der Erstattung bei Stripe; null bei Zahlung auf Rechnung. */
  refundStatus: EventRefundStatus | null;
  /** Nummer der Stornorechnung, sofern Stripe eine ausgestellt hat. */
  creditNoteNumber: string | null;
  /** Auf Rechnung, noch nicht bezahlt: die Stripe-Rechnung wurde storniert (void). */
  invoiceVoided?: boolean;
  /**
   * Die Rückzahlung braucht noch jemanden: Stripe fragt die Bankverbindung ab
   * (Überweisung) oder der Betreiber überweist selbst zurück.
   */
  manualRefundRequired?: boolean;
  /** Wie das Geld zurückgeht; null bei Altfällen (Rechnung von Hand). */
  refundVia?: EventRefundVia | null;
  /** Monatsdeckel: einbehalten statt erstattet (fehlt bei älteren API-Ständen). */
  capRetained?: number | null;
  /**
   * Storno (Freischaltung aufgehoben) oder Kulanz durch die Plattform
   * (Erstattung, Freischaltung bleibt). Ältere APIs liefern das Feld nicht.
   */
  kind?: 'cancellation' | 'goodwill';
  /** Begründung der Plattform. */
  reason?: string | null;
}

/** Vorschau für Storno/Kulanz durch den Super-Admin. */
export interface PlatformCancellationPreview {
  eventId: string;
  billingStatus: string;
  via: 'stripe' | 'invoice' | null;
  currency: string;
  amountCharged: number;
  /** Seit dieser Freischaltung schon per Kulanz erstattet. */
  refundedSoFar: number;
  /** Höchstens noch erstattbar. */
  refundable: number;
  /** Was ein Storno ohne Betrag erstattet (Monatsdeckel: anteilig). Fehlt bei älteren API-Ständen. */
  suggestedRefund?: number;
  /** Davon im Monatsdeckel einbehalten. */
  capRetained?: number;
  capMonths?: { month: string; retained: number; events: string[] }[];
  /** Echte Bestellungen (ohne Testbestellungen). */
  realOrders: number;
  deadline: string | null;
  /** Zeitzone der Organisation — die Frist wird darin angezeigt. */
  timezone: string;
  deadlinePassed: boolean;
  /** Kauf auf Rechnung: Rechnung schon gestellt. */
  invoiced: boolean;
  onlineRefundAvailable: boolean;
  /** Auf Rechnung über Stripe: die Rechnung zur Freischaltung. */
  invoice?: EventInvoiceSummary | null;
  /** Bisherige Stornos und Kulanzen, neueste zuerst — mit Gutschriften. */
  history?: EventUnlockCancellation[];
  /** Ein Storno (nicht Kulanz) meldet die Cloud-TSE ab; ältere API: fehlt. */
  tseWillBeDeactivated?: boolean;
}

export interface EventUnlockCancellationResult {
  cancellation: EventUnlockCancellation;
  billing: EventBilling;
}

export interface OrderInvoiceData {
  billingName: string;
  billingEmail: string;
  billingAddress: {
    street: string;
    zip: string;
    city: string;
  };
  /** Bestand in Deutschland: Antwort auf „Mit Cloud-TSE?“. */
  withTse?: boolean;
}

export interface CompanySearchResultItem {
  name: string;
  registerNumber: string;
  address: {
    street: string;
    zip: string;
    city: string;
  };
}

export interface CompanySearchResponse {
  enabled: boolean;
  results: CompanySearchResultItem[];
}

/** Eine von Stripe ausgestellte Rechnung oder Stornorechnung. */
export interface OrganizationInvoice {
  id: string;
  /** Rechnung oder Stornorechnung (Gutschrift zu einer Rechnung). */
  kind: 'invoice' | 'credit_note';
  /** Bei einer Stornorechnung: die Nummer der Rechnung, die sie aufhebt. */
  relatedInvoiceNumber: string | null;
  /** Fortlaufende Rechnungsnummer von Stripe. Entwürfe haben noch keine. */
  number: string | null;
  issuedAt: string | null;
  total: number;
  currency: string;
  /** Stripes Status; zusätzlich `overdue` für offene Rechnungen nach dem Fälligkeitsdatum. */
  status: string;
  paid: boolean;
  /** Fälligkeitsdatum (nur Rechnungen mit Zahlungsziel). */
  dueAt?: string | null;
  description: string | null;
  hostedUrl: string | null;
  hasPdf: boolean;
}

/** Was eine Veranstaltung kosten wird, bevor es sie gibt. */
export interface EventPricePreview extends MonthlyCapFields {
  pricePerDay: number;
  days: number;
  /** Stunde, zu der ein Veranstaltungstag wechselt (Ortszeit der Organisation). */
  businessDayStartHour?: number;
  price: number;
  discountPercent: number;
  discountReason: EventDiscountReason;
  /** Letzter Tag des Organisations-Rabatts (JJJJ-MM-TT); fehlt bei älteren API-Ständen. */
  discountValidUntil?: string | null;
  finalPrice: number;
  /** Bis zu so vielen Bestellungen laesst sich kostenlos testen. */
  testEventMaxOrders: number;
  tse?: EventTseTerms;
}
