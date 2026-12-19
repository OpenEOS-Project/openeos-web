export type SupportMessageDirection = 'inbound' | 'outbound';

export interface SupportMessage {
  id: string;
  direction: SupportMessageDirection;
  body: string;
  senderName: string;
  createdAt: string;
}

/** Organization-facing support thread: own messages + priority flag. */
export interface OrganizationSupportThread {
  prioritySupport: boolean;
  messages: SupportMessage[];
  /**
   * Support runs through the ticket system (Zammad). The chat above is then
   * read-only history. Missing on older API versions = chat.
   */
  ticketing?: boolean;
}

/** Ticket status (Zammad states reduced by the API). */
export type SupportTicketStatus = 'new' | 'open' | 'pending' | 'closed';

/** `pending`: buffered in OpenEOS, not yet in the ticket system. */
export type SupportTicketDelivery = 'pending' | 'delivered' | 'mailed';

export interface SupportTicketSummary {
  id: string;
  number: string | null;
  title: string;
  status: SupportTicketStatus | null;
  delivery: SupportTicketDelivery;
  active: boolean;
  createdAt: string;
  lastActivityAt: string;
  createdByName: string | null;
  own: boolean;
  /**
   * The support team wrote last and the ticket is still new/open — shown as
   * "Answered". Missing on older API versions.
   */
  answered?: boolean;
  /** A support reply the user has not opened yet. Missing on older APIs. */
  unread?: boolean;
}

/** Requests with an unread support reply (badge in the navigation). */
export interface SupportUnread {
  count: number;
  ticketIds: string[];
}

export interface SupportTicketAttachment {
  id: number;
  filename: string;
  size: number | null;
  contentType: string;
}

export interface SupportTicketMessage {
  id: string;
  author: 'customer' | 'support';
  authorName: string | null;
  /** Written by the signed-in user. */
  own: boolean;
  createdAt: string;
  /** Sanitized by the API (strict allowlist). Inline images: `img[data-attachment-id]`. */
  html: string;
  channel: string;
  attachments: SupportTicketAttachment[];
  delivery: SupportTicketDelivery;
}

export interface SupportTicketDetail extends SupportTicketSummary {
  messages: SupportTicketMessage[];
  historyUnavailable: boolean;
}

export interface SupportTicketList {
  ticketing: boolean;
  prioritySupport: boolean;
  scope: 'organization' | 'own';
  tickets: SupportTicketSummary[];
  legacyChat: { messageCount: number; lastMessageAt: string | null } | null;
}

export interface CreateSupportTicketInput {
  subject?: string;
  body: string;
  pageUrl?: string;
  appVersion?: string;
  /** Up to 3 files (see lib/support-attachments.ts); sent as multipart. */
  files?: File[];
}

export interface ReplySupportTicketInput {
  body: string;
  files?: File[];
}

/** Super-admin view of the ticket mapping. */
export interface AdminSupportTicket {
  id: string;
  organizationId: string | null;
  organizationName: string | null;
  source: 'app' | 'website';
  title: string;
  customerEmail: string;
  number: string | null;
  deliveryStatus: 'pending' | 'delivered' | 'mailed' | 'failed';
  status: SupportTicketStatus | null;
  createdAt: string;
  lastActivityAt: string;
  zammadUrl: string | null;
}

export interface AdminSupportTickets {
  ticketing: boolean;
  agentUrl: string | null;
  outbox: { pending: number; undelivered: number };
  tickets: AdminSupportTicket[];
}

/** Row in the super-admin support inbox thread list. */
export interface AdminSupportThread {
  organizationId: string;
  organizationName: string;
  prioritySupport: boolean;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  unreadCount: number;
}

/**
 * Notfall-Support am Veranstaltungstag (AGB 18.2). Die API liefert die
 * Rufnummer nur Mitgliedern bzw. Kassen einer Organisation mit gebuchter,
 * noch nicht beendeter Veranstaltung und nur, wenn der Betreiber eine
 * hinterlegt hat — sonst `phone: null`.
 */
export interface EmergencySupportInfo {
  phone: string | null;
  /** `tel:+49…` für den Link. */
  telUri: string | null;
  /** Veranstaltungen, für die der Notfall-Support gerade gilt. */
  eventIds: string[];
}
