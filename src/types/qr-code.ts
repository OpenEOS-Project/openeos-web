/**
 * Tisch-QR-Codes (openeos-api `organizations/:orgId/qr-codes`). Ein Code
 * führt über `scanUrl` in den Shop der Veranstaltung, mit dem Tisch fest
 * eingestellt. `eventId: null` heißt: gilt in jeder laufenden Veranstaltung
 * mit Shop.
 */
export type QrCodeType = 'table' | 'takeaway' | 'event';

export interface QrCode {
  id: string;
  organizationId: string;
  eventId: string | null;
  code: string;
  type: QrCodeType;
  tableId: string | null;
  tableNumber: string | null;
  name: string | null;
  isActive: boolean;
  scanCount: number;
  lastScannedAt: string | null;
  createdAt: string;
  /** Adresse im QR-Code (Shop, `/t/<code>`). */
  scanUrl: string;
}

export interface CreateTableQrCodesData {
  type: 'table';
  eventId?: string;
  tableIds: string[];
}
