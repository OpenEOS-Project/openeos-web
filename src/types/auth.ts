import type { Organization } from './organization';

// Matches backend OrganizationRole enum
export type OrganizationRole = 'admin' | 'member';

export interface OrganizationPermissions {
  products?: boolean;
  events?: boolean;
  devices?: boolean;
  members?: boolean;
  shiftPlans?: boolean;
  discounts?: boolean;
  pfand?: boolean;
  reports?: boolean;
  inventory?: boolean;
  /** Bestellungen stornieren und erstatten (Kasse per PIN, Verwaltung). */
  orders?: boolean;
  /** Bedienungen (Kassenprofile mit PIN) verwalten. */
  waiters?: boolean;
}

export interface UserOrganization {
  id: string;
  userId: string;
  organizationId: string;
  role: OrganizationRole;
  permissions: OrganizationPermissions;
  hasPin?: boolean;
  createdAt: string;
  updatedAt: string;
  user?: User;
  organization?: Organization;
}

/** Body fuer POST /organizations/:id/members. Die Kontofelder legen in einer
 *  eigenstaendigen Installation ein neues Konto mit Startpasswort an. */
export interface AddMemberData {
  email: string;
  role: OrganizationRole;
  permissions?: OrganizationPermissions;
  firstName?: string;
  lastName?: string;
  password?: string;
}

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  isActive: boolean;
  isSuperAdmin: boolean;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** Abonnierte Newsletter-Themen (nur in der Admin-Ansicht). */
  newsletterTopics?: import('@/lib/newsletter').NewsletterTopic[];
  userOrganizations: UserOrganization[];
  /**
   * Konto hat ein Passwort. false: Anmeldung nur per Anmeldelink — Passwort
   * und E-Mail-Adresse ändern dann ohne aktuelles Passwort. Fehlt bei
   * älteren API-Versionen; dann gilt es als vorhanden.
   */
  hasPassword?: boolean;
  /** Das Passwort der Registrierung wurde beim ersten Anmeldelink verworfen: Hinweis zeigen. */
  passwordHint?: boolean;
  /** Neue Adresse, deren Bestätigung noch aussteht. */
  pendingEmail?: string | null;
  /** Nur in GET /auth/me: wirksame Höchstzahl an Organisationen (0 = unbegrenzt). */
  organizationLimit?: number;
  /** Nur in GET /auth/me: Mitgliedschaften des Benutzers, egal welche Rolle. */
  organizationCount?: number;
  /**
   * In GET /auth/me und in den Antworten der Anmeldung (Passwort,
   * Anmeldelink, zweiter Faktor): Admin einer Organisation, der die gültigen
   * AGB und den AVV noch nicht angenommen hat (Hinweisfenster im Dashboard).
   */
  legalReacceptanceRequired?: boolean;
  /**
   * Geplante Kontolöschung: Das Konto wird mit den Organisationen, deren
   * einziges Mitglied der Benutzer war, an diesem Tag endgültig gelöscht.
   * Bis dahin nur anmelden und exportieren.
   */
  deletionDueAt?: string | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken?: string;
}

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface RegisterData {
  email: string;
  /** Leer lassen für ein Konto, das nur Anmeldelinks nutzt. */
  password?: string;
  firstName: string;
  lastName: string;
  organizationName?: string;
  /** Pflicht: Land der Organisation (ISO 3166-1 alpha-2). */
  country: string;
  /** Alt: Einwilligung in alle Newsletter-Themen (eine Checkbox). */
  newsletterOptIn?: boolean;
  /** Angehakte Newsletter-Themen; leer bzw. fehlend = keine Einwilligung. */
  newsletterTopics?: import('@/lib/newsletter').NewsletterTopic[];
  /** Code eines Aktionslinks; ungültige ignoriert die API. */
  promoCode?: string;
  /** Bot-Falle: Wert des unsichtbaren Felds, bei Menschen immer leer. */
  remark?: string;
  /** Millisekunden vom Öffnen des Formulars bis zum Absenden. */
  formFillMs?: number;
  /** Pflicht: AGB und Auftragsverarbeitungsvertrag angenommen. */
  acceptTerms: true;
  /** Pflicht: handelt als Unternehmer, juristische Person des öffentlichen Rechts oder e. V. */
  confirmBusiness: true;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
}

// Registration no longer logs the user in — the account must verify its email first.
// The answer is the same whether or not the address already has an account.
export interface RegisterResponse {
  requiresEmailVerification: boolean;
  /** Without a password a login link was requested instead of a confirmation. */
  magicLinkSent?: boolean;
  message: string;
}

export interface TwoFactorRequiredResponse {
  twoFactorRequired: true;
  twoFactorMethod: 'totp' | 'email';
  twoFactorToken: string;
}

export type LoginResponse = AuthResponse | TwoFactorRequiredResponse;

export function isTwoFactorRequired(
  response: LoginResponse
): response is TwoFactorRequiredResponse {
  return 'twoFactorRequired' in response && response.twoFactorRequired === true;
}

export interface PendingInvitation {
  id: string;
  organizationId: string;
  email: string;
  role: OrganizationRole;
  permissions?: OrganizationPermissions;
  token: string;
  expiresAt: string;
  createdAt: string;
  organization?: Organization;
}
