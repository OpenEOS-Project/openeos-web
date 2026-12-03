/** Zuschriften, die über die Website eingehen. */
export type ContactRequestKind = 'demo' | 'contact' | 'feedback' | 'feature';

export interface ContactRequest {
  id: string;
  createdAt: string;
  type: ContactRequestKind;
  name: string;
  email: string;
  organization: string | null;
  message: string;
  /** Wann die Benachrichtigung rausging — null heißt: niemand wurde informiert. */
  notifiedAt: string | null;
  handledAt: string | null;
  /** Ticket im Ticketsystem (nur mit Zammad; ältere API: fehlt). */
  ticket?: {
    number: string | null;
    deliveryStatus: 'pending' | 'delivered' | 'mailed' | 'failed';
    zammadUrl: string | null;
  } | null;
}
