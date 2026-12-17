/**
 * Kassenmeldung (Mitteilung über elektronische Aufzeichnungssysteme,
 * § 146a Abs. 4 AO) — Antworten von `GET /organizations/:id/tax-office-notifications`.
 */

export type LegalForm =
  | 'registered_association'
  | 'unregistered_association'
  | 'foundation'
  | 'gmbh'
  | 'ggmbh'
  | 'ug'
  | 'ag'
  | 'cooperative'
  | 'gbr'
  | 'ohg'
  | 'kg'
  | 'gmbh_co_kg'
  | 'public_body'
  | 'religious_body'
  | 'municipality'
  | 'other_private_legal_person';

export const LEGAL_FORMS: LegalForm[] = [
  'registered_association',
  'unregistered_association',
  'foundation',
  'gmbh',
  'ggmbh',
  'ug',
  'ag',
  'cooperative',
  'gbr',
  'ohg',
  'kg',
  'gmbh_co_kg',
  'public_body',
  'religious_body',
  'municipality',
  'other_private_legal_person',
];

export interface NotificationPayload {
  taxpayer: {
    kind: 'organization';
    name: string;
    legalForm: LegalForm | null;
    taxNumber: string | null;
    taxState: string | null;
    vatId: string | null;
    wIdNr: string | null;
    address: { street: string; zip: string; city: string; country: string };
  };
  establishment: {
    key: string;
    kind: 'organization' | 'venue';
    name: string | null;
    street: string;
    zip: string;
    city: string;
    decommissionedOn: string | null;
  };
  systems: {
    kind: 'pc' | 'tablet' | 'register';
    software: string;
    softwareVersion: string | null;
    serialNumber: string;
    manufacturer: string;
    model: string;
    acquiredOn: string;
    commissionedOn: string | null;
    decommissionedOn: string | null;
    decommissionReason: string | null;
    tse: {
      serialNumber: string;
      kind: 'cloud';
      commissionedOn: string | null;
      certificationId: string | null;
      certificateExpiresOn: string | null;
    } | null;
  }[];
}

export interface ProviderNotice {
  id: string;
  version: string;
  title: string;
  format: 'markdown';
  body: string;
  bodySha256: string;
  requiresAcknowledgement: boolean;
  url: string | null;
  acknowledged: boolean;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
}

export interface NotificationIssue {
  severity: 'error' | 'hint';
  code: string;
  field: string;
  message: string;
}

export type NotificationStatus =
  'pending' | 'blocked' | 'submitting' | 'submitted' | 'failed' | 'superseded';

export interface TaxOfficeNotificationEntry {
  id: string;
  establishmentKey: string;
  establishmentName: string | null;
  establishmentAddress: string;
  kind: 'registration' | 'change' | 'deregistration';
  status: NotificationStatus;
  blockedReason: string | null;
  reasons: string[];
  dueAt: string;
  attempts: number;
  nextAttemptAt: string | null;
  lastError: { code: string | null; message: string | null; at: string | null } | null;
  issues: NotificationIssue[];
  provider: string | null;
  providerReference: string | null;
  testMode: boolean | null;
  submittedAt: string | null;
  taxOffice: { number: string; name: string | null; test: boolean } | null;
  receiptAvailable: boolean;
  payload: NotificationPayload;
  createdAt: string;
}

export interface PlannedNotification {
  establishmentKey: string;
  kind: 'organization' | 'venue';
  name: string | null;
  address: string;
  decommissioned: boolean;
  upToDate: boolean;
  payload: NotificationPayload;
}

export interface TaxOfficeNotificationsOverview {
  mode: 'automatic' | 'manual';
  available: boolean;
  testMode: boolean;
  provider: string | null;
  mandate: 'none' | 'granted' | 'revoked';
  legalForm: LegalForm | null;
  missing: string[];
  notices: ProviderNotice[];
  noticesAcknowledged: boolean;
  planned: PlannedNotification[];
  notifications: TaxOfficeNotificationEntry[];
  policy: {
    notifyTseChange: boolean;
    venueEstablishments: boolean;
    venueLifecycle: 'after_last_event' | 'keep';
    deadlineMonths: number;
  };
}

export interface ValidationResult {
  items: {
    establishmentKey: string;
    valid: boolean;
    issues: NotificationIssue[];
    derived?: { taxOffice?: { number: string; name: string | null; test: boolean } | null };
    error?: { code: string; message: string };
  }[];
}

export interface AdminTaxOfficeNotifications {
  enabled: boolean;
  plugin: { name: string; ready: boolean; testMode?: boolean } | null;
  items: (TaxOfficeNotificationEntry & {
    organizationId: string;
    organizationName: string | null;
    overdue: boolean;
  })[];
}

/** `GET /organizations/:id/tax-office-notifications/attention` (Dashboard-Hinweis). */
export interface KassenmeldungAttention {
  /** Mitteilungen, die auf Angaben des Vereins warten. */
  waiting: number;
  /** `legalName`, `street`, `zip`, `city`, `taxNumber`, `taxState`, `legalForm`, `notices`. */
  missing: string[];
  dueAt: string | null;
  /** Seite zum Nachtragen (`/legal/kassenmeldung`). */
  path: string;
}
