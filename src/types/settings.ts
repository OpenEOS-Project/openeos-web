// User Preferences
export type ThemePreference = 'light' | 'dark' | 'system';
export type LocalePreference = 'de' | 'en';

/**
 * Erinnerungen zu Veranstaltungen per E-Mail, je Mail ein Schalter (nur
 * Admins bekommen sie). Fehlt ein Wert, ist die Mail an.
 */
export interface EventReminderPreferences {
  weekBefore?: boolean;
  dayBefore?: boolean;
  afterEvent?: boolean;
  /** „Noch nicht freigeschaltet“ – nur mit Abrechnung. */
  notBooked?: boolean;
}

export interface NotificationPreferences {
  /** @deprecated Früherer Hauptschalter, steckt jetzt in `reminders`. */
  email?: boolean;
  /** @deprecated Ohne Wirkung, wird nicht mehr angezeigt. */
  push?: boolean;
  /** @deprecated Steckt jetzt in `reminders`. */
  eventReminders?: boolean;
  reminders?: EventReminderPreferences;
}

export interface DashboardPreferences {
  /** Ordered list of enabled dashboard widget ids */
  widgets: string[];
  /**
   * Kachelgrößen im 12-Spalten-Raster. Die Reihenfolge steht in
   * `widgets`, die Größe hier — je ein Ort pro Belang. Fehlt ein
   * Eintrag, gilt die Standardgröße des Widget-Typs.
   */
  sizes?: DashboardWidgetSize[];
}

/** Größe einer Kachel: Spalten- und Zeilenspanne im Raster. */
export interface DashboardWidgetSize {
  id: string;
  /** Breite in Rasterspalten, 1–12 */
  w: number;
  /** Höhe in Rasterzeilen, 1–6 */
  h: number;
}

/**
 * Was der Nutzer beim Einstieg schon gesehen hat.
 *
 * Der Fortschritt der Einrichtung steht bewusst nicht hier — der wird
 * aus den echten Daten abgeleitet (siehe useOnboardingStatus). Hier
 * steht nur, was sich sonst nirgends ablesen ließe.
 */
export interface OnboardingPreferences {
  /** Version der zuletzt abgeschlossenen Tour. */
  tourVersion?: number;
  tourCompletedAt?: string;
  quickStartHidden?: boolean;
  /** Datum des neuesten gesehenen Changelog-Eintrags (JJJJ-MM-TT). */
  lastSeenChangelog?: string;
}

export interface UserPreferences {
  theme: ThemePreference;
  locale: LocalePreference;
  notifications: NotificationPreferences;
  dashboard?: DashboardPreferences;
  onboarding?: OnboardingPreferences;
}

// 2FA Types
export type TwoFactorMethod = 'totp' | 'email';

export interface TwoFactorStatus {
  enabled: boolean;
  method: TwoFactorMethod | null;
  hasRecoveryCodes: boolean;
}

export interface TotpSetupResult {
  secret: string;
  qrCodeDataUrl: string;
  manualEntryKey: string;
}

export interface RecoveryCodesResult {
  recoveryCodes: string[];
}

export interface TrustedDevice {
  id: string;
  deviceName: string;
  lastUsedAt: Date;
  createdAt: Date;
}

// Session Types
export interface UserSession {
  id: string;
  deviceInfo: string;
  ipAddress: string;
  lastActiveAt: Date;
  createdAt: Date;
  isCurrent: boolean;
}

// Organization Settings
export interface OrganizationBrandingSettings {
  primaryColor?: string;
  secondaryColor?: string;
  receiptLogo?: string;
}

export interface OrganizationNotificationSettings {
  emailOrderConfirmation: boolean;
  emailDailySummary: boolean;
  pushNewOrders: boolean;
}

export interface OrganizationDefaultSettings {
  defaultTaxRate: number;
  defaultPrinterId?: string;
  requirePinForRefunds: boolean;
}

export interface OrganizationSettings {
  branding: OrganizationBrandingSettings;
  notifications: OrganizationNotificationSettings;
  defaults: OrganizationDefaultSettings;
}

// DTO Types for API calls
export interface UpdateProfileDto {
  firstName?: string;
  lastName?: string;
}

export interface ChangePasswordDto {
  /** Nur bei Konten mit Passwort (`User.hasPassword`). */
  currentPassword?: string;
  newPassword: string;
}

export interface ChangeEmailDto {
  newEmail: string;
  /** Nur bei Konten mit Passwort (`User.hasPassword`). */
  password?: string;
}

export interface VerifyEmailChangeDto {
  token: string;
}

export interface UpdatePreferencesDto {
  theme?: ThemePreference;
  locale?: LocalePreference;
  notifications?: { reminders?: Partial<EventReminderPreferences> };
  dashboard?: DashboardPreferences;
  onboarding?: OnboardingPreferences;
}

export interface VerifyTotpSetupDto {
  token: string;
}

export interface VerifyEmailOtpSetupDto {
  code: string;
}

export interface Verify2FADto {
  code: string;
  trustDevice?: boolean;
  /** Nur für die Liste der vertrauten Geräte. */
  deviceName?: string;
  browser?: string;
  os?: string;
}

export interface Disable2FADto {
  password: string;
}
