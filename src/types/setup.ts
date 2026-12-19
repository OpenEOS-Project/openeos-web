export type DeploymentMode = 'saas' | 'selfhosted';

/**
 * Betriebsart dieser Installation.
 *
 * Kommt vom Server und nicht aus dem Build: dasselbe Image laeuft gehostet
 * wie eigenstaendig, und was die Oberflaeche zeigt, haengt am Zielsystem —
 * nicht daran, wo gebaut wurde.
 */
export interface DeploymentInfo {
  mode: DeploymentMode;
  /** Kostenpflichtige Freischaltung von Veranstaltungen aktiv? */
  billingEnabled: boolean;
  /** Duerfen mehrere Organisationen nebeneinander existieren? */
  multiTenant: boolean;
  /**
   * Nur eigene Installation: der Betreiber hat Bargeld ohne TSE mit
   * `ALLOW_CASH_WITHOUT_TSE=true` freigegeben (§ 146a AO). Fehlt bei
   * aelteren Servern.
   */
  allowCashWithoutTse?: boolean;
  /** Dauerbetrieb (Veranstaltung ohne Ende) möglich — nur eigene Installation; fehlt bei älteren Servern. */
  permanentEvents?: boolean;
  /** Tageswechsel der Geschäftstage (`BUSINESS_DAY_START_HOUR`, Standard 6). */
  businessDayStartHour?: number;
  /**
   * Mailversand eingerichtet (`EMAIL_ENABLED`)? `false`: Anmeldelink und
   * „Passwort vergessen?“ ausblenden. Fehlt bei älteren Servern (dann: ja).
   */
  emailEnabled?: boolean;
  /** Standard-Schranken dieser Installation (0 = unbegrenzt); fehlt bei aelteren Servern. */
  limits?: {
    organizationsPerUser: number;
    membersPerOrganization: number;
    /** Bedienungen je Organisation (Standard 200). */
    waitersPerOrganization?: number;
  };
}

export interface SetupStatus {
  required: boolean;
  reason?: string;
  /** Die Einrichtung verlangt den Einrichtungscode aus dem Protokoll der API. */
  tokenRequired?: boolean;
  deployment?: DeploymentInfo;
}

export type SetupMode = 'single' | 'multi';

export interface SetupDataBase {
  mode: SetupMode;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

export interface SingleModeSetupData extends SetupDataBase {
  mode: 'single';
  organizationName: string;
}

export interface MultiModeSetupData extends SetupDataBase {
  mode: 'multi';
}

export type CompleteSetupData = SingleModeSetupData | MultiModeSetupData;

export interface SetupResponseUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isSuperAdmin: boolean;
}

export interface SetupResponseOrganization {
  id: string;
  name: string;
  slug: string;
}

export interface SetupResponse {
  message: string;
  mode: SetupMode;
  user: SetupResponseUser;
  organization?: SetupResponseOrganization;
}
