import {
  ApiException,
  type ApiError,
  type ApiErrorDetail,
  type ApiErrorParams,
  type ApiResponse,
} from '@/types/api';
import { getApiUrl } from '@/lib/runtime-config';
import type { PublicLegalInfo } from '@/lib/legal';

/* Frueher zwei Modul-Konstanten aus NEXT_PUBLIC_API_URL. Die wurden beim
   Build festgeschrieben, womit das veroeffentlichte Image immer auf die
   gehostete API zeigte. Jetzt eine Funktion, die den zur Laufzeit gesetzten
   Wert liest — siehe lib/runtime-config.ts. */
const API_URL = getApiUrl();
// Device token stays in localStorage: it identifies a paired, already-trusted
// physical device (kiosk/POS terminal), not a user session, mirroring how
// the printer-agent and TV apps hold their own device tokens on disk. The
// user access token used to live here too but is no longer persisted at
// all — see setAccessToken() below.
const DEVICE_TOKEN_STORAGE_KEY = 'openeos-device-token';

interface RequestOptions extends RequestInit {
  skipAuth?: boolean;
  useDeviceAuth?: boolean; // Use device token instead of user token
}

/**
 * Builds the ApiException for a failed response. Handles:
 * 1. { error: { code, reason?, message, params?, details? } } - OpenEOS API
 * 2. { code, message } - direct format
 * 3. { statusCode, message, error } - NestJS default format
 * Also used by the upload/download helpers that call fetch directly.
 */
export async function apiExceptionFromResponse(response: Response): Promise<ApiException> {
  const errorBody = await response.json().catch(() => null);

  let code = 'UNKNOWN_ERROR';
  let message = 'An unknown error occurred';
  let details: ApiErrorDetail[] | undefined;
  let reason: string | undefined;
  let params: ApiErrorParams | undefined;

  if (errorBody) {
    if (errorBody.error?.code) {
      code = errorBody.error.code;
      message = errorBody.error.message || message;
      details = errorBody.error.details;
      reason = errorBody.error.reason;
      params = errorBody.error.params;
    } else if (errorBody.code) {
      code = errorBody.code;
      message = errorBody.message || message;
      details = errorBody.details;
    } else if (errorBody.message) {
      message = errorBody.message;
      code = errorBody.error || 'VALIDATION_ERROR';
    }
  }

  return new ApiException(code, message, response.status, details, reason, params);
}

/** Dateiname aus `Content-Disposition` (`filename="…"` oder `filename*=UTF-8''…`). */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch {
      // fällt auf filename= zurück
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1].trim() : null;
}

/**
 * Datei-Download mit dem Zugangstoken (fetch → Blob), wie der TSE-Export.
 * Liefert Dateiname und Prüfsumme aus den Kopfzeilen, soweit die API sie
 * per CORS freigibt.
 */
async function authorizedDownload(path: string): Promise<import('@/types/dsfinvk').DownloadedFile> {
  const res = await apiClient.authorizedFetch(path);
  if (!res.ok) throw await apiExceptionFromResponse(res);
  return {
    blob: await res.blob(),
    filename: filenameFromDisposition(res.headers.get('Content-Disposition')),
    sha256: res.headers.get('X-Checksum-SHA256'),
  };
}

/** Fehler, die die Kopplung des Geräts betreffen (Token weg, gesperrt). */
const DEVICE_PAIRING_REASONS = new Set([
  'DEVICE_TOKEN_MISSING',
  'DEVICE_TOKEN_INVALID',
  'DEVICE_NOT_VERIFIED',
]);

/** Bedienungs-Sitzung fehlt oder ist abgelaufen → PIN-Bildschirm. */
const WAITER_SESSION_REASONS = new Set(['WAITER_SESSION_REQUIRED', 'WAITER_SESSION_EXPIRED']);

class ApiClient {
  private accessToken: string | null = null;
  private deviceToken: string | null = null;
  /**
   * Token der Bedienungs-Sitzung an der Kasse (Header `X-Waiter-Session`).
   * Nur im Speicher: Neuladen verlangt die PIN erneut.
   */
  private waiterSessionToken: string | null = null;
  private waiterSessionLost: ((reason: string) => void) | null = null;
  private initialized = false;
  private isRefreshing = false;
  private refreshPromise: Promise<boolean> | null = null;

  constructor() {
    // Initialize token from localStorage on client side
    if (typeof window !== 'undefined') {
      this.initializeToken();
    }
  }

  private initializeToken() {
    if (this.initialized) return;
    this.initialized = true;

    try {
      const storedDeviceToken = localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY);
      if (storedDeviceToken) {
        this.deviceToken = storedDeviceToken;
      }
    } catch {
      // localStorage not available
    }
    // No localStorage read for the access token: it's kept in memory only
    // (see setAccessToken()) and reset on every full page load/reload. That's
    // fine — the API now also accepts the httpOnly `accessToken` cookie set
    // by the backend, so authenticated requests still succeed via
    // credentials: 'include' even before this.accessToken is repopulated,
    // and the 401 -> refreshAccessToken() retry path below repopulates it.
  }

  // Kept in memory only, never written to localStorage: an httpOnly cookie
  // (set by the backend on login/refresh) is the source of truth for
  // authenticating requests, so nothing readable by an injected script needs
  // to hold the token. This is only a fast path to avoid depending on the
  // browser having sent the cookie yet.
  setAccessToken(token: string | null) {
    this.accessToken = token;
  }

  getAccessToken() {
    // Ensure token is initialized
    if (typeof window !== 'undefined' && !this.initialized) {
      this.initializeToken();
    }
    return this.accessToken;
  }

  clearAccessToken() {
    this.accessToken = null;
  }

  // Device token methods
  setDeviceToken(token: string | null) {
    this.deviceToken = token;

    if (typeof window !== 'undefined') {
      try {
        if (token) {
          localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, token);
        } else {
          localStorage.removeItem(DEVICE_TOKEN_STORAGE_KEY);
        }
      } catch {
        // localStorage not available
      }
    }
  }

  setWaiterSessionToken(token: string | null) {
    this.waiterSessionToken = token;
  }

  getWaiterSessionToken() {
    return this.waiterSessionToken;
  }

  /** Die Kasse meldet sich hier an, um bei abgelaufener Sitzung zu sperren. */
  onWaiterSessionLost(handler: ((reason: string) => void) | null) {
    this.waiterSessionLost = handler;
  }

  getDeviceToken() {
    if (typeof window !== 'undefined' && !this.initialized) {
      this.initializeToken();
    }
    return this.deviceToken;
  }

  clearDeviceToken() {
    this.deviceToken = null;

    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(DEVICE_TOKEN_STORAGE_KEY);
      } catch {
        // localStorage not available
      }
    }
  }

  // Attempt to refresh the access token
  private async refreshAccessToken(): Promise<boolean> {
    // If already refreshing, wait for that to complete
    if (this.isRefreshing && this.refreshPromise) {
      return this.refreshPromise;
    }

    this.isRefreshing = true;
    this.refreshPromise = (async () => {
      try {
        const response = await fetch(`${API_URL}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include', // Important: send cookies with the request
        });

        if (!response.ok) {
          return false;
        }

        const data = await response.json();
        if (data?.data?.accessToken) {
          this.setAccessToken(data.data.accessToken);
          return true;
        }
        return false;
      } catch {
        return false;
      } finally {
        this.isRefreshing = false;
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  /**
   * fetch für Uploads und Datei-Downloads (FormData, Blob), die nicht über
   * request() laufen: Token nur, wenn vorhanden (sonst trägt das httpOnly-
   * Cookie die Anmeldung), Cookies immer mitsenden und bei 401 einmal das
   * Token erneuern und wiederholen. `path` ist relativ zu API_URL.
   */
  async authorizedFetch(path: string, init: RequestInit = {}, isRetry = false): Promise<Response> {
    const token = this.getAccessToken();
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(`${API_URL}${path}`, { ...init, headers, credentials: 'include' });
    if (response.status === 401 && !isRetry && (await this.refreshAccessToken())) {
      return this.authorizedFetch(path, init, true);
    }
    return response;
  }

  private async request<T>(endpoint: string, options: RequestOptions = {}, isRetry = false): Promise<T> {
    const { skipAuth = false, useDeviceAuth = false, ...fetchOptions } = options;

    // Ensure token is initialized before making request
    if (typeof window !== 'undefined' && !this.initialized) {
      this.initializeToken();
    }

    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      ...(fetchOptions.headers || {}),
    };

    if (!skipAuth) {
      if (useDeviceAuth && this.deviceToken) {
        (headers as Record<string, string>)['X-Device-Token'] = this.deviceToken;
        if (this.waiterSessionToken) {
          (headers as Record<string, string>)['X-Waiter-Session'] = this.waiterSessionToken;
        }
      } else if (this.accessToken) {
        (headers as Record<string, string>)['Authorization'] = `Bearer ${this.accessToken}`;
      }
    }

    const response = await fetch(`${API_URL}${endpoint}`, {
      ...fetchOptions,
      headers,
      credentials: 'include',
    });

    if (!response.ok) {
      // Handle 401 Unauthorized
      if (useDeviceAuth && response.status === 403 && this.waiterSessionLost) {
        const exception = await apiExceptionFromResponse(response);
        if (exception.reason && WAITER_SESSION_REASONS.has(exception.reason)) {
          this.waiterSessionToken = null;
          this.waiterSessionLost(exception.reason);
        }
        throw exception;
      }
      if (response.status === 401 && !skipAuth) {
        if (useDeviceAuth) {
          const exception = await apiExceptionFromResponse(response);
          /* Nur ein ungueltiger Geraete-Token loest die Kopplung. Andere
             401 (z. B. eine falsche PIN einer aelteren API) lassen das
             Geraet gekoppelt. */
          if (!exception.reason || DEVICE_PAIRING_REASONS.has(exception.reason)) {
            this.clearDeviceToken();
            if (typeof window !== 'undefined') {
              /* Die Kopplung liegt seit der Umstellung auf den Zahlencode
                 unter /device/pair; /device/register war der alte Weg mit
                 dem Kuerzel der Organisation. */
              window.location.href = '/device/pair?grund=entfernt';
            }
          }
          throw exception;
        } else if (!isRetry) {
          // For user auth, try to refresh the token first
          const refreshed = await this.refreshAccessToken();
          if (refreshed) {
            // Retry the original request with the new token
            return this.request<T>(endpoint, options, true);
          }
          // Refresh failed, redirect to login
          this.clearAccessToken();
          if (typeof window !== 'undefined') {
            window.location.href = '/login';
          }
        } else {
          // Already retried, redirect to login
          this.clearAccessToken();
          if (typeof window !== 'undefined') {
            window.location.href = '/login';
          }
        }
      }

      throw await apiExceptionFromResponse(response);
    }

    // Handle 204 No Content
    if (response.status === 204) {
      return undefined as T;
    }

    return response.json();
  }

  async get<T>(endpoint: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'GET' });
  }

  async post<T>(endpoint: string, data?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async patch<T>(endpoint: string, data?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'PATCH',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async put<T>(endpoint: string, data?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async delete<T>(endpoint: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'DELETE' });
  }
}

export const apiClient = new ApiClient();

// Auth API
export const authApi = {
  login: (credentials: { email: string; password: string }) =>
    apiClient.post<ApiResponse<import('@/types/auth').LoginResponse>>('/auth/login', credentials, {
      skipAuth: true,
    }),

  register: (data: import('@/types/auth').RegisterData) =>
    apiClient.post<ApiResponse<import('@/types/auth').RegisterResponse>>('/auth/register', data, {
      skipAuth: true,
    }),

  logout: () => apiClient.post('/auth/logout'),

  /** Hinweis „Bitte lege ein neues Passwort fest“ nicht mehr zeigen. */
  dismissPasswordHint: () => apiClient.post('/auth/password-hint/dismiss'),

  refresh: () =>
    apiClient.post<ApiResponse<{ accessToken: string }>>('/auth/refresh', undefined, {
      skipAuth: true,
    }),

  me: () => apiClient.get<ApiResponse<{ user: import('@/types/auth').User }>>('/auth/me'),

  /**
   * Wie `me()`, aber ohne die automatische 401-Behandlung: Das Cookie wird
   * dank `credentials: 'include'` trotzdem mitgeschickt, ein fehlgeschlagener
   * Aufruf wirft aber nur, statt hart auf /login umzuleiten. Für den
   * Sitzungs-Wiederaufbau beim Seitenstart — dort wäre der Redirect eine
   * Endlosschleife, weil die Login-Seite selbst wieder prüfen würde.
   */
  meSilent: () =>
    apiClient.get<ApiResponse<{ user: import('@/types/auth').User }>>('/auth/me', {
      skipAuth: true,
    }),

  myInvitations: () =>
    apiClient.get<ApiResponse<import('@/types/auth').PendingInvitation[]>>('/auth/me/invitations'),

  getInvitationByToken: (token: string) =>
    apiClient.get<ApiResponse<{ email: string; organizationName: string; role: string; expiresAt: string }>>(
      `/invitations/${token}`,
      { skipAuth: true },
    ),

  acceptInvitation: (token: string) =>
    apiClient.post<ApiResponse<import('@/types/auth').UserOrganization>>(`/invitations/${token}/accept`),

  declineInvitation: (token: string) =>
    apiClient.post<{ message: string }>(`/invitations/${token}/decline`),

  forgotPassword: (email: string) =>
    apiClient.post('/auth/forgot-password', { email }, { skipAuth: true }),

  /** Anmeldelink anfordern. Antwortet immer gleich, auch ohne Konto. */
  requestMagicLink: (email: string) =>
    apiClient.post('/auth/magic-link/request', { email }, { skipAuth: true }),

  verifyMagicLink: (token: string) =>
    apiClient.post<ApiResponse<import('@/types/auth').LoginResponse>>(
      '/auth/magic-link/verify',
      { token },
      { skipAuth: true },
    ),

  resetPassword: (token: string, password: string) =>
    apiClient.post('/auth/reset-password', { token, password }, { skipAuth: true }),

  verifyEmail: (token: string) =>
    apiClient.post('/auth/verify-email', { token }, { skipAuth: true }),

  resendVerification: (email: string) =>
    apiClient.post('/auth/resend-verification', { email }, { skipAuth: true }),
};

// Organizations API
export const organizationsApi = {
  list: () =>
    apiClient.get<ApiResponse<import('@/types/organization').Organization[]>>('/organizations'),

  get: (id: string) =>
    apiClient.get<ApiResponse<import('@/types/organization').Organization>>(`/organizations/${id}`),

  create: (data: import('@/types/organization').CreateOrganizationData) =>
    apiClient.post<ApiResponse<import('@/types/organization').Organization>>('/organizations', data),

  update: (id: string, data: import('@/types/organization').UpdateOrganizationData) =>
    apiClient.patch<ApiResponse<import('@/types/organization').Organization>>(`/organizations/${id}`, data),

  delete: (id: string) =>
    apiClient.delete(`/organizations/${id}`),

  /**
   * Steuerstatus wechseln (Admins): erst Kassenabschluss, dann
   * Kleinunternehmer ↔ umsatzsteuerpflichtig. Mit TSE-Vorgängen der einzige
   * Weg (PATCH antwortet 409 VAT_STATUS_CHANGE_REQUIRES_CLOSING).
   */
  changeVatStatus: (id: string, vatExempt: boolean) =>
    apiClient.post<ApiResponse<import('@/types/organization').VatStatusChangeResult>>(
      `/organizations/${id}/vat-status`,
      { vatExempt },
    ),

  /** „Löschung abbrechen“ (Admins, bis zur endgültigen Löschung). */
  restore: (id: string) =>
    apiClient.post<ApiResponse<import('@/types/organization').Organization>>(`/organizations/${id}/restore`),

  // Integration ein-/ausschalten; Antwort ist die aktualisierte Organisation.
  setIntegrationEnabled: (
    id: string,
    integrationId: import('@/types/organization').IntegrationId,
    enabled: boolean,
  ) =>
    apiClient.patch<ApiResponse<import('@/types/organization').Organization>>(
      `/organizations/${id}/integrations/${integrationId}`,
      { enabled },
    ),

  /** Betriebsart mit Optionen und Verlauf (Mitglieder). */
  getOperatingMode: (id: string) =>
    apiClient.get<ApiResponse<import('@/types/organization').OperatingModeState>>(
      `/organizations/${id}/operating-mode`,
    ),

  /** Betriebsart wechseln (Admins); die Kassen stellen sich per Socket um. */
  setOperatingMode: (id: string, operatingMode: import('@/lib/operating-mode').OperatingMode) =>
    apiClient.patch<ApiResponse<import('@/types/organization').OperatingModeState>>(
      `/organizations/${id}/operating-mode`,
      { operatingMode },
    ),

  /**
   * Land einmalig festlegen (Admins, nur solange keins hinterlegt ist).
   * Eigene Installation: der Betreiber (Super-Admin) ändert ein gesetztes
   * Land mit Grund (`reason`, mindestens 5 Zeichen).
   */
  setCountry: (id: string, country: string, reason?: string) =>
    apiClient.patch<ApiResponse<import('@/types/organization').OperatingModeState>>(`/organizations/${id}/country`, {
      country,
      ...(reason ? { reason } : {}),
    }),

  /** Herstellerbescheinigung (Deutschland, „Nur Bons“/„Bargeldlos“) als PDF, mit JWT. */
  operatingModeCertificate: async (id: string): Promise<Blob> => {
    const res = await apiClient.authorizedFetch(`/organizations/${id}/operating-mode/certificate.pdf`);
    if (!res.ok) throw await apiExceptionFromResponse(res);
    return res.blob();
  },

  // Members
  getMembers: (id: string) =>
    apiClient.get<ApiResponse<import('@/types/auth').UserOrganization[]>>(`/organizations/${id}/members`),

  removeMember: (orgId: string, memberId: string) =>
    apiClient.delete(`/organizations/${orgId}/members/${memberId}`),

  updateMember: (orgId: string, userId: string, data: { role?: string; permissions?: import('@/types/auth').OrganizationPermissions }) =>
    apiClient.patch(`/organizations/${orgId}/members/${userId}`, data),

  /* Fuegt ein bestehendes Konto hinzu oder legt es (nur eigenstaendige
     Installation, nur Admins) mit Startpasswort neu an. */
  addMember: (orgId: string, data: import('@/types/auth').AddMemberData) =>
    apiClient.post<ApiResponse<import('@/types/auth').UserOrganization>>(`/organizations/${orgId}/members`, data),

  // Invitations
  createInvitation: (orgId: string, data: { email: string; role: string; permissions?: import('@/types/auth').OrganizationPermissions }) =>
    apiClient.post(`/organizations/${orgId}/invitations`, data),

  getInvitations: (orgId: string) =>
    apiClient.get(`/organizations/${orgId}/invitations`),

  deleteInvitation: (orgId: string, invitationId: string) =>
    apiClient.delete(`/organizations/${orgId}/invitations/${invitationId}`),

  resendInvitation: (orgId: string, invitationId: string) =>
    apiClient.post(`/organizations/${orgId}/invitations/${invitationId}/resend`),

  // Member PIN
  setMemberPin: (orgId: string, userId: string, pin: string) =>
    apiClient.post(`/organizations/${orgId}/members/${userId}/pin`, { pin }),

  removeMemberPin: (orgId: string, userId: string) =>
    apiClient.delete(`/organizations/${orgId}/members/${userId}/pin`),

  // Broadcasts
  broadcast: (orgId: string, data: { message: string; type?: 'info' | 'warning' | 'success' | 'error'; title?: string; duration?: number }) =>
    apiClient.post(`/organizations/${orgId}/broadcast`, data),

  // Logo
  uploadLogo: async (orgId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.authorizedFetch(
      `/organizations/${orgId}/uploads/image?category=organization`,
      { method: 'POST', body: formData },
    );
    if (!response.ok) throw await apiExceptionFromResponse(response);
    const json = (await response.json()) as ApiResponse<{ url: string; filename: string }>;
    const updated = await apiClient.patch<ApiResponse<import('@/types/organization').Organization>>(
      `/organizations/${orgId}`,
      { logoUrl: json.data.url },
    );
    return updated;
  },

  deleteLogo: async (orgId: string, currentLogoUrl: string | null) => {
    if (currentLogoUrl) {
      const filename = currentLogoUrl.split('/').pop();
      if (filename) {
        try {
          await apiClient.authorizedFetch(
            `/organizations/${orgId}/uploads/${encodeURIComponent(filename)}?category=organization`,
            { method: 'DELETE' },
          );
        } catch {
          // Best-effort: even if file deletion fails, clear the URL on the org.
        }
      }
    }
    return apiClient.patch<ApiResponse<import('@/types/organization').Organization>>(
      `/organizations/${orgId}`,
      { logoUrl: null },
    );
  },
};

// Support Chat API (organization member view)
/** Bedienungen verwalten (Admin oder Recht „Bedienungen“). */
export const waitersApi = {
  list: (orgId: string, params?: { eventId?: string; active?: boolean }) => {
    const search = new URLSearchParams();
    if (params?.eventId) search.set('eventId', params.eventId);
    if (params?.active !== undefined) search.set('active', String(params.active));
    const qs = search.toString();
    return apiClient.get<{
      data: import('@/types/waiter').Waiter[];
      meta: import('@/types/waiter').WaiterListMeta;
    }>(`/organizations/${orgId}/waiters${qs ? `?${qs}` : ''}`);
  },
  create: (orgId: string, data: import('@/types/waiter').CreateWaiterData) =>
    apiClient.post<ApiResponse<import('@/types/waiter').WaiterWithPin>>(`/organizations/${orgId}/waiters`, data),
  bulkCreate: (orgId: string, data: import('@/types/waiter').BulkCreateWaitersData) =>
    apiClient.post<ApiResponse<import('@/types/waiter').WaiterWithPin[]>>(
      `/organizations/${orgId}/waiters/bulk`,
      data
    ),
  update: (orgId: string, waiterId: string, data: import('@/types/waiter').UpdateWaiterData) =>
    apiClient.patch<ApiResponse<import('@/types/waiter').Waiter>>(`/organizations/${orgId}/waiters/${waiterId}`, data),
  resetPin: (orgId: string, waiterId: string, pin?: string) =>
    apiClient.post<ApiResponse<{ id: string; pin: string }>>(
      `/organizations/${orgId}/waiters/${waiterId}/pin`,
      pin ? { pin } : {}
    ),
  remove: (orgId: string, waiterId: string) =>
    apiClient.delete<ApiResponse<{ deleted: boolean; anonymized: boolean }>>(
      `/organizations/${orgId}/waiters/${waiterId}`
    ),
  /** Zwischenstand (Kellnerabrechnung). */
  summary: (orgId: string, waiterId: string, eventId?: string) =>
    apiClient.get<ApiResponse<import('@/types/waiter').WaiterSummary>>(
      `/organizations/${orgId}/waiters/${waiterId}/summary${eventId ? `?eventId=${eventId}` : ''}`
    ),
  settle: (orgId: string, waiterId: string, data: import('@/types/waiter').SettleWaiterData) =>
    apiClient.post<ApiResponse<import('@/types/waiter').WaiterSettlement> & { meta?: import('@/types/waiter').SettleMeta }>(
      `/organizations/${orgId}/waiters/${waiterId}/settlements`,
      data
    ),
  /** Live-Kassensturz: Soll jeder Bedienung seit ihrer letzten Abrechnung. */
  liveCashAudit: (orgId: string, eventId?: string) =>
    apiClient.get<ApiResponse<import('@/types/waiter').LiveCashAudit>>(
      `/organizations/${orgId}/waiter-settlements/live${eventId ? `?eventId=${eventId}` : ''}`
    ),
  /** Kartentrinkgeld einer Bedienung: Arbeitnehmer?, offen, Auszahlungen. */
  tipPayouts: (orgId: string, waiterId: string) =>
    apiClient.get<ApiResponse<import('@/types/waiter').TipPayoutStatus>>(
      `/organizations/${orgId}/waiters/${waiterId}/tip-payouts`
    ),
  /** Kartentrinkgeld bar auszahlen (nur Arbeitnehmer). */
  payOutTips: (orgId: string, waiterId: string, data: import('@/types/waiter').TipPayoutData) =>
    apiClient.post<ApiResponse<import('@/types/waiter').TipPayout> & { meta?: { printed: boolean } }>(
      `/organizations/${orgId}/waiters/${waiterId}/tip-payouts`,
      data
    ),
  transferTables: (orgId: string, waiterId: string, toWaiterId: string, eventId?: string) =>
    apiClient.post<ApiResponse<import('@/types/waiter').TransferResult>>(
      `/organizations/${orgId}/waiters/${waiterId}/transfer-tables`,
      { toWaiterId, ...(eventId ? { eventId } : {}) }
    ),
  settlements: (orgId: string, params?: { eventId?: string; waiterId?: string }) => {
    const search = new URLSearchParams();
    if (params?.eventId) search.set('eventId', params.eventId);
    if (params?.waiterId) search.set('waiterId', params.waiterId);
    const qs = search.toString();
    return apiClient.get<ApiResponse<import('@/types/waiter').WaiterSettlement[]>>(
      `/organizations/${orgId}/waiter-settlements${qs ? `?${qs}` : ''}`
    );
  },
  reprintSettlement: (orgId: string, settlementId: string, printerId?: string) =>
    apiClient.post<ApiResponse<{ printed: boolean }>>(
      `/organizations/${orgId}/waiter-settlements/${settlementId}/reprint`,
      printerId ? { printerId } : {}
    ),
  /** Auskunft (Art. 15 DSGVO) als CSV. */
  exportData: (orgId: string, waiterId: string) =>
    authorizedDownload(`/organizations/${orgId}/waiters/${waiterId}/export?format=csv`),
};

/** POST mit Textfeldern und Dateien (Feld `files`) als multipart/form-data. */
async function supportMultipart<T>(
  path: string,
  fields: Record<string, string | undefined>,
  files: File[],
): Promise<ApiResponse<T>> {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) formData.append(key, value);
  }
  for (const file of files) formData.append('files', file, file.name);
  const response = await apiClient.authorizedFetch(path, { method: 'POST', body: formData });
  if (!response.ok) throw await apiExceptionFromResponse(response);
  return (await response.json()) as ApiResponse<T>;
}

export const supportApi = {
  get: (orgId: string) =>
    apiClient.get<ApiResponse<import('@/types/support').OrganizationSupportThread>>(`/organizations/${orgId}/support`),

  sendMessage: (orgId: string, body: string) =>
    apiClient.post<ApiResponse<import('@/types/support').SupportMessage>>(`/organizations/${orgId}/support/messages`, { body }),

  /** Anfragen im Ticketsystem (Admins: alle der Organisation, sonst eigene). */
  tickets: (orgId: string) =>
    apiClient.get<ApiResponse<import('@/types/support').SupportTicketList>>(`/organizations/${orgId}/support/tickets`),

  ticket: (orgId: string, ticketId: string) =>
    apiClient.get<ApiResponse<import('@/types/support').SupportTicketDetail>>(
      `/organizations/${orgId}/support/tickets/${ticketId}`,
    ),

  /**
   * Neue Anfrage. Mit Dateien als multipart (Feld `files`), sonst JSON wie
   * bisher.
   */
  createTicket: async (orgId: string, input: import('@/types/support').CreateSupportTicketInput) => {
    const { files, ...fields } = input;
    if (!files?.length) {
      return apiClient.post<ApiResponse<import('@/types/support').SupportTicketSummary>>(
        `/organizations/${orgId}/support/tickets`,
        fields,
      );
    }
    return supportMultipart<import('@/types/support').SupportTicketSummary>(
      `/organizations/${orgId}/support/tickets`,
      fields,
      files,
    );
  },

  replyToTicket: async (orgId: string, ticketId: string, input: import('@/types/support').ReplySupportTicketInput) => {
    const { files, ...fields } = input;
    if (!files?.length) {
      return apiClient.post<ApiResponse<import('@/types/support').SupportTicketDetail>>(
        `/organizations/${orgId}/support/tickets/${ticketId}/replies`,
        fields,
      );
    }
    return supportMultipart<import('@/types/support').SupportTicketDetail>(
      `/organizations/${orgId}/support/tickets/${ticketId}/replies`,
      fields,
      files,
    );
  },

  /** Anfragen mit ungelesener Antwort des Support-Teams. */
  unread: (orgId: string) =>
    apiClient.get<ApiResponse<import('@/types/support').SupportUnread>>(`/organizations/${orgId}/support/unread`),

  /** Anhang (auch Bilder im Text) mit Zugangstoken als Blob. */
  ticketAttachment: (orgId: string, ticketId: string, articleId: string, attachmentId: number) =>
    authorizedDownload(
      `/organizations/${orgId}/support/tickets/${ticketId}/attachments/${articleId}/${attachmentId}`,
    ),

  /** Notfall-Support (AGB 18.2): Rufnummer nur mit gebuchter Veranstaltung. */
  emergency: (orgId: string) =>
    apiClient.get<ApiResponse<import('@/types/support').EmergencySupportInfo>>(`/organizations/${orgId}/support/emergency`),
};

// Discount Vouchers API (Rabatt-Bons)
export const discountVouchersApi = {
  list: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/discount-voucher').DiscountVoucher[]>>(
      `/organizations/${organizationId}/discount-vouchers`,
    ),

  create: (organizationId: string, data: import('@/types/discount-voucher').CreateDiscountVoucherData) =>
    apiClient.post<ApiResponse<import('@/types/discount-voucher').DiscountVoucher>>(
      `/organizations/${organizationId}/discount-vouchers`,
      data,
    ),

  update: (
    organizationId: string,
    voucherId: string,
    data: import('@/types/discount-voucher').UpdateDiscountVoucherData,
  ) =>
    apiClient.patch<ApiResponse<import('@/types/discount-voucher').DiscountVoucher>>(
      `/organizations/${organizationId}/discount-vouchers/${voucherId}`,
      data,
    ),

  delete: (organizationId: string, voucherId: string) =>
    apiClient.delete(`/organizations/${organizationId}/discount-vouchers/${voucherId}`),
};

// Pfand Types API (deposits)
export const pfandTypesApi = {
  list: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/pfand').PfandType[]>>(
      `/organizations/${organizationId}/pfand-types`,
    ),

  create: (organizationId: string, data: import('@/types/pfand').CreatePfandTypeData) =>
    apiClient.post<ApiResponse<import('@/types/pfand').PfandType>>(
      `/organizations/${organizationId}/pfand-types`,
      data,
    ),

  update: (
    organizationId: string,
    pfandTypeId: string,
    data: import('@/types/pfand').UpdatePfandTypeData,
  ) =>
    apiClient.patch<ApiResponse<import('@/types/pfand').PfandType>>(
      `/organizations/${organizationId}/pfand-types/${pfandTypeId}`,
      data,
    ),

  delete: (organizationId: string, pfandTypeId: string) =>
    apiClient.delete(`/organizations/${organizationId}/pfand-types/${pfandTypeId}`),

  /** Pfand-Altsaldo: vor der Umstellung ohne USt verkauft, noch nicht zurück (Euro). */
  legacyBalance: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/pfand').PfandLegacyBalance>>(
      `/organizations/${organizationId}/pfand-types/legacy-balance`,
    ),
};

// Wertmarken (Markentypen, Bericht, Buchungen)
export const tokensApi = {
  listTypes: (organizationId: string, eventId?: string) =>
    apiClient.get<ApiResponse<import('@/types/token').TokenType[]>>(
      `/organizations/${organizationId}/token-types${eventId ? `?eventId=${eventId}` : ''}`,
    ),

  createType: (organizationId: string, data: import('@/types/token').TokenTypeInput) =>
    apiClient.post<ApiResponse<import('@/types/token').TokenType>>(
      `/organizations/${organizationId}/token-types`,
      data,
    ),

  updateType: (organizationId: string, tokenTypeId: string, data: import('@/types/token').TokenTypeInput) =>
    apiClient.patch<ApiResponse<import('@/types/token').TokenType>>(
      `/organizations/${organizationId}/token-types/${tokenTypeId}`,
      data,
    ),

  deleteType: (organizationId: string, tokenTypeId: string) =>
    apiClient.delete(`/organizations/${organizationId}/token-types/${tokenTypeId}`),

  report: (organizationId: string, params: { eventId?: string; startDate?: string; endDate?: string } = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, v]) => !!v) as [string, string][],
    ).toString();
    return apiClient.get<ApiResponse<import('@/types/token').TokenReport>>(
      `/organizations/${organizationId}/reports/tokens${query ? `?${query}` : ''}`,
    );
  },

  transactions: (
    organizationId: string,
    params: { eventId?: string; kind?: 'sale' | 'buyback'; limit?: number; startDate?: string; endDate?: string } = {},
  ) => {
    const query = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]) => [k, String(v)]),
    ).toString();
    return apiClient.get<ApiResponse<import('@/types/token').TokenTransaction[]>>(
      `/organizations/${organizationId}/token-transactions${query ? `?${query}` : ''}`,
    );
  },
};

// Events API
export const eventsApi = {
  list: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/event').Event[]>>(`/organizations/${organizationId}/events`),

  /** Alle Veranstaltungen (die Liste oben liefert nur die erste Seite). */
  listAll: async (organizationId: string) => {
    const all: import('@/types/event').Event[] = [];
    for (let page = 1; ; page++) {
      const { data } = await apiClient.get<ApiResponse<import('@/types/event').Event[]>>(
        `/organizations/${organizationId}/events?limit=500&page=${page}`
      );
      all.push(...data);
      if (data.length < 500) return all;
    }
  },

  active: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/event').Event | null>>(`/organizations/${organizationId}/events/active`),

  get: (organizationId: string, id: string) =>
    apiClient.get<ApiResponse<import('@/types/event').Event>>(`/organizations/${organizationId}/events/${id}`),

  create: (organizationId: string, data: import('@/types/event').CreateEventData) =>
    apiClient.post<ApiResponse<import('@/types/event').CreatedEvent>>(`/organizations/${organizationId}/events`, data),

  update: (organizationId: string, id: string, data: import('@/types/event').UpdateEventData) =>
    apiClient.patch<ApiResponse<import('@/types/event').Event>>(`/organizations/${organizationId}/events/${id}`, data),

  delete: (organizationId: string, id: string) =>
    apiClient.delete(`/organizations/${organizationId}/events/${id}`),

  activate: (organizationId: string, id: string) =>
    apiClient.post<ApiResponse<import('@/types/event').Event>>(`/organizations/${organizationId}/events/${id}/activate`),

  deactivate: (organizationId: string, id: string) =>
    apiClient.post<ApiResponse<import('@/types/event').Event>>(`/organizations/${organizationId}/events/${id}/deactivate`),

  setTestMode: (organizationId: string, id: string) =>
    apiClient.post<ApiResponse<import('@/types/event').Event>>(`/organizations/${organizationId}/events/${id}/test`),

  /** Was der Zeitraum kosten wird — schon beim Anlegen, vor dem Bezahldialog. */
  previewPrice: (
    organizationId: string,
    start: string,
    end?: string,
    operatingMode?: import('@/lib/operating-mode').OperatingMode,
  ) =>
    apiClient.get<ApiResponse<import('@/types/billing').EventPricePreview>>(
      `/organizations/${organizationId}/event-price-preview?start=${encodeURIComponent(start)}` +
        (end ? `&end=${encodeURIComponent(end)}` : '') +
        (operatingMode ? `&operatingMode=${operatingMode}` : ''),
    ),

  /** Betriebsart der Veranstaltung mit Sperrgrund und Verlauf. */
  getOperatingMode: (organizationId: string, id: string) =>
    apiClient.get<ApiResponse<import('@/types/event').EventOperatingModeState>>(
      `/organizations/${organizationId}/events/${id}/operating-mode`,
    ),

  /** Betriebsart ändern (Admins, nur solange es keine echten Bestellungen gibt). */
  setOperatingMode: (organizationId: string, id: string, operatingMode: import('@/lib/operating-mode').OperatingMode) =>
    apiClient.patch<ApiResponse<import('@/types/event').EventOperatingModeState>>(
      `/organizations/${organizationId}/events/${id}/operating-mode`,
      { operatingMode },
    ),

  // Billing (Kauf auf Rechnung)
  billing: (organizationId: string, id: string) =>
    apiClient.get<ApiResponse<import('@/types/billing').EventBilling>>(
      `/organizations/${organizationId}/events/${id}/billing`
    ),

  orderInvoice: (organizationId: string, id: string, data: import('@/types/billing').OrderInvoiceData) =>
    apiClient.post<ApiResponse<import('@/types/event').Event>>(
      `/organizations/${organizationId}/events/${id}/order-invoice`,
      data
    ),

  createCheckout: (organizationId: string, id: string, data?: { withTse?: boolean }) =>
    apiClient.post<ApiResponse<{ checkoutUrl: string; unlockedWithoutPayment?: boolean }>>(
      `/organizations/${organizationId}/events/${id}/checkout`,
      data ?? {}
    ),

  syncPayment: (organizationId: string, id: string) =>
    apiClient.post<ApiResponse<import('@/types/billing').EventBilling>>(
      `/organizations/${organizationId}/events/${id}/billing/sync`
    ),

  /** Freischaltung kostenlos stornieren — erstattet und schaltet zurück in den Testmodus. */
  cancelUnlock: (organizationId: string, id: string) =>
    apiClient.post<ApiResponse<import('@/types/billing').EventUnlockCancellationResult>>(
      `/organizations/${organizationId}/events/${id}/billing/cancel`
    ),

  copyFrom: (
    organizationId: string,
    targetEventId: string,
    sourceEventId: string,
    data: import('@/types/event').CopyCatalogData
  ) =>
    apiClient.post<ApiResponse<import('@/types/event').CatalogCopyResult>>(
      `/organizations/${organizationId}/events/${targetEventId}/copy-from/${sourceEventId}`,
      data
    ),

  duplicate: (organizationId: string, id: string, data: import('@/types/event').DuplicateEventData) =>
    apiClient.post<ApiResponse<import('@/types/event').DuplicateEventResult>>(
      `/organizations/${organizationId}/events/${id}/duplicate`,
      data
    ),
};

// Demo-Veranstaltung mit Beispieldaten (eine je Organisation)
export const demoEventApi = {
  get: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/event').Event | null>>(`/organizations/${organizationId}/demo-event`),

  create: (organizationId: string) =>
    apiClient.post<ApiResponse<import('@/types/event').DemoEventCreateResult>>(`/organizations/${organizationId}/demo-event`),

  delete: (organizationId: string) => apiClient.delete(`/organizations/${organizationId}/demo-event`),
};

// Billing API (company lookup for "Kauf auf Rechnung")
export const onboardingApi = {
  status: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/onboarding').OnboardingStatus>>(
      `/organizations/${organizationId}/onboarding/status`
    ),
};

export const billingApi = {
  listInvoices: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/billing').OrganizationInvoice[]>>(
      `/organizations/${organizationId}/billing/invoices`
    ),

  /** Holt das PDF mit angehängtem JWT. Ein window.open der URL wäre anonym
   *  und liefe in ein 401 — dasselbe Muster wie beim Schichtplan-Export. */
  invoicePdf: async (organizationId: string, invoiceId: string): Promise<Blob> => {
    const res = await apiClient.authorizedFetch(`/organizations/${organizationId}/billing/invoices/${invoiceId}/pdf`);
    if (!res.ok) {
      throw await apiExceptionFromResponse(res);
    }
    return res.blob();
  },

  companySearch: (organizationId: string, q: string) =>
    apiClient.get<ApiResponse<import('@/types/billing').CompanySearchResponse>>(
      `/organizations/${organizationId}/billing/company-search?q=${encodeURIComponent(q)}`
    ),

  /** Pflichtangaben vor dem Kauf speichern (offizieller Name, Anschrift, Steuernummer/USt-IdNr.). */
  savePurchaseMasterData: (organizationId: string, data: import('@/types/billing').PurchaseMasterDataInput) =>
    apiClient.put<ApiResponse<import('@/types/billing').PurchaseMasterDataStatus>>(
      `/organizations/${organizationId}/purchase-master-data`,
      data
    ),
};

// Categories API (now under events)
export const categoriesApi = {
  list: (eventId: string) =>
    apiClient.get<ApiResponse<import('@/types/category').Category[]>>(`/events/${eventId}/categories`),

  get: (eventId: string, id: string) =>
    apiClient.get<ApiResponse<import('@/types/category').Category>>(`/events/${eventId}/categories/${id}`),

  create: (eventId: string, data: import('@/types/category').CreateCategoryData) =>
    apiClient.post<ApiResponse<import('@/types/category').Category>>(`/events/${eventId}/categories`, data),

  update: (eventId: string, id: string, data: import('@/types/category').UpdateCategoryData) =>
    apiClient.patch<ApiResponse<import('@/types/category').Category>>(`/events/${eventId}/categories/${id}`, data),

  delete: (eventId: string, id: string) =>
    apiClient.delete(`/events/${eventId}/categories/${id}`),

  /* PATCH mit einer reinen ID-Liste — so erwartet es die API. Hier stand
     ein POST mit { items: [{id, sortOrder}] }; beides passte nicht, der
     Aufruf konnte nie durchgehen. */
  reorder: (eventId: string, categoryIds: string[]) =>
    apiClient.patch(`/events/${eventId}/categories/reorder`, { categoryIds }),
};

// Uploads API
export const uploadsApi = {
  uploadProductImage: async (organizationId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.authorizedFetch(
      `/organizations/${organizationId}/uploads/image?category=product`,
      { method: 'POST', body: formData },
    );
    if (!response.ok) throw await apiExceptionFromResponse(response);
    return response.json() as Promise<ApiResponse<{ url: string }>>;
  },
};

// Products API (now under events)
export const productsApi = {
  list: (eventId: string, params?: { categoryId?: string; isActive?: boolean }) => {
    // Management list shows ALL products — request a high page size so the
    // default pagination (20) doesn't silently hide products.
    const query = new URLSearchParams({ limit: '500' });
    if (params?.categoryId) query.set('categoryId', params.categoryId);
    if (params?.isActive !== undefined) query.set('isActive', String(params.isActive));
    return apiClient.get<ApiResponse<import('@/types/product').Product[]>>(
      `/events/${eventId}/products?${query.toString()}`
    );
  },

  get: (eventId: string, id: string) =>
    apiClient.get<ApiResponse<import('@/types/product').Product>>(`/events/${eventId}/products/${id}`),

  create: (eventId: string, data: import('@/types/product').CreateProductData) =>
    apiClient.post<ApiResponse<import('@/types/product').Product>>(`/events/${eventId}/products`, data),

  update: (eventId: string, id: string, data: import('@/types/product').UpdateProductData) =>
    apiClient.patch<ApiResponse<import('@/types/product').Product>>(`/events/${eventId}/products/${id}`, data),

  delete: (eventId: string, id: string) =>
    apiClient.delete(`/events/${eventId}/products/${id}`),

  updateStock: (eventId: string, id: string, quantity: number, reason?: string) =>
    apiClient.post(`/events/${eventId}/products/${id}/stock/adjust`, { quantity, reason }),

  reorder: (eventId: string, items: { id: string; sortOrder: number }[]) =>
    apiClient.post(`/events/${eventId}/products/reorder`, { items }),

  /** CSV im Format des Imports. */
  exportCsv: (eventId: string) => authorizedDownload(`/events/${eventId}/products/export`),

  import: (eventId: string, data: { csv: string; mode: 'skip' | 'update' | 'create'; dryRun: boolean }) =>
    apiClient.post<ApiResponse<import('@/types/product').ProductImportResult>>(`/events/${eventId}/products/import`, data),
};

// Assistant (organization opt-in, quotas, icon suggestions)
export const assistantApi = {
  status: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/assistant').AssistantStatus>>(
      `/organizations/${organizationId}/assistant`
    ),

  setEnabled: (organizationId: string, enabled: boolean) =>
    apiClient.patch<ApiResponse<import('@/types/assistant').AssistantStatus>>(
      `/organizations/${organizationId}/assistant`,
      { enabled }
    ),

  iconSuggestions: (organizationId: string, names: string[]) =>
    apiClient.post<ApiResponse<import('@/types/assistant').IconSuggestionResult[]>>(
      `/organizations/${organizationId}/assistant/icon-suggestions`,
      { names }
    ),
};

// Zugänge (API-Tokens) einer Organisation — nur Admins, nur mit Sitzung;
// ein Token kann keine Tokens ausstellen.
export const apiTokensApi = {
  list: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/api-token').ApiToken[]>>(
      `/organizations/${organizationId}/api-tokens`
    ),

  /** `data.token` (oeos_…) kommt genau einmal, hier. */
  create: (organizationId: string, input: import('@/types/api-token').CreateApiTokenInput) =>
    apiClient.post<ApiResponse<import('@/types/api-token').CreatedApiToken>>(
      `/organizations/${organizationId}/api-tokens`,
      input
    ),

  revoke: (organizationId: string, id: string) =>
    apiClient.delete<ApiResponse<import('@/types/api-token').ApiToken>>(
      `/organizations/${organizationId}/api-tokens/${id}`
    ),
};

// Menu imports (assistant, per event)
export const menuImportsApi = {
  /**
   * multipart: `files` (Bilder oder eine PDF) oder `text`. Wie bei den
   * Bild-Uploads direkt über fetch, weil der Client nur JSON kennt.
   */
  create: async (
    organizationId: string,
    eventId: string,
    input: import('@/types/assistant').CreateMenuImportInput
  ) => {
    const formData = new FormData();
    for (const file of input.files ?? []) formData.append('files', file);
    if (input.text) formData.append('text', input.text);
    const response = await apiClient.authorizedFetch(
      `/organizations/${organizationId}/events/${eventId}/menu-imports`,
      { method: 'POST', body: formData },
    );
    if (!response.ok) throw await apiExceptionFromResponse(response);
    return response.json() as Promise<ApiResponse<{ id: string; status: 'queued' }>>;
  },

  list: (organizationId: string, eventId: string) =>
    apiClient.get<ApiResponse<import('@/types/assistant').MenuImport[]>>(
      `/organizations/${organizationId}/events/${eventId}/menu-imports`
    ),

  get: (organizationId: string, eventId: string, id: string) =>
    apiClient.get<ApiResponse<import('@/types/assistant').MenuImport>>(
      `/organizations/${organizationId}/events/${eventId}/menu-imports/${id}`
    ),

  apply: (
    organizationId: string,
    eventId: string,
    id: string,
    data: import('@/types/assistant').ApplyMenuImportData
  ) =>
    apiClient.post<ApiResponse<import('@/types/assistant').ApplyMenuImportResult>>(
      `/organizations/${organizationId}/events/${eventId}/menu-imports/${id}/apply`,
      data
    ),

  remove: (organizationId: string, eventId: string, id: string) =>
    apiClient.delete<ApiResponse<{ success: boolean }>>(
      `/organizations/${organizationId}/events/${eventId}/menu-imports/${id}`
    ),
};

// Tables API (organization level) — lives in its own module
export { tablesApi } from '@/lib/tables-api';

// Production Stations API (under events)
export const productionStationsApi = {
  list: (eventId: string) =>
    apiClient.get<ApiResponse<import('@/types/production-station').ProductionStation[]>>(`/events/${eventId}/production-stations`),

  get: (eventId: string, id: string) =>
    apiClient.get<ApiResponse<import('@/types/production-station').ProductionStation>>(`/events/${eventId}/production-stations/${id}`),

  create: (eventId: string, data: import('@/types/production-station').CreateProductionStationData) =>
    apiClient.post<ApiResponse<import('@/types/production-station').ProductionStation>>(`/events/${eventId}/production-stations`, data),

  update: (eventId: string, id: string, data: import('@/types/production-station').UpdateProductionStationData) =>
    apiClient.patch<ApiResponse<import('@/types/production-station').ProductionStation>>(`/events/${eventId}/production-stations/${id}`, data),

  delete: (eventId: string, id: string) =>
    apiClient.delete(`/events/${eventId}/production-stations/${id}`),
};

// User Settings API
export const userSettingsApi = {
  // Profile
  updateProfile: (data: import('@/types/settings').UpdateProfileDto) =>
    apiClient.patch<ApiResponse<import('@/types/auth').User>>('/users/me', data),

  uploadAvatar: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.authorizedFetch('/users/me/avatar', { method: 'POST', body: formData });
    if (!response.ok) throw await apiExceptionFromResponse(response);
    return response.json() as Promise<ApiResponse<import('@/types/auth').User>>;
  },

  deleteAvatar: () =>
    apiClient.delete<ApiResponse<import('@/types/auth').User>>('/users/me/avatar'),

  // Password
  /* PATCH /auth/change-password — den frueher hier angesprochenen
     POST /users/me/password gab es in der API nie (404). */
  changePassword: (data: import('@/types/settings').ChangePasswordDto) =>
    apiClient.patch<ApiResponse<void>>('/auth/change-password', data),

  // Email
  requestEmailChange: (data: import('@/types/settings').ChangeEmailDto) =>
    apiClient.post<ApiResponse<void>>('/users/me/email/change', data),

  // Oeffentlich: der Link aus der Mail wird oft ohne Sitzung geoeffnet.
  verifyEmailChange: (token: string) =>
    apiClient.post<ApiResponse<import('@/types/auth').User>>('/users/me/email/verify', { token }, { skipAuth: true }),

  // Preferences
  getPreferences: () =>
    apiClient.get<ApiResponse<import('@/types/settings').UserPreferences>>('/users/me/preferences'),

  updatePreferences: (data: import('@/types/settings').UpdatePreferencesDto) =>
    apiClient.patch<ApiResponse<import('@/types/settings').UserPreferences>>('/users/me/preferences', data),

  // Sessions
  getSessions: () =>
    apiClient.get<ApiResponse<import('@/types/settings').UserSession[]>>('/users/me/sessions'),

  revokeSession: (sessionId: string) =>
    apiClient.delete<ApiResponse<void>>(`/users/me/sessions/${sessionId}`),

  revokeAllOtherSessions: () =>
    apiClient.delete<ApiResponse<void>>('/users/me/sessions'),
};

// 2FA API
export const twoFactorApi = {
  getStatus: () =>
    apiClient.get<ApiResponse<import('@/types/settings').TwoFactorStatus>>('/auth/2fa/status'),

  // TOTP Setup
  setupTotp: () =>
    apiClient.post<ApiResponse<import('@/types/settings').TotpSetupResult>>('/auth/2fa/setup/totp'),

  verifyTotpSetup: (token: string) =>
    apiClient.post<ApiResponse<import('@/types/settings').RecoveryCodesResult>>('/auth/2fa/setup/totp/verify', { token }),

  // Email OTP Setup
  setupEmailOtp: () =>
    apiClient.post<ApiResponse<void>>('/auth/2fa/setup/email'),

  verifyEmailOtpSetup: (code: string) =>
    apiClient.post<ApiResponse<import('@/types/settings').RecoveryCodesResult>>('/auth/2fa/setup/email/verify', { code }),

  // 2FA Verification (login)
  verify2FA: (data: import('@/types/settings').Verify2FADto) =>
    apiClient.post<ApiResponse<import('@/types/auth').AuthResponse>>('/auth/2fa/verify', data),

  // Disable 2FA
  // Abschalten verlangt einen gueltigen Code des zweiten Faktors, kein
  // Passwort: der beweist den Besitz des Faktors, der abgeschaltet wird, und
  // funktioniert auch fuer Konten ohne Passwort.
  disable2FA: (code: string) =>
    apiClient.post<ApiResponse<void>>('/auth/2fa/disable', { code }),

  // Schickt einen E-Mail-Code, wenn die 2FA per E-Mail eingerichtet ist.
  sendTwoFactorCode: () =>
    apiClient.post<ApiResponse<void>>('/auth/2fa/send-login-otp', {}),

  // Recovery Codes
  regenerateRecoveryCodes: (code: string) =>
    apiClient.post<ApiResponse<import('@/types/settings').RecoveryCodesResult>>('/auth/2fa/recovery/generate', { code }),

  // Trusted Devices
  getTrustedDevices: () =>
    apiClient.get<ApiResponse<import('@/types/settings').TrustedDevice[]>>('/auth/2fa/trusted-devices'),

  removeTrustedDevice: (deviceId: string) =>
    apiClient.delete<ApiResponse<void>>(`/auth/2fa/trusted-devices/${deviceId}`),
};

// Orders API
export const ordersApi = {
  list: (organizationId: string, params?: import('@/types/order').QueryOrdersParams) =>
    apiClient.get<ApiResponse<import('@/types/order').Order[]> & { meta: import('@/types/api').PaginationMeta }>(
      `/organizations/${organizationId}/orders${params ? `?${new URLSearchParams(params as Record<string, string>)}` : ''}`
    ),

  stats: (organizationId: string, params?: import('@/types/order').QueryOrderStatsParams) =>
    apiClient.get<ApiResponse<import('@/types/order').OrderStats>>(
      `/organizations/${organizationId}/orders/stats${params ? `?${new URLSearchParams(params as Record<string, string>)}` : ''}`
    ),

  /** CSV der gefilterten Bestellungen (eine Zeile je Bestellung oder je Position). */
  exportCsv: (organizationId: string, params: import('@/types/order').ExportOrdersParams) =>
    authorizedDownload(
      `/organizations/${organizationId}/orders/export?${new URLSearchParams(
        Object.entries(params)
          .filter(([, value]) => value !== undefined && value !== '')
          .map(([key, value]) => [key, String(value)])
      )}`
    ),

  get: (organizationId: string, orderId: string) =>
    apiClient.get<ApiResponse<import('@/types/order').Order>>(`/organizations/${organizationId}/orders/${orderId}`),

  create: (organizationId: string, data: import('@/types/order').CreateOrderData) =>
    apiClient.post<ApiResponse<import('@/types/order').Order>>(`/organizations/${organizationId}/orders`, data),

  update: (organizationId: string, orderId: string, data: import('@/types/order').UpdateOrderData) =>
    apiClient.patch<ApiResponse<import('@/types/order').Order>>(`/organizations/${organizationId}/orders/${orderId}`, data),

  delete: (organizationId: string, orderId: string) =>
    apiClient.delete(`/organizations/${organizationId}/orders/${orderId}`),

  // Order Items
  addItem: (organizationId: string, orderId: string, data: import('@/types/order').AddOrderItemData) =>
    apiClient.post<ApiResponse<import('@/types/order').Order>>(`/organizations/${organizationId}/orders/${orderId}/items`, data),

  updateItem: (organizationId: string, orderId: string, itemId: string, data: import('@/types/order').UpdateOrderItemData) =>
    apiClient.patch<ApiResponse<import('@/types/order').Order>>(`/organizations/${organizationId}/orders/${orderId}/items/${itemId}`, data),

  removeItem: (organizationId: string, orderId: string, itemId: string) =>
    apiClient.delete<ApiResponse<import('@/types/order').Order>>(`/organizations/${organizationId}/orders/${orderId}/items/${itemId}`),

  // Status Updates
  markItemReady: (organizationId: string, orderId: string, itemId: string) =>
    apiClient.post<ApiResponse<import('@/types/order').OrderItem>>(`/organizations/${organizationId}/orders/${orderId}/items/${itemId}/ready`),

  markItemDelivered: (organizationId: string, orderId: string, itemId: string) =>
    apiClient.post<ApiResponse<import('@/types/order').OrderItem>>(`/organizations/${organizationId}/orders/${orderId}/items/${itemId}/deliver`),

  complete: (organizationId: string, orderId: string) =>
    apiClient.post<ApiResponse<import('@/types/order').Order>>(`/organizations/${organizationId}/orders/${orderId}/complete`),

  cancel: (organizationId: string, orderId: string, data?: import('@/types/order').CancelOrderData) =>
    apiClient.post<ApiResponse<import('@/types/order').Order>>(`/organizations/${organizationId}/orders/${orderId}/cancel`, data || {}),

  /** Detail wie in der Kasse: Positionen, Zahlungen, Erstattungen, Verlauf. */
  history: (organizationId: string, orderId: string) =>
    apiClient.get<ApiResponse<import('@/types/order-history').OrderDetail>>(
      `/organizations/${organizationId}/orders/${orderId}/history`
    ),

  reprintRefund: (organizationId: string, orderId: string, refundId: string) =>
    apiClient.post<ApiResponse<{ success: boolean; printed: boolean }>>(
      `/organizations/${organizationId}/orders/${orderId}/refunds/${refundId}/reprint`
    ),

  /** Positionen stornieren (ohne Erstattung), gleiche Regeln wie an der Kasse. */
  cancelItems: (organizationId: string, orderId: string, data: import('@/types/order-history').CancelItemsData) =>
    apiClient.post<ApiResponse<import('@/types/order-history').OrderDetail>>(
      `/organizations/${organizationId}/orders/${orderId}/cancel-items`,
      data
    ),

  /** Erstattung mit Gegenbeleg (Recht „Bestellungen“ oder Admin). */
  createRefund: (organizationId: string, orderId: string, data: import('@/types/order-history').CreateRefundData) =>
    apiClient.post<ApiResponse<import('@/types/order-history').RefundResult>>(
      `/organizations/${organizationId}/orders/${orderId}/refunds`,
      data
    ),
};

// Payments API
export const paymentsApi = {
  list: (organizationId: string, params?: import('@/types/payment').QueryPaymentsParams) =>
    apiClient.get<ApiResponse<import('@/types/payment').Payment[]>>(
      `/organizations/${organizationId}/payments${params ? `?${new URLSearchParams(params as Record<string, string>)}` : ''}`
    ),

  get: (organizationId: string, paymentId: string) =>
    apiClient.get<ApiResponse<import('@/types/payment').Payment>>(`/organizations/${organizationId}/payments/${paymentId}`),

  getByOrder: (organizationId: string, orderId: string) =>
    apiClient.get<ApiResponse<import('@/types/payment').Payment[]>>(`/organizations/${organizationId}/payments/order/${orderId}`),

  create: (organizationId: string, data: import('@/types/payment').CreatePaymentData) =>
    apiClient.post<ApiResponse<import('@/types/payment').Payment>>(`/organizations/${organizationId}/payments`, data),

  createSplit: (organizationId: string, data: import('@/types/payment').SplitPaymentData) =>
    apiClient.post<ApiResponse<import('@/types/payment').Payment>>(`/organizations/${organizationId}/payments/split`, data),

  refund: (organizationId: string, paymentId: string) =>
    apiClient.post<ApiResponse<import('@/types/payment').Payment>>(`/organizations/${organizationId}/payments/${paymentId}/refund`),
};

// Admin API (Super-Admin only)
export const changelogApi = {
  /** Ohne `since` alles, sonst nur was neuer ist. */
  list: (since?: string) =>
    apiClient.get<ApiResponse<import('@/types/changelog').ChangelogAntwort>>(
      `/public/changelog${since ? `?since=${encodeURIComponent(since)}` : ''}`,
      { skipAuth: true },
    ),
};

/** Datenschutz zum Selbstbedienen: Konto löschen, Newsletter-Einwilligung. */
export const privacyApi = {
  accountDeletionStatus: () =>
    apiClient.get<ApiResponse<import('@/lib/privacy').AccountDeletionStatus>>('/users/me/deletion'),

  sendAccountDeletionCode: () => apiClient.post<ApiResponse<void>>('/users/me/deletion/code'),

  deleteAccount: (data: { password?: string; code?: string }) =>
    apiClient.post<ApiResponse<import('@/lib/privacy').AccountDeletionResult>>('/users/me/deletion', data),

  /** „Löschung abbrechen“: Konto und mitgelöschte Organisationen zurückholen. */
  cancelAccountDeletion: () =>
    apiClient.post<ApiResponse<{ cancelled: boolean; runId: string }>>('/users/me/deletion/cancel'),

  newsletter: () =>
    apiClient.get<ApiResponse<import('@/lib/newsletter').NewsletterStatus>>('/users/me/newsletter'),

  /** Themen einzeln oder (alt) alle auf einmal; `source: 'prompt'` beantwortet den Hinweis. */
  setNewsletter: (body: import('@/lib/newsletter').UpdateNewsletterBody) =>
    apiClient.put<ApiResponse<import('@/lib/newsletter').NewsletterStatus>>('/users/me/newsletter', body),

  /** „Nicht jetzt“ beim einmaligen Hinweis – er kommt nicht wieder. */
  dismissNewsletterPrompt: () =>
    apiClient.post<ApiResponse<import('@/lib/newsletter').NewsletterStatus>>('/users/me/newsletter/prompt/dismiss'),

  /** Stand hinter einem Abmeldelink – ohne Anmeldung. */
  newsletterSubscription: (token: string) =>
    apiClient.get<ApiResponse<import('@/lib/newsletter').NewsletterSubscription>>(
      `/public/newsletter/subscription?token=${encodeURIComponent(token)}`,
      { skipAuth: true },
    ),

  /** Abmeldelink aus Mails – ohne Anmeldung. Ohne Themen: alle abbestellen. */
  unsubscribeNewsletter: (token: string, topics?: import('@/lib/newsletter').NewsletterTopic[]) =>
    apiClient.post<ApiResponse<import('@/lib/newsletter').NewsletterUnsubscribeResult>>(
      '/public/newsletter/unsubscribe',
      topics && topics.length > 0 ? { token, topics } : { token },
      { skipAuth: true },
    ),
};

/** Aktionslinks von Partnern (gehostet). */
export const promoApi = {
  offer: (code: string) =>
    apiClient.get<ApiResponse<{ available: boolean; offer: import('@/lib/promo').PromoOffer | null }>>(
      `/promo/${encodeURIComponent(code)}`,
      { skipAuth: true },
    ),

  /** Verwaltete Organisationen des Benutzers mit Einlöse-Status. */
  organizations: (code: string) =>
    apiClient.get<ApiResponse<import('@/lib/promo').PromoOrganization[]>>(
      `/promo/${encodeURIComponent(code)}/organizations`,
    ),

  redeem: (organizationId: string, code: string) =>
    apiClient.post<ApiResponse<{ percent: number; validUntil: string }>>(
      `/organizations/${organizationId}/promo-redemption`,
      { code },
    ),
};

export const adminApi = {
  // Aktionen (Rabatt über Partner-Links)
  listPromoCampaigns: () =>
    apiClient.get<ApiResponse<import('@/lib/promo').PromoCampaign[]>>('/admin/promo-campaigns'),

  createPromoCampaign: (data: import('@/lib/promo').PromoCampaignInput) =>
    apiClient.post<ApiResponse<import('@/lib/promo').PromoCampaign>>('/admin/promo-campaigns', data),

  updatePromoCampaign: (id: string, data: Partial<import('@/lib/promo').PromoCampaignInput>) =>
    apiClient.patch<ApiResponse<import('@/lib/promo').PromoCampaign>>(`/admin/promo-campaigns/${id}`, data),

  listPromoRedemptions: (id: string) =>
    apiClient.get<ApiResponse<import('@/lib/promo').PromoRedemption[]>>(
      `/admin/promo-campaigns/${id}/redemptions`,
    ),

  /** Rabatt der Organisation zurücknehmen; eine laufende Aktion gilt dann als zurückgenommen. */
  removeOrganizationDiscount: (organizationId: string) =>
    apiClient.delete(`/admin/organizations/${organizationId}/discount`),

  // Zuschriften von der Website
  listContactRequests: (params?: { type?: string; handled?: boolean }) => {
    const q = new URLSearchParams();
    if (params?.type) q.set('type', params.type);
    if (params?.handled !== undefined) q.set('handled', String(params.handled));
    const suffix = q.toString() ? `?${q}` : '';
    return apiClient.get<ApiResponse<import('@/types/contact').ContactRequest[]>>(
      `/admin/contact-requests${suffix}`,
    );
  },

  toggleContactRequestHandled: (id: string) =>
    apiClient.patch<ApiResponse<import('@/types/contact').ContactRequest>>(
      `/admin/contact-requests/${id}/handled`,
    ),

  // Users
  listUsers: (params?: {
    search?: string;
    page?: number;
    limit?: number;
    emailStatus?: import('@/types/admin').EmailStatus;
  }) =>
    apiClient.get<ApiResponse<import('@/types/admin').AdminUser[]> & { meta: import('@/types/api').PaginationMeta }>(
      `/admin/users${params ? `?${new URLSearchParams(params as Record<string, string>)}` : ''}`
    ),

  getUser: (userId: string) =>
    apiClient.get<ApiResponse<import('@/types/admin').AdminUser>>(`/admin/users/${userId}`),

  unlockUser: (userId: string) =>
    apiClient.post<ApiResponse<import('@/types/admin').AdminUser>>(`/admin/users/${userId}/unlock`),

  /** Super-Admin-Felder am Benutzer, derzeit die eigene Organisationsgrenze (null = Standard). */
  updateUser: (userId: string, data: { organizationLimit?: number | null }) =>
    apiClient.patch<ApiResponse<import('@/types/admin').AdminUser>>(`/admin/users/${userId}`, data),

  /** Protokoll der Löschläufe und Löschungen (auch durch Vereine), neueste zuerst. */
  listRetentionRuns: (params?: { trigger?: string; category?: string; organizationId?: string; limit?: number; offset?: number }) => {
    const q = new URLSearchParams();
    for (const [key, value] of Object.entries(params ?? {})) {
      if (value !== undefined && value !== '') q.set(key, String(value));
    }
    const suffix = q.toString() ? `?${q}` : '';
    return apiClient.get<
      ApiResponse<import('@/lib/privacy').RetentionRunEntry[]> & { meta: { total: number } }
    >(`/admin/retention/runs${suffix}`);
  },

  // Organizations (admin view)
  /** Sofortige endgültige Löschung auf Verlangen (AVV 10.2): Name zur Bestätigung und Anlass. */
  purgeOrganization: (id: string, data: { confirmName: string; reason: string }) =>
    apiClient.post<ApiResponse<{ id: string; status: string; counts: Record<string, number> }>>(
      `/admin/retention/organizations/${id}/purge`,
      data,
    ),

  listOrganizations: (params?: {
    search?: string;
    page?: number;
    limit?: number;
    status?: 'active' | 'closed' | 'all';
    emailStatus?: import('@/types/admin').EmailStatus;
  }) =>
    apiClient.get<ApiResponse<import('@/types/organization').Organization[]> & { meta: import('@/types/api').PaginationMeta }>(
      `/admin/organizations${params ? `?${new URLSearchParams(params as Record<string, string>)}` : ''}`
    ),

  getOrganization: (id: string) =>
    apiClient.get<ApiResponse<import('@/types/organization').Organization>>(`/admin/organizations/${id}`),

  updateOrganization: (id: string, data: Partial<import('@/types/organization').Organization>) =>
    apiClient.patch<ApiResponse<import('@/types/organization').Organization>>(`/admin/organizations/${id}`, data),

  /** Betriebsart umschalten (Support), Grund ist Pflicht und wird protokolliert. */
  setOperatingMode: (id: string, data: { mode: import('@/lib/operating-mode').OperatingMode; reason: string }) =>
    apiClient.patch<ApiResponse<import('@/types/organization').OperatingModeState>>(
      `/admin/organizations/${id}/operating-mode`,
      data,
    ),

  /** Zustand, Verlauf der Betriebsart (echte Namen) und Verlauf des Landes. */
  getOperatingModeHistory: (id: string) =>
    apiClient.get<ApiResponse<import('@/types/organization').AdminOperatingModeHistory>>(
      `/admin/organizations/${id}/operating-mode/history`,
    ),

  /** Land einer Organisation ändern (Support, Grund ist Pflicht). */
  setOrganizationCountry: (id: string, data: { country: string; reason: string }) =>
    apiClient.patch<ApiResponse<import('@/types/organization').OperatingModeState>>(
      `/admin/organizations/${id}/country`,
      data,
    ),

  // Stats
  getOverviewStats: () =>
    apiClient.get<ApiResponse<import('@/types/admin').AdminOverviewStats>>('/admin/stats/overview'),

  getRevenueStats: (params?: { startDate?: string; endDate?: string }) =>
    apiClient.get<ApiResponse<import('@/types/admin').AdminRevenueStats>>(
      `/admin/stats/revenue${params ? `?${new URLSearchParams(params as Record<string, string>)}` : ''}`
    ),

  // Audit Logs
  getAuditLogs: (params?: { page?: number; limit?: number }) =>
    apiClient.get<ApiResponse<import('@/types/admin').AdminAuditLog[]> & { meta: import('@/types/api').PaginationMeta }>(
      `/admin/audit-logs${params ? `?${new URLSearchParams(params as Record<string, string>)}` : ''}`
    ),

  // Devices (Admin)
  listDevices: (params?: { type?: string; unassigned?: string }) =>
    apiClient.get<ApiResponse<import('@/types/device').Device[]>>(
      `/admin/devices${params ? `?${new URLSearchParams(params)}` : ''}`
    ),

  // Printers (Admin) — read-only overview: agents and printers per organisation
  /** Alle Cloud-TSEs (Super-Admin) mit geplanter Abmeldung und Überfällig-Kennzeichen. */
  listTseUnits: () => apiClient.get<ApiResponse<import('@/types/tse').AdminTseUnit[]>>('/admin/tse/units'),

  /** Überfällige Abmeldungen und Ergebnisse der Gesundheitsprüfung (roter Hinweis). */
  tseAlerts: () => apiClient.get<ApiResponse<import('@/types/tse').AdminTseAlerts>>('/admin/tse/alerts'),

  listPrinters: (params?: { organizationId?: string }) =>
    apiClient.get<ApiResponse<import('@/types/printer').AdminPrinterOverviewEntry[]>>(
      `/admin/printers${params?.organizationId ? `?organizationId=${encodeURIComponent(params.organizationId)}` : ''}`,
    ),

  testPrintPrinter: (id: string) =>
    apiClient.post<ApiResponse<{ success: boolean; message: string }>>(`/admin/printers/${id}/test`),

  deleteDevice: (id: string) =>
    apiClient.delete<ApiResponse<{ success: boolean }>>(`/admin/devices/${id}`),

  // Events (Admin)
  listAdminEvents: (params?: {
    search?: string;
    status?: string;
    from?: string;
    to?: string;
    invoiced?: boolean;
    page?: number;
    limit?: number;
  }) => {
    const query = params
      ? new URLSearchParams(
          Object.entries(params)
            .filter(([, v]) => v !== undefined && v !== null)
            .map(([k, v]) => [k, String(v)])
        ).toString()
      : '';
    return apiClient.get<ApiResponse<import('@/types/admin').AdminEventListItem[]> & { meta: import('@/types/api').PaginationMeta }>(
      `/admin/events${query ? `?${query}` : ''}`
    );
  },

  getAdminEvent: (id: string) =>
    apiClient.get<ApiResponse<import('@/types/admin').AdminEventDetail>>(`/admin/events/${id}`),

  markEventInvoiced: (id: string, note?: string) =>
    apiClient.patch<ApiResponse<import('@/types/admin').AdminEventListItem>>(`/admin/events/${id}/invoice`, { note }),

  unmarkEventInvoiced: (id: string) =>
    apiClient.delete<ApiResponse<import('@/types/admin').AdminEventListItem>>(`/admin/events/${id}/invoice`),

  /** Support: trotz begonnenem Verkauf verschieben (Grund Pflicht, protokolliert). */
  moveEventDates: (id: string, body: { startDate?: string; endDate?: string; reason: string }) =>
    apiClient.post<ApiResponse<import('@/types/admin').AdminEventListItem>>(`/admin/events/${id}/dates`, body),
  waiveEvent: (id: string, body?: { overrideMasterData?: boolean; overrideReason?: string }) =>
    apiClient.post<ApiResponse<import('@/types/admin').AdminEventListItem>>(`/admin/events/${id}/waive`, body),

  /** Auf Rechnung über Stripe: Stripes Rechnungsmail erneut verschicken. */
  resendEventInvoice: (id: string) =>
    apiClient.post<ApiResponse<import('@/types/admin').AdminEventDetail>>(`/admin/events/${id}/invoice/resend`),

  /** Auf Rechnung über Stripe: als außerhalb von Stripe bezahlt verbuchen. */
  markEventInvoicePaid: (id: string) =>
    apiClient.post<ApiResponse<import('@/types/admin').AdminEventDetail>>(`/admin/events/${id}/invoice/mark-paid`),

  /** Das Rechnungs-PDF mit angehängtem JWT — ein nackter Link liefe in ein 401. */
  eventInvoicePdf: async (id: string): Promise<Blob> => {
    const res = await apiClient.authorizedFetch(`/admin/events/${id}/invoice/pdf`);
    if (!res.ok) {
      throw await apiExceptionFromResponse(res);
    }
    return res.blob();
  },

  /** Was Storno bzw. Kulanzerstattung durch die Plattform gerade bewirken würde. */
  getCancelEventBillingPreview: (id: string) =>
    apiClient.get<ApiResponse<import('@/types/billing').PlatformCancellationPreview>>(
      `/admin/events/${id}/cancel-billing`,
    ),

  /**
   * Freischaltung stornieren oder per Kulanz (teil-)erstatten — ohne Frist,
   * auch bei echten Bestellungen (nur Plattform-Admins). `amount` null:
   * alles noch Erstattbare.
   */
  cancelEventBilling: (id: string, data: { reason: string; amount: number | null }) =>
    apiClient.post<ApiResponse<import('@/types/billing').EventUnlockCancellation>>(
      `/admin/events/${id}/cancel-billing`,
      data,
    ),

  // Support Chat (Super-Admin inbox)
  getSupportThreads: () =>
    apiClient.get<ApiResponse<import('@/types/support').AdminSupportThread[]>>('/admin/support/threads'),

  getSupportTickets: () =>
    apiClient.get<ApiResponse<import('@/types/support').AdminSupportTickets>>('/admin/support/tickets'),

  getSupportMessages: (orgId: string) =>
    apiClient.get<ApiResponse<import('@/types/support').SupportMessage[]>>(`/admin/support/${orgId}/messages`),

  sendSupportMessage: (orgId: string, body: string) =>
    apiClient.post<ApiResponse<import('@/types/support').SupportMessage>>(`/admin/support/${orgId}/messages`, { body }),

  // Platform Notification Settings
  getNotificationSettings: () =>
    apiClient.get<ApiResponse<import('@/types/admin').AdminNotificationSettings>>('/admin/settings/notifications'),

  updateNotificationSettings: (data: Partial<import('@/types/admin').AdminNotificationSettings>) =>
    apiClient.patch<ApiResponse<import('@/types/admin').AdminNotificationSettings>>('/admin/settings/notifications', data),
};

// Devices API
export const devicesApi = {
  // Initialize device (public - for TV apps, no organization required)
  init: (data: import('@/types/device').InitDeviceData) =>
    apiClient.post<ApiResponse<import('@/types/device').InitDeviceResponse>>(
      '/devices/init',
      data,
      { skipAuth: true }
    ),

  // Legacy: Public device registration with organization (for POS devices)
  register: (data: import('@/types/device').RegisterDeviceData) =>
    apiClient.post<ApiResponse<import('@/types/device').DeviceRegistrationResponse>>(
      '/devices/register',
      data,
      { skipAuth: true }
    ),

  // Lookup pending device by verification code (public, no auth)
  lookup: (code: string) =>
    apiClient.get<ApiResponse<import('@/types/device').PendingDeviceLookup>>(
      `/devices/lookup?code=${code}`,
      { skipAuth: true }
    ),

  // Link a pending device to an organization (requires JWT auth)
  link: (data: import('@/types/device').LinkDeviceData) =>
    apiClient.post<ApiResponse<import('@/types/device').Device>>(
      '/devices/link',
      data
    ),

  // Device status check (public, uses X-Device-Token header)
  getStatus: () =>
    apiClient.get<ApiResponse<import('@/types/device').DeviceStatusResponse>>(
      '/devices/status',
      { useDeviceAuth: true }
    ),

  // Get current device info (public, uses X-Device-Token header)
  getMe: () =>
    apiClient.get<ApiResponse<import('@/types/device').DeviceInfo>>(
      '/devices/me',
      { useDeviceAuth: true }
    ),

  // Device logout (uses X-Device-Token header)
  logout: () =>
    apiClient.post<ApiResponse<void>>(
      '/devices/logout',
      {},
      { useDeviceAuth: true }
    ),

  // Admin: Get single device
  get: (organizationId: string, deviceId: string) =>
    apiClient.get<ApiResponse<import('@/types/device').Device>>(
      `/organizations/${organizationId}/devices/${deviceId}`
    ),

  // Admin: Get device statistics
  getStats: (organizationId: string, deviceId: string) =>
    apiClient.get<ApiResponse<import('@/types/device').DeviceStats>>(
      `/organizations/${organizationId}/devices/${deviceId}/stats`
    ),

  // Admin: List devices for organization
  list: (organizationId: string, params?: import('@/types/device').QueryDevicesParams) =>
    apiClient.get<ApiResponse<import('@/types/device').Device[]>>(
      `/organizations/${organizationId}/devices${params ? `?${new URLSearchParams(params as Record<string, string>)}` : ''}`
    ),

  // Admin: Verify device with PIN
  verify: (organizationId: string, deviceId: string, data: import('@/types/device').VerifyDeviceData) =>
    apiClient.post<ApiResponse<import('@/types/device').Device>>(
      `/organizations/${organizationId}/devices/${deviceId}/verify`,
      data
    ),

  // Admin: Block device
  block: (organizationId: string, deviceId: string) =>
    apiClient.post<ApiResponse<import('@/types/device').Device>>(
      `/organizations/${organizationId}/devices/${deviceId}/block`
    ),

  // Admin: Unblock device
  unblock: (organizationId: string, deviceId: string) =>
    apiClient.post<ApiResponse<import('@/types/device').Device>>(
      `/organizations/${organizationId}/devices/${deviceId}/unblock`
    ),

  // Admin: Update device
  update: (organizationId: string, deviceId: string, data: { name?: string; type?: import('@/types/device').DeviceClass; isActive?: boolean; settings?: Record<string, unknown> }) =>
    apiClient.patch<ApiResponse<import('@/types/device').Device>>(
      `/organizations/${organizationId}/devices/${deviceId}`,
      data
    ),

  // Admin: Update device class (legacy)
  updateClass: (organizationId: string, deviceId: string, data: import('@/types/device').UpdateDeviceClassData) =>
    apiClient.put<ApiResponse<import('@/types/device').Device>>(
      `/organizations/${organizationId}/devices/${deviceId}/class`,
      data
    ),

  // Admin: Delete device
  delete: (organizationId: string, deviceId: string) =>
    apiClient.delete<void>(`/organizations/${organizationId}/devices/${deviceId}`),

  // Admin: Get online device IDs
  getOnlineIds: (organizationId: string) =>
    apiClient.get<ApiResponse<string[]>>(`/organizations/${organizationId}/devices/online/ids`),
};

// Printers API
export const printersApi = {
  list: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/printer').Printer[]>>(
      `/organizations/${organizationId}/printers`
    ),

  get: (organizationId: string, printerId: string) =>
    apiClient.get<ApiResponse<import('@/types/printer').Printer>>(
      `/organizations/${organizationId}/printers/${printerId}`
    ),

  /** Manually created printer — network only; USB/Windows printers come from discovery. */
  create: (organizationId: string, data: import('@/types/printer').CreatePrinterData) =>
    apiClient.post<ApiResponse<import('@/types/printer').Printer>>(
      `/organizations/${organizationId}/printers`,
      data
    ),

  update: (organizationId: string, printerId: string, data: import('@/types/printer').UpdatePrinterData) =>
    apiClient.patch<ApiResponse<import('@/types/printer').Printer>>(
      `/organizations/${organizationId}/printers/${printerId}`,
      data
    ),

  delete: (organizationId: string, printerId: string) =>
    apiClient.delete<void>(
      `/organizations/${organizationId}/printers/${printerId}`
    ),

  testPrint: (organizationId: string, printerId: string) =>
    apiClient.post<ApiResponse<{ success: boolean }>>(
      `/organizations/${organizationId}/printers/${printerId}/test`
    ),
};

// Print jobs: health of the organization's printing (agents, waiting/failed jobs).
export const printJobsApi = {
  health: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/print-health').PrintHealth>>(
      `/organizations/${organizationId}/print-jobs/health`
    ),
};

// Printer agents (devices of type printer_agent) and what they discovered.
// Pairing itself goes through devicesApi.link.
export const printerAgentsApi = {
  list: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/printer').PrinterAgent[]>>(
      `/organizations/${organizationId}/printer-agents`
    ),

  /** Removes the agent and its printers; assignments are cleared by the API. */
  remove: (organizationId: string, deviceId: string) =>
    apiClient.delete<void>(
      `/organizations/${organizationId}/printer-agents/${deviceId}`
    ),

  /** 409 PRINTER_AGENT_OFFLINE when the agent is not connected. */
  discover: (organizationId: string, deviceId: string, data: import('@/types/printer').DiscoverPrintersData = {}) =>
    apiClient.post<ApiResponse<{ deviceId: string; subnetScan: boolean }>>(
      `/organizations/${organizationId}/printer-agents/${deviceId}/discover`,
      data
    ),

  listDiscovered: (organizationId: string, deviceId: string) =>
    apiClient.get<ApiResponse<import('@/types/printer').DiscoveredPrinter[]>>(
      `/organizations/${organizationId}/printer-agents/${deviceId}/discovered`
    ),

  /** 409 PRINTER_ALREADY_ADOPTED (params.printerId) when adopted before. */
  adopt: (
    organizationId: string,
    deviceId: string,
    discoveredId: string,
    data: import('@/types/printer').AdoptDiscoveredPrinterData,
  ) =>
    apiClient.post<ApiResponse<import('@/types/printer').Printer>>(
      `/organizations/${organizationId}/printer-agents/${deviceId}/discovered/${discoveredId}/adopt`,
      data
    ),
};

// Print Templates API
export const printTemplatesApi = {
  list: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/print-template').PrintTemplate[]>>(
      `/organizations/${organizationId}/print-templates`
    ),

  get: (organizationId: string, templateId: string) =>
    apiClient.get<ApiResponse<import('@/types/print-template').PrintTemplate>>(
      `/organizations/${organizationId}/print-templates/${templateId}`
    ),

  create: (organizationId: string, data: import('@/types/print-template').CreatePrintTemplateData) =>
    apiClient.post<ApiResponse<import('@/types/print-template').PrintTemplate>>(
      `/organizations/${organizationId}/print-templates`,
      data
    ),

  update: (organizationId: string, templateId: string, data: import('@/types/print-template').UpdatePrintTemplateData) =>
    apiClient.patch<ApiResponse<import('@/types/print-template').PrintTemplate>>(
      `/organizations/${organizationId}/print-templates/${templateId}`,
      data
    ),

  delete: (organizationId: string, templateId: string) =>
    apiClient.delete<void>(
      `/organizations/${organizationId}/print-templates/${templateId}`
    ),

  preview: (organizationId: string, templateId: string) =>
    apiClient.post<ApiResponse<{ html: string }>>(
      `/organizations/${organizationId}/print-templates/${templateId}/preview`
    ),
};

// Device API (authenticated with device token)
export const deviceApi = {
  // Get organization info and settings
  getOrganization: () =>
    apiClient.get<
      ApiResponse<{
        id: string;
        name: string;
        settings: import('@/types/organization').OrganizationSettings;
        country?: string | null;
        operatingMode?: import('@/lib/operating-mode').OperatingMode;
        operatingModeSince?: string | null;
        tseActive?: boolean;
        tse?: import('@/types/tse').OrganizationTseSummary | null;
        cashAllowed?: boolean;
        pricesVisible?: boolean;
      }>
    >(
      '/device-api/organization',
      { useDeviceAuth: true }
    ),

  // Get active events for device's organization
  getEvents: () =>
    apiClient.get<ApiResponse<import('@/types/event').Event[]>>(
      '/device-api/events',
      { useDeviceAuth: true }
    ),

  // Get single event
  getEvent: (eventId: string) =>
    apiClient.get<ApiResponse<import('@/types/event').Event>>(
      `/device-api/events/${eventId}`,
      { useDeviceAuth: true }
    ),

  // Get categories for event
  getCategories: (eventId: string) =>
    apiClient.get<ApiResponse<import('@/types/category').Category[]>>(
      `/device-api/events/${eventId}/categories`,
      { useDeviceAuth: true }
    ),

  // Get products for event
  getProducts: (eventId: string) =>
    apiClient.get<ApiResponse<import('@/types/product').Product[]>>(
      `/device-api/events/${eventId}/products`,
      { useDeviceAuth: true }
    ),

  // Get active discount vouchers (Rabatt-Bons)
  getDiscountVouchers: () =>
    apiClient.get<ApiResponse<import('@/types/discount-voucher').DiscountVoucher[]>>(
      '/device-api/discount-vouchers',
      { useDeviceAuth: true }
    ),

  // Get active deposit (Pfand) types
  getPfandTypes: () =>
    apiClient.get<ApiResponse<import('@/types/pfand').PfandType[]>>(
      '/device-api/pfand-types',
      { useDeviceAuth: true }
    ),

  // Record a deposit payout (Pfand-Rückgabe)
  createPfandReturn: (data: {
    eventId?: string;
    lines: import('@/types/pfand').CreatePfandReturnLine[];
  }) =>
    apiClient.post<ApiResponse<import('@/types/pfand').PfandReturn>>(
      '/device-api/pfand-returns',
      data,
      { useDeviceAuth: true }
    ),

  // Beleg einer Pfand-Rückgabe drucken („Bon drucken“, Nachdruck)
  printPfandReturn: (pfandReturnId: string, reprint = false) =>
    apiClient.post<ApiResponse<{ success: boolean; printed: boolean }>>(
      `/device-api/pfand-returns/${pfandReturnId}/print`,
      { reprint },
      { useDeviceAuth: true }
    ),

  // Markentypen (Wertmarken) für die Kasse; leer, wo Marken nicht erlaubt sind
  getTokenTypes: (eventId?: string | null) =>
    apiClient.get<ApiResponse<import('@/types/token').TokenType[]>>(
      `/device-api/token-types${eventId ? `?eventId=${eventId}` : ''}`,
      { useDeviceAuth: true }
    ),

  // Wertmarken verkaufen (bar, Karte, SumUp)
  sellTokens: (data: {
    eventId?: string;
    lines: import('@/types/token').TokenTender[];
    paymentMethod: 'cash' | 'card' | 'sumup_terminal';
    amountReceived?: number;
    providerTransactionId?: string;
    clientRequestId?: string;
  }) =>
    apiClient.post<ApiResponse<import('@/types/token').TokenTransaction>>(
      '/device-api/tokens/sales',
      data,
      { useDeviceAuth: true }
    ),

  // Wertmarken zurücktauschen (Bargeld raus, Beleg mit Unterschrift)
  buybackTokens: (data: {
    eventId?: string;
    lines: import('@/types/token').TokenTender[];
    reason?: string;
    clientRequestId?: string;
  }) =>
    apiClient.post<ApiResponse<import('@/types/token').TokenTransaction>>(
      '/device-api/tokens/buybacks',
      data,
      { useDeviceAuth: true }
    ),

  printTokenTransaction: (tokenTransactionId: string, reprint = false) =>
    apiClient.post<ApiResponse<{ success: boolean; printed: boolean }>>(
      `/device-api/tokens/transactions/${tokenTransactionId}/print`,
      { reprint },
      { useDeviceAuth: true }
    ),

  // Kassenbuch dieses Geräts (heutiger Geschäftstag, 6–6 Uhr)
  getCashbook: () =>
    apiClient.get<ApiResponse<import('@/types/dsfinvk').CashbookDay>>(
      '/device-api/cashbook',
      { useDeviceAuth: true }
    ),

  // Anfangsbestand, Einlage, Entnahme oder Kassensturz buchen (TSE-Beleg)
  createCashbookEntry: (data: import('@/types/dsfinvk').CreateCashbookEntryData) =>
    apiClient.post<ApiResponse<import('@/types/dsfinvk').CashbookEntryResult>>(
      '/device-api/cashbook',
      data,
      { useDeviceAuth: true }
    ),

  // Create order
  createOrder: (data: import('@/types/order').CreateOrderData) =>
    apiClient.post<ApiResponse<import('@/types/order').Order>>(
      '/device-api/orders',
      data,
      { useDeviceAuth: true }
    ),

  // Create payment
  createPayment: (data: import('@/types/payment').CreatePaymentData) =>
    apiClient.post<ApiResponse<import('@/types/payment').Payment>>(
      '/device-api/payments',
      data,
      { useDeviceAuth: true }
    ),

  // Create split payment for specific items
  createSplitPayment: (data: {
    orderId: string;
    amount: number;
    paymentMethod: import('@/types/payment').PaymentMethod;
    items: Array<{ orderItemId: string; quantity: number }>;
    amountReceived?: number;
  }) =>
    apiClient.post<ApiResponse<import('@/types/payment').Payment>>(
      '/device-api/payments/split',
      data,
      { useDeviceAuth: true }
    ),

  // SumUp card reader checkout
  initiateCheckout: (amount: number, currency: string = 'EUR') =>
    apiClient.post<ApiResponse<unknown>>(
      '/device-api/sumup/checkout',
      { amount, currency },
      { useDeviceAuth: true }
    ),

  getCheckoutStatus: (clientTransactionId?: string) =>
    apiClient.get<ApiResponse<unknown>>(
      `/device-api/sumup/status${clientTransactionId ? `?clientTransactionId=${encodeURIComponent(clientTransactionId)}` : ''}`,
      { useDeviceAuth: true }
    ),

  terminateCheckout: () =>
    apiClient.post<ApiResponse<unknown>>(
      '/device-api/sumup/terminate',
      {},
      { useDeviceAuth: true }
    ),

  // Notfall-Support (AGB 18.2) für das Kassenmenü
  getEmergencySupport: () =>
    apiClient.get<ApiResponse<import('@/types/support').EmergencySupportInfo>>(
      '/device-api/support/emergency',
      { useDeviceAuth: true }
    ),

  // Cash drawer: `payment` beim Barkassieren (immer erlaubt), sonst von Hand
  // (Bedienungen brauchen dafür das Recht „Kassenlade“).
  openCashDrawer: (reason: 'payment' | 'manual' = 'manual') =>
    apiClient.post<ApiResponse<{ success: boolean }>>(
      '/device-api/cash-drawer/open',
      { reason },
      { useDeviceAuth: true }
    ),

  // PIN verification (Alias von waiter-session, ältere Kassen)
  verifyPin: (pin: string) =>
    apiClient.post<ApiResponse<{ userId: string; firstName: string; lastName: string; role: string }>>(
      '/device-api/verify-pin',
      { pin },
      { useDeviceAuth: true }
    ),

  // Bedienungen: Anmelden per PIN, aktuelle Sitzung, Sperren/Abmelden
  startWaiterSession: (pin: string) =>
    apiClient.post<ApiResponse<import('@/types/waiter').WaiterSessionResponse>>(
      '/device-api/waiter-session',
      { pin },
      { useDeviceAuth: true }
    ),
  getWaiterSession: () =>
    apiClient.get<
      ApiResponse<Omit<import('@/types/waiter').WaiterSessionResponse, 'token'> | null> & {
        meta?: { mode: import('@/types/waiter').WaiterMode };
      }
    >('/device-api/waiter-session', { useDeviceAuth: true }),
  endWaiterSession: (reason: 'lock' | 'switch' | 'timeout' | 'logout') =>
    apiClient.delete<ApiResponse<{ ended: boolean }>>('/device-api/waiter-session', {
      useDeviceAuth: true,
      body: JSON.stringify({ reason }),
    }),
  getWaiterTiles: () =>
    apiClient.get<ApiResponse<import('@/types/waiter').DeviceWaiterTile[]>>('/device-api/waiters', {
      useDeviceAuth: true,
    }),
  // Kellnerabrechnung an der Kasse
  getWaiterSummary: (waiterId?: string) =>
    apiClient.get<
      ApiResponse<import('@/types/waiter').WaiterSummary> & { meta: import('@/types/waiter').SettleRights }
    >(`/device-api/waiter/summary${waiterId ? `?waiterId=${waiterId}` : ''}`, { useDeviceAuth: true }),
  printWaiterSummary: (waiterId?: string) =>
    apiClient.post<ApiResponse<{ printed: boolean }>>(
      '/device-api/waiter/summary/print',
      waiterId ? { waiterId } : {},
      { useDeviceAuth: true }
    ),
  settleWaiter: (data: {
    waiterId?: string;
    force?: boolean;
    note?: string | null;
    print?: boolean;
    payOutCardTips?: boolean;
  }) =>
    apiClient.post<ApiResponse<import('@/types/waiter').WaiterSettlement> & { meta?: import('@/types/waiter').SettleMeta }>(
      '/device-api/waiter/settlements',
      data,
      { useDeviceAuth: true }
    ),
  /** Live-Kassensturz (nur Schichtleitung/Admin, sonst 403). */
  getLiveCashAudit: () =>
    apiClient.get<ApiResponse<import('@/types/waiter').LiveCashAudit>>('/device-api/waiter/live-cash-audit', {
      useDeviceAuth: true,
    }),
  /** Kartentrinkgeld bar auszahlen (Schichtleitung; nur Arbeitnehmer). */
  payOutWaiterTips: (data: { waiterId?: string; amount?: number; note?: string | null }) =>
    apiClient.post<ApiResponse<import('@/types/waiter').TipPayout> & { meta?: { printed: boolean } }>(
      '/device-api/waiter/tip-payouts',
      data,
      { useDeviceAuth: true }
    ),
  transferOrder: (orderId: string, toWaiterId: string, wholeTable = true) =>
    apiClient.post<ApiResponse<import('@/types/waiter').TransferResult>>(
      `/device-api/orders/${orderId}/transfer`,
      { toWaiterId, wholeTable },
      { useDeviceAuth: true }
    ),

  // Order history
  getAllOrders: (params?: { status?: string; eventId?: string; page?: number; limit?: number }) => {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.set('status', params.status);
    if (params?.eventId) searchParams.set('eventId', params.eventId);
    if (params?.page) searchParams.set('page', String(params.page));
    if (params?.limit) searchParams.set('limit', String(params.limit));
    const qs = searchParams.toString();
    return apiClient.get<ApiResponse<import('@/types/order').Order[]> & { meta: import('@/types/api').PaginationMeta }>(
      `/device-api/orders${qs ? `?${qs}` : ''}`,
      { useDeviceAuth: true }
    );
  },

  /** Bestellverlauf: Filter, Zähler je Status und Seiten serverseitig. */
  getOrderHistory: (params: import('@/types/order-history').OrderHistoryParams) => {
    const searchParams = new URLSearchParams();
    if (params.eventId) searchParams.set('eventId', params.eventId);
    if (params.q) searchParams.set('q', params.q);
    if (params.displayStatus?.length) searchParams.set('displayStatus', params.displayStatus.join(','));
    if (params.paymentMethod?.length) searchParams.set('paymentMethod', params.paymentMethod.join(','));
    if (params.scope) searchParams.set('scope', params.scope);
    if (params.from) searchParams.set('from', params.from);
    if (params.to) searchParams.set('to', params.to);
    if (params.cursor) searchParams.set('cursor', params.cursor);
    if (params.limit) searchParams.set('limit', String(params.limit));
    const qs = searchParams.toString();
    return apiClient.get<import('@/types/order-history').OrderHistoryPage>(
      `/device-api/orders${qs ? `?${qs}` : ''}`,
      { useDeviceAuth: true }
    );
  },

  getOrderDetail: (orderId: string) =>
    apiClient.get<ApiResponse<import('@/types/order-history').OrderDetail>>(`/device-api/orders/${orderId}`, {
      useDeviceAuth: true,
    }),

  cancelOrderItems: (orderId: string, data: import('@/types/order-history').CancelItemsData) =>
    apiClient.post<ApiResponse<import('@/types/order-history').OrderDetail>>(
      `/device-api/orders/${orderId}/cancel-items`,
      data,
      { useDeviceAuth: true }
    ),

  createRefund: (orderId: string, data: import('@/types/order-history').CreateRefundData) =>
    apiClient.post<ApiResponse<import('@/types/order-history').RefundResult>>(
      `/device-api/orders/${orderId}/refunds`,
      data,
      { useDeviceAuth: true }
    ),

  // TSE-Vorgänge einer Bestellung (Kassenbelege, Gegenbelege, Bestellvorgang) mit QR-Inhalt
  getOrderTse: (orderId: string) =>
    apiClient.get<ApiResponse<import('@/types/tse').TseReceiptView[]>>(
      `/device-api/orders/${orderId}/tse`,
      { useDeviceAuth: true }
    ),

  reprintRefund: (orderId: string, refundId: string) =>
    apiClient.post<ApiResponse<{ success: boolean; printed: boolean }>>(
      `/device-api/orders/${orderId}/refunds/${refundId}/reprint`,
      {},
      { useDeviceAuth: true }
    ),

  // Cancel order (only unpaid; paid orders need a refund)
  cancelOrder: (
    orderId: string,
    reason?: string,
    actor?: import('@/types/order-history').DeviceActor & {
      reasonCode?: import('@/types/order-history').RefundReasonCode;
    }
  ) =>
    apiClient.post<ApiResponse<import('@/types/order').Order>>(
      `/device-api/orders/${orderId}/cancel`,
      { reason, ...actor },
      { useDeviceAuth: true }
    ),

  // Reprint order tickets or receipt
  reprintOrder: (orderId: string, type: 'tickets' | 'receipt' = 'tickets') =>
    apiClient.post<ApiResponse<{ success: boolean; printed?: boolean }>>(
      `/device-api/orders/${orderId}/reprint`,
      { type },
      { useDeviceAuth: true }
    ),

  /** Digitaler Beleg: Link für den QR-Code (gültig 90 Tage). */
  receiptLink: (orderIds: string[]) =>
    apiClient.post<ApiResponse<{ url: string; expiresAt: string }>>(
      '/device-api/receipts/link',
      { orderIds },
      { useDeviceAuth: true }
    ),

  /** Bewirtungsbeleg: Stand vor dem Ausstellen (vorhanden, Pflichtangaben, Tag der Bewirtung). */
  hospitalityCheck: (orderIds: string[]) =>
    apiClient.get<ApiResponse<import('@/types/receipt').HospitalityCheck>>(
      `/device-api/hospitality-receipts/check?orderIds=${encodeURIComponent(orderIds.join(','))}`,
      { useDeviceAuth: true }
    ),
  hospitalityIssue: (data: {
    orderIds: string[];
    recipientName?: string;
    recipientAddress?: string;
    serviceDate?: string;
  }) =>
    apiClient.post<ApiResponse<{ receipt: import('@/types/receipt').HospitalityReceipt; existing: boolean }>>(
      '/device-api/hospitality-receipts',
      data,
      { useDeviceAuth: true }
    ),
  hospitalityPrint: (id: string) =>
    apiClient.post<ApiResponse<{ printed: boolean; copy: boolean }>>(
      `/device-api/hospitality-receipts/${id}/print`,
      {},
      { useDeviceAuth: true }
    ),
  hospitalityLink: (id: string) =>
    apiClient.post<ApiResponse<{ url: string; expiresAt: string; copy: boolean }>>(
      `/device-api/hospitality-receipts/${id}/link`,
      {},
      { useDeviceAuth: true }
    ),
  hospitalityEmail: (id: string, email: string) =>
    apiClient.post<ApiResponse<{ sent: true; copy: boolean }>>(
      `/device-api/hospitality-receipts/${id}/email`,
      { email },
      { useDeviceAuth: true }
    ),

  /** Digitaler Beleg per E-Mail; die Adresse wird nicht gespeichert. */
  receiptEmail: (orderIds: string[], email: string) =>
    apiClient.post<ApiResponse<{ sent: true }>>(
      '/device-api/receipts/email',
      { orderIds, email },
      { useDeviceAuth: true }
    ),

  // Station display
  getStationItems: () =>
    apiClient.get<ApiResponse<Array<{ order: any; items: any[] }>>>(
      '/device-api/station/items',
      { useDeviceAuth: true }
    ),

  markStationItemReady: (itemId: string) =>
    apiClient.post<ApiResponse<import('@/types/order').Order>>(
      `/device-api/station/items/${itemId}/ready`,
      {},
      { useDeviceAuth: true }
    ),
};

// Shifts API (Admin)
export const shiftsApi = {
  // Shift Plans
  listPlans: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/shift').ShiftPlan[]>>(
      `/organizations/${organizationId}/shift-plans`
    ),

  getPlan: (organizationId: string, planId: string) =>
    apiClient.get<ApiResponse<import('@/types/shift').ShiftPlan>>(
      `/organizations/${organizationId}/shift-plans/${planId}`
    ),

  createPlan: (organizationId: string, data: import('@/types/shift').CreateShiftPlanDto) =>
    apiClient.post<ApiResponse<import('@/types/shift').ShiftPlan>>(
      `/organizations/${organizationId}/shift-plans`,
      data
    ),

  updatePlan: (organizationId: string, planId: string, data: Partial<import('@/types/shift').CreateShiftPlanDto>) =>
    apiClient.patch<ApiResponse<import('@/types/shift').ShiftPlan>>(
      `/organizations/${organizationId}/shift-plans/${planId}`,
      data
    ),

  deletePlan: (organizationId: string, planId: string) =>
    apiClient.delete<void>(`/organizations/${organizationId}/shift-plans/${planId}`),

  publishPlan: (organizationId: string, planId: string) =>
    apiClient.post<ApiResponse<import('@/types/shift').ShiftPlan>>(
      `/organizations/${organizationId}/shift-plans/${planId}/publish`
    ),

  closePlan: (organizationId: string, planId: string) =>
    apiClient.post<ApiResponse<import('@/types/shift').ShiftPlan>>(
      `/organizations/${organizationId}/shift-plans/${planId}/close`
    ),

  exportPdfUrl: (organizationId: string, planId: string) =>
    `${API_URL}/organizations/${organizationId}/shift-plans/${planId}/export/pdf`,

  /** Fetches the rendered PDF with the user's JWT attached and resolves to
   *  a Blob ready for object-URL download. A plain window.open of the URL
   *  is anonymous and would 401. */
  exportPdf: async (organizationId: string, planId: string): Promise<Blob> => {
    const res = await apiClient.authorizedFetch(`/organizations/${organizationId}/shift-plans/${planId}/export/pdf`);
    if (!res.ok) {
      throw await apiExceptionFromResponse(res);
    }
    return res.blob();
  },

  // Jobs
  listJobs: (organizationId: string, planId: string) =>
    apiClient.get<ApiResponse<import('@/types/shift').ShiftJob[]>>(
      `/organizations/${organizationId}/shift-plans/${planId}/jobs`
    ),

  createJob: (organizationId: string, planId: string, data: import('@/types/shift').CreateShiftJobDto) =>
    apiClient.post<ApiResponse<import('@/types/shift').ShiftJob>>(
      `/organizations/${organizationId}/shift-plans/${planId}/jobs`,
      data
    ),

  updateJob: (organizationId: string, jobId: string, data: Partial<import('@/types/shift').CreateShiftJobDto>) =>
    apiClient.patch<ApiResponse<import('@/types/shift').ShiftJob>>(
      `/organizations/${organizationId}/shift-plans/jobs/${jobId}`,
      data
    ),

  deleteJob: (organizationId: string, jobId: string) =>
    apiClient.delete<void>(`/organizations/${organizationId}/shift-plans/jobs/${jobId}`),

  // Shifts
  listShifts: (organizationId: string, jobId: string) =>
    apiClient.get<ApiResponse<import('@/types/shift').Shift[]>>(
      `/organizations/${organizationId}/shift-plans/jobs/${jobId}/shifts`
    ),

  createShift: (organizationId: string, jobId: string, data: import('@/types/shift').CreateShiftDto) =>
    apiClient.post<ApiResponse<import('@/types/shift').Shift>>(
      `/organizations/${organizationId}/shift-plans/jobs/${jobId}/shifts`,
      data
    ),

  updateShift: (organizationId: string, shiftId: string, data: Partial<import('@/types/shift').CreateShiftDto>) =>
    apiClient.patch<ApiResponse<import('@/types/shift').Shift>>(
      `/organizations/${organizationId}/shift-plans/shifts/${shiftId}`,
      data
    ),

  deleteShift: (organizationId: string, shiftId: string) =>
    apiClient.delete<void>(`/organizations/${organizationId}/shift-plans/shifts/${shiftId}`),

  createShiftsBulk: (organizationId: string, jobId: string, shifts: Array<{
    date: string;
    startTime: string;
    endTime: string;
    requiredWorkers?: number;
    notes?: string;
  }>) =>
    apiClient.post<ApiResponse<import('@/types/shift').Shift[]>>(
      `/organizations/${organizationId}/shift-plans/jobs/${jobId}/shifts/bulk`,
      { shifts }
    ),

  // Registrations
  listRegistrations: (organizationId: string, planId: string) =>
    apiClient.get<ApiResponse<import('@/types/shift').ShiftRegistration[]>>(
      `/organizations/${organizationId}/shift-plans/${planId}/registrations`
    ),

  approveRegistration: (organizationId: string, registrationId: string, message?: string) =>
    apiClient.post<ApiResponse<import('@/types/shift').ShiftRegistration>>(
      `/organizations/${organizationId}/shift-plans/registrations/${registrationId}/approve`,
      { message }
    ),

  rejectRegistration: (organizationId: string, registrationId: string, reason?: string) =>
    apiClient.post<ApiResponse<import('@/types/shift').ShiftRegistration>>(
      `/organizations/${organizationId}/shift-plans/registrations/${registrationId}/reject`,
      { reason }
    ),

  sendMessage: (organizationId: string, registrationId: string, message: string) =>
    apiClient.post<void>(
      `/organizations/${organizationId}/shift-plans/registrations/${registrationId}/message`,
      { message }
    ),

  /** Send a templated email to all helpers in a plan (or a subset by email).
   *  Supports {{name}}, {{plan}} and {{schichten}}/{{shifts}} placeholders. */
  broadcastMessage: (
    organizationId: string,
    planId: string,
    body: { message: string; subject?: string; recipientEmails?: string[] },
  ) =>
    apiClient.post<ApiResponse<{ sent: number; recipients: number }>>(
      `/organizations/${organizationId}/shift-plans/${planId}/broadcast`,
      body
    ),

  deleteRegistration: (organizationId: string, registrationId: string) =>
    apiClient.delete<void>(
      `/organizations/${organizationId}/shift-plans/registrations/${registrationId}`
    ),

  /** Skip the email round-trip and mark a pending_email registration as
   *  verified — useful when the helper signed up but didn't click the link. */
  markRegistrationVerified: (organizationId: string, registrationId: string) =>
    apiClient.post<ApiResponse<import('@/types/shift').ShiftRegistration>>(
      `/organizations/${organizationId}/shift-plans/registrations/${registrationId}/mark-verified`
    ),

  // Admin-side registration management — manual add + edit/move with notification
  adminCreateRegistration: (
    organizationId: string,
    shiftId: string,
    data: {
      name: string;
      /** Optional — manually added helpers may have no email address. */
      email?: string;
      phone?: string;
      notes?: string;
      adminNotes?: string;
      notify?: boolean;
      /** Pass an existing helper group's id to append this shift to that group
       *  (= adding another shift to an existing helper). Omit to create a new
       *  standalone helper. */
      registrationGroupId?: string;
    }
  ) =>
    apiClient.post<ApiResponse<import('@/types/shift').ShiftRegistration>>(
      `/organizations/${organizationId}/shift-plans/shifts/${shiftId}/registrations`,
      data
    ),

  /** Remove a single shift row from a helper's registration without deleting
   *  the whole helper's signup. The `deleteRegistration` endpoint above keeps
   *  its group-wide semantics. */
  removeSingleRegistration: (organizationId: string, registrationId: string) =>
    apiClient.delete<void>(
      `/organizations/${organizationId}/shift-plans/registrations/${registrationId}/one`
    ),

  adminUpdateRegistration: (
    organizationId: string,
    registrationId: string,
    data: {
      name?: string;
      /** null clears the address (helper without email). */
      email?: string | null;
      phone?: string;
      notes?: string;
      adminNotes?: string;
      shiftId?: string;
      notifyMessage?: string;
      notify?: boolean;
    }
  ) =>
    apiClient.patch<ApiResponse<import('@/types/shift').ShiftRegistration>>(
      `/organizations/${organizationId}/shift-plans/registrations/${registrationId}`,
      data
    ),

  /** Send the helper a token-based accept/decline email for a multi-op
   *  proposal (any mix of add+remove against their current group). The
   *  helper's shifts stay unchanged until they accept. */
  proposeRegistrationChanges: (
    organizationId: string,
    registrationGroupId: string,
    data: {
      ops: Array<{ type: 'add'; shiftId: string } | { type: 'remove'; registrationId: string }>;
      message?: string;
    }
  ) =>
    apiClient.post<ApiResponse<{ id: string; token: string; status: string }>>(
      `/organizations/${organizationId}/shift-plans/registration-groups/${registrationGroupId}/propose`,
      data
    ),
};

// Shifts Public API (no auth)
export const shiftsPublicApi = {
  getPlan: (slug: string) =>
    apiClient.get<ApiResponse<{
      id: string;
      name: string;
      description: string | null;
      organization: {
        name: string;
        logoUrl: string | null;
      };
      /** Impressum/Datenschutz des Vereins und Plattform-Links. */
      legal?: PublicLegalInfo;
      event: {
        name: string;
        startDate: string;
        endDate: string;
      } | null;
      settings: { allowMultipleShifts: boolean; maxShiftsPerPerson?: number };
      jobs: Array<{
        id: string;
        name: string;
        description: string | null;
        color: string | null;
        shifts: Array<{
          id: string;
          date: string;
          startTime: string;
          endTime: string;
          requiredWorkers: number;
          confirmedCount: number;
          availableSpots: number;
          isFull: boolean;
        }>;
      }>;
    }>>(`/public/shifts/${slug}`, { skipAuth: true }),

  register: (slug: string, data: {
    name: string;
    email: string;
    shiftIds: string[];
    phone?: string;
    notes?: string;
  }) =>
    apiClient.post<ApiResponse<{
      success: boolean;
      message: string;
      registrationGroupId: string;
      shiftsCount: number;
    }>>(`/public/shifts/${slug}/register`, data, { skipAuth: true }),

  verifyEmail: (token: string) =>
    apiClient.get<ApiResponse<{
      success: boolean;
      status: string;
      message: string;
      planSlug: string;
    }>>(`/public/shifts/verify/${token}`, { skipAuth: true }),

  respondToProposal: (token: string, action: 'accept' | 'decline') =>
    apiClient.post<ApiResponse<{
      success: boolean;
      status: 'accepted' | 'declined';
      message: string;
      planSlug: string | null;
    }>>(`/public/shifts/proposal/${token}`, { action }, { skipAuth: true }),

  /** Request a magic link to manage the helper's own shifts. Returns 200
   *  regardless of whether the email matches — anti-enumeration. */
  requestHelperMagicLink: (slug: string, email: string) =>
    apiClient.post<ApiResponse<{ success: boolean; message: string }>>(
      `/public/shifts/${slug}/request-magic-link`,
      { email },
      { skipAuth: true },
    ),

  openHelperManage: (token: string) =>
    apiClient.get<ApiResponse<{
      helper: { name: string; email: string; phone: string | null };
      plan: {
        id: string;
        name: string;
        description: string | null;
        organization: { name: string; logoUrl: string | null };
        legal?: PublicLegalInfo;
        slug?: string;
        jobs: Array<{
          id: string;
          name: string;
          description: string | null;
          color: string | null;
          shifts: Array<{
            id: string;
            date: string;
            startTime: string;
            endTime: string;
            requiredWorkers: number;
            confirmedCount: number;
            availableSpots: number;
            isFull: boolean;
            notes: string | null;
          }>;
        }>;
      };
      registrations: Array<{
        id: string;
        shiftId: string;
        status: string;
        jobName: string;
        jobColor: string | null;
        date: string;
        startTime: string;
        endTime: string;
      }>;
    }>>(`/public/shifts/manage/${token}`, { skipAuth: true }),

  addShiftViaMagicLink: (token: string, shiftId: string) =>
    apiClient.post<ApiResponse<{ id: string; shiftId: string }>>(
      `/public/shifts/manage/${token}/shift`,
      { shiftId },
      { skipAuth: true },
    ),

  removeShiftViaMagicLink: (token: string, registrationId: string) =>
    apiClient.delete<ApiResponse<{ success: boolean }>>(
      `/public/shifts/manage/${token}/shift/${registrationId}`,
      { skipAuth: true },
    ),
};

// SumUp API
export const sumupApi = {
  listReaders: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/sumup').SumUpReader[]>>(
      `/organizations/${organizationId}/sumup/readers`
    ),

  pairReader: (organizationId: string, pairingCode: string, name?: string) =>
    apiClient.post<ApiResponse<import('@/types/sumup').SumUpReader>>(
      `/organizations/${organizationId}/sumup/readers`,
      { pairingCode, ...(name ? { name } : {}) }
    ),

  getReaderStatus: (organizationId: string, readerId: string) =>
    apiClient.get<ApiResponse<import('@/types/sumup').SumUpReaderStatus>>(
      `/organizations/${organizationId}/sumup/readers/${readerId}/status`
    ),

  updateReader: (organizationId: string, readerId: string, name: string) =>
    apiClient.patch<ApiResponse<import('@/types/sumup').SumUpReader>>(
      `/organizations/${organizationId}/sumup/readers/${readerId}`,
      { name }
    ),

  deleteReader: (organizationId: string, readerId: string) =>
    apiClient.delete<void>(
      `/organizations/${organizationId}/sumup/readers/${readerId}`
    ),

  initiateCheckout: (organizationId: string, readerId: string, amount: number, currency: string) =>
    apiClient.post<ApiResponse<import('@/types/sumup').SumUpCheckoutResponse>>(
      `/organizations/${organizationId}/sumup/readers/${readerId}/checkout`,
      { amount, currency }
    ),

  terminateCheckout: (organizationId: string, readerId: string) =>
    apiClient.post<void>(
      `/organizations/${organizationId}/sumup/readers/${readerId}/terminate`
    ),

  testConnection: (organizationId: string) =>
    apiClient.post<ApiResponse<{ success: boolean }>>(
      `/organizations/${organizationId}/sumup/test-connection`
    ),
};

// Cloud-TSE (tse-swissbit-plan.md §8). Nur Admins der Organisation.
export const tseApi = {
  status: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/tse').TseStatus>>(`/organizations/${organizationId}/tse`),

  /** Legt die TSE an (202, asynchron). `override` + `reason` nur für Super-Admins. */
  create: (organizationId: string, body: { override?: boolean; reason?: string } = {}) =>
    apiClient.post<ApiResponse<import('@/types/tse').TseUnit>>(`/organizations/${organizationId}/tse`, body),

  /**
   * Endgültig deaktivieren — `confirm: true` ist Pflicht; läuft gerade eine
   * Veranstaltung mit Cloud-TSE, zusätzlich `confirmRunningEvent`.
   */
  deactivate: (organizationId: string, reason?: string, confirmRunningEvent = false) =>
    apiClient.post<ApiResponse<import('@/types/tse').TseUnit>>(`/organizations/${organizationId}/tse/deactivate`, {
      confirm: true,
      ...(confirmRunningEvent ? { confirmRunningEvent: true } : {}),
      ...(reason ? { reason } : {}),
    }),

  listExports: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/tse').TseExport[]>>(`/organizations/${organizationId}/tse/exports`),

  requestExport: (organizationId: string) =>
    apiClient.post<ApiResponse<{ started: boolean; unitId: string }>>(`/organizations/${organizationId}/tse/exports`),

  /** TAR-Datei des Exports (`X-Checksum-SHA256` im Header). */
  downloadExport: async (organizationId: string, exportId: string): Promise<{ blob: Blob; sha256: string | null }> => {
    const res = await apiClient.authorizedFetch(`/organizations/${organizationId}/tse/exports/${exportId}/download`);
    if (!res.ok) throw await apiExceptionFromResponse(res);
    return { blob: await res.blob(), sha256: res.headers.get('X-Checksum-SHA256') };
  },

  /**
   * Alle TSE-Exporte (TAR), die die Geschäftstage `from`–`to` berühren, als
   * ZIP (Kassen-Nachschau). 404 `TSE_EXPORT_NOT_FOUND`, solange es keinen gibt.
   */
  downloadBundle: (organizationId: string, range: { from: string; to?: string }) =>
    authorizedDownload(
      `/organizations/${organizationId}/tse/exports/bundle?${new URLSearchParams({
        from: range.from,
        ...(range.to ? { to: range.to } : {}),
      })}`,
    ),

  transactions: (
    organizationId: string,
    params: { status?: import('@/types/tse').TseTransactionStatus; limit?: number; offset?: number } = {},
  ) => {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.limit) query.set('limit', String(params.limit));
    if (params.offset) query.set('offset', String(params.offset));
    const qs = query.toString();
    return apiClient.get<ApiResponse<import('@/types/tse').TseTransactionList>>(
      `/organizations/${organizationId}/tse/transactions${qs ? `?${qs}` : ''}`,
    );
  },

  outages: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/tse').TseOutage[]>>(`/organizations/${organizationId}/tse/outages`),

  /** Nachschau-Mappe: Übersicht für eine Kassen-Nachschau (§ 146b AO). */
  nachschau: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/tse').NachschauOverview>>(`/organizations/${organizationId}/tse/nachschau`),

  /** Verfahrensdokumentation als vorausgefüllte PDF-Vorlage. */
  downloadVerfahrensdokumentation: (organizationId: string) =>
    authorizedDownload(`/organizations/${organizationId}/tse/nachschau/verfahrensdokumentation.pdf`),

  /** Nachschau-Mappe als ZIP für die Geschäftstage `from`–`to`. */
  downloadMappe: (organizationId: string, range: { from: string; to: string }) =>
    authorizedDownload(
      `/organizations/${organizationId}/tse/nachschau/mappe.zip?${new URLSearchParams({ from: range.from, to: range.to })}`,
    ),

  /** Alle TSE-Vorgänge einer Bestellung (Bestellung, Kassenbelege, Gegenbelege). */
  forOrder: (organizationId: string, orderId: string) =>
    apiClient.get<ApiResponse<import('@/types/tse').TseReceiptView[]>>(
      `/organizations/${organizationId}/tse/orders/${orderId}`,
    ),
};

// DSFinV-K: Kassenabschlüsse und Export (Kassen-Nachschau). Nur Admins.
export const dsfinvkApi = {
  closings: (organizationId: string, params: import('@/types/dsfinvk').DsfinvkClosingsQuery = {}) => {
    const query = new URLSearchParams();
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    if (params.limit) query.set('limit', String(params.limit));
    const qs = query.toString();
    return apiClient.get<ApiResponse<import('@/types/dsfinvk').CashPointClosingList>>(
      `/organizations/${organizationId}/dsfinvk/closings${qs ? `?${qs}` : ''}`,
    );
  },

  /** Schließt alle offenen Vorgänge bis jetzt ab (je Geschäftstag ein Abschluss). */
  createClosing: (organizationId: string) =>
    apiClient.post<ApiResponse<import('@/types/dsfinvk').CashPointClosingView[]>>(
      `/organizations/${organizationId}/dsfinvk/closings`,
    ),

  /** DSFinV-K-Export (ZIP) für Geschäftstage `from`–`to`, nur abgeschlossene Tage. */
  export: (organizationId: string, range: { from: string; to?: string }) =>
    authorizedDownload(
      `/organizations/${organizationId}/dsfinvk?${new URLSearchParams({
        from: range.from,
        ...(range.to ? { to: range.to } : {}),
      })}`,
    ),

  /** ZIP eines einzelnen Abschlusses aus dem Archiv. */
  downloadClosing: (organizationId: string, closingId: string) =>
    authorizedDownload(`/organizations/${organizationId}/dsfinvk/closings/${closingId}/download`),
};

// Kassenbuch der ganzen Kasse (Verwaltung). Nur Admins.
/** Kassenmeldung (§ 146a Abs. 4 AO) über ein Plugin, nur für Admins. */
export const taxOfficeNotificationsApi = {
  overview: (orgId: string, locale: string) =>
    apiClient.get<
      ApiResponse<import('@/types/tax-office-notifications').TaxOfficeNotificationsOverview>
    >(`/organizations/${orgId}/tax-office-notifications?locale=${locale === 'en' ? 'en' : 'de'}`),
  /** Dashboard: Mitteilungen, die auf Angaben des Vereins warten (Admins). */
  attention: (orgId: string) =>
    apiClient.get<
      ApiResponse<import('@/types/tax-office-notifications').KassenmeldungAttention>
    >(`/organizations/${orgId}/tax-office-notifications/attention`),
  acknowledgeNotices: (orgId: string, items: { id: string; version: string }[]) =>
    apiClient.post<ApiResponse<import('@/types/tax-office-notifications').ProviderNotice[]>>(
      `/organizations/${orgId}/tax-office-notifications/notices/acknowledge`,
      { items }
    ),
  setLegalForm: (orgId: string, legalForm: string) =>
    apiClient.put<
      ApiResponse<import('@/types/tax-office-notifications').TaxOfficeNotificationsOverview>
    >(`/organizations/${orgId}/tax-office-notifications/legal-form`, { legalForm }),
  validate: (orgId: string) =>
    apiClient.post<ApiResponse<import('@/types/tax-office-notifications').ValidationResult>>(
      `/organizations/${orgId}/tax-office-notifications/validate`
    ),
  retry: (orgId: string, notificationId: string) =>
    apiClient.post<
      ApiResponse<import('@/types/tax-office-notifications').TaxOfficeNotificationEntry>
    >(`/organizations/${orgId}/tax-office-notifications/${notificationId}/retry`),
  preview: (orgId: string, establishmentKey: string) =>
    authorizedDownload(
      `/organizations/${orgId}/tax-office-notifications/preview?establishment=${encodeURIComponent(establishmentKey)}`
    ),
  receipt: (orgId: string, notificationId: string) =>
    authorizedDownload(`/organizations/${orgId}/tax-office-notifications/${notificationId}/receipt`),
  adminList: () =>
    apiClient.get<
      ApiResponse<import('@/types/tax-office-notifications').AdminTaxOfficeNotifications>
    >('/admin/tax-office-notifications'),
};

export const cashbookApi = {
  day: (organizationId: string, params: { date?: string; deviceId?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.date) query.set('date', params.date);
    if (params.deviceId) query.set('deviceId', params.deviceId);
    const qs = query.toString();
    return apiClient.get<ApiResponse<import('@/types/dsfinvk').CashbookDay>>(
      `/organizations/${organizationId}/cashbook${qs ? `?${qs}` : ''}`,
    );
  },

  create: (organizationId: string, data: import('@/types/dsfinvk').CreateCashbookEntryData) =>
    apiClient.post<ApiResponse<import('@/types/dsfinvk').CashbookEntryResult>>(
      `/organizations/${organizationId}/cashbook`,
      data,
    ),
};

// Setup API (Initial setup, no auth required)
export const setupApi = {
  // Check if setup is required
  getStatus: () =>
    apiClient.get<ApiResponse<import('@/types/setup').SetupStatus>>(
      '/setup/status',
      { skipAuth: true }
    ),

  // Complete initial setup (create first admin + organization)
  complete: (data: import('@/types/setup').CompleteSetupData, setupToken?: string) =>
    apiClient.post<ApiResponse<import('@/types/setup').SetupResponse>>(
      '/setup',
      data,
      {
        skipAuth: true,
        // Einrichtungscode aus dem Protokoll der API (bzw. SETUP_TOKEN).
        ...(setupToken?.trim() ? { headers: { 'X-Setup-Token': setupToken.trim() } } : {}),
      }
    ),
};

// Build a query string from optional params, skipping undefined/empty values.
function reportQuery(params?: object): string {
  if (!params) return '';
  const entries = Object.entries(params as Record<string, string | number | undefined>).filter(
    ([, v]) => v !== undefined && v !== null && v !== ''
  );
  if (entries.length === 0) return '';
  return `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}`;
}

// Reports API (Auswertung)
export const reportsApi = {
  getSales: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/report').SalesReport>>(
      `/organizations/${organizationId}/reports/sales${reportQuery(params)}`
    ),

  getProducts: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/report').ProductReport[]>>(
      `/organizations/${organizationId}/reports/products${reportQuery(params)}`
    ),

  getPayments: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/report').PaymentReport[]>>(
      `/organizations/${organizationId}/reports/payments${reportQuery(params)}`
    ),

  getHourly: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/report').HourlyReport[]>>(
      `/organizations/${organizationId}/reports/hourly${reportQuery(params)}`
    ),

  getChannels: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/report').ChannelReport[]>>(
      `/organizations/${organizationId}/reports/channels${reportQuery(params)}`
    ),

  getCategories: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/report').CategoryReport[]>>(
      `/organizations/${organizationId}/reports/categories${reportQuery(params)}`
    ),

  /** Kleinunternehmer-Grenzen (§ 19 UStG): Umsatz in OpenEOS laufendes und Vorjahr. */
  getSmallBusiness: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/report').SmallBusinessStatus>>(
      `/organizations/${organizationId}/reports/small-business`
    ),

  getVat: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/report').VatReport>>(
      `/organizations/${organizationId}/reports/vat${reportQuery(params)}`
    ),

  getNetSummary: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/report').NetSalesSummary>>(
      `/organizations/${organizationId}/reports/net-summary${reportQuery(params)}`
    ),

  getDevices: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/report').DeviceReport[]>>(
      `/organizations/${organizationId}/reports/devices${reportQuery(params)}`
    ),

  /** Bericht „Bedienungen“ (nur Verwaltung, nicht per API-Token). */
  getWaiters: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/waiter').WaiterReportRow[]>>(
      `/organizations/${organizationId}/reports/waiters${reportQuery(params)}`
    ),

  getActivity: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/report').ActivityEntry[]>>(
      `/organizations/${organizationId}/reports/activity`
    ),

  getSystemStatus: (organizationId: string) =>
    apiClient.get<ApiResponse<import('@/types/report').SystemStatus>>(
      `/organizations/${organizationId}/reports/system-status`
    ),

  getInventory: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/report').InventoryLevel[]>>(
      `/organizations/${organizationId}/reports/inventory${reportQuery(params)}`
    ),

  getStockMovements: (organizationId: string, params?: import('@/types/report').ReportQuery) =>
    apiClient.get<ApiResponse<import('@/types/report').StockMovementReport[]>>(
      `/organizations/${organizationId}/reports/stock-movements${reportQuery(params)}`
    ),
};

// Inventory API (Inventur)
export const inventoryApi = {
  listCounts: (eventId: string, params?: import('@/types/inventory').QueryInventoryCountsParams) =>
    apiClient.get<ApiResponse<import('@/types/inventory').InventoryCount[]>>(
      `/events/${eventId}/inventory/counts${reportQuery(params)}`
    ),

  getCount: (eventId: string, countId: string) =>
    apiClient.get<ApiResponse<import('@/types/inventory').InventoryCount>>(
      `/events/${eventId}/inventory/counts/${countId}`
    ),

  createCount: (eventId: string, data: import('@/types/inventory').CreateInventoryCountData) =>
    apiClient.post<ApiResponse<import('@/types/inventory').InventoryCount>>(
      `/events/${eventId}/inventory/counts`,
      data
    ),

  updateCount: (eventId: string, countId: string, data: import('@/types/inventory').UpdateInventoryCountData) =>
    apiClient.patch<ApiResponse<import('@/types/inventory').InventoryCount>>(
      `/events/${eventId}/inventory/counts/${countId}`,
      data
    ),

  deleteCount: (eventId: string, countId: string) =>
    apiClient.delete(`/events/${eventId}/inventory/counts/${countId}`),

  startCount: (eventId: string, countId: string) =>
    apiClient.post<ApiResponse<import('@/types/inventory').InventoryCount>>(
      `/events/${eventId}/inventory/counts/${countId}/start`,
      {}
    ),

  completeCount: (eventId: string, countId: string) =>
    apiClient.post<ApiResponse<import('@/types/inventory').InventoryCount>>(
      `/events/${eventId}/inventory/counts/${countId}/complete`,
      {}
    ),

  cancelCount: (eventId: string, countId: string) =>
    apiClient.post<ApiResponse<import('@/types/inventory').InventoryCount>>(
      `/events/${eventId}/inventory/counts/${countId}/cancel`,
      {}
    ),

  addItem: (eventId: string, countId: string, productId: string) =>
    apiClient.post<ApiResponse<import('@/types/inventory').InventoryCountItem>>(
      `/events/${eventId}/inventory/counts/${countId}/items`,
      { productId }
    ),

  bulkAddItems: (eventId: string, countId: string, data: import('@/types/inventory').BulkAddInventoryItemsData) =>
    apiClient.post<ApiResponse<import('@/types/inventory').InventoryCountItem[]>>(
      `/events/${eventId}/inventory/counts/${countId}/items/bulk-add`,
      data
    ),

  updateItem: (eventId: string, countId: string, itemId: string, data: import('@/types/inventory').UpdateInventoryItemData) =>
    apiClient.patch<ApiResponse<import('@/types/inventory').InventoryCountItem>>(
      `/events/${eventId}/inventory/counts/${countId}/items/${itemId}`,
      data
    ),
};

/** Öffentliche Beleg-Seite (`/beleg/<token>`), ohne Anmeldung. */
export const publicReceiptsApi = {
  get: (token: string) =>
    apiClient.get<ApiResponse<import('@/types/receipt').PublicReceiptView>>(
      `/public/receipts/${encodeURIComponent(token)}`,
      { skipAuth: true }
    ),
  pdfUrl: (token: string) => `${API_URL}/public/receipts/${encodeURIComponent(token)}/pdf`,
};
