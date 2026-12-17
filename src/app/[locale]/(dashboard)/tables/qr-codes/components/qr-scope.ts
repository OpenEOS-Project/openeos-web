import type { QrCode } from '@/types/qr-code';

/** `all`: Codes für jede laufende Veranstaltung, sonst eine Event-ID. */
export type QrScope = 'all' | string;

/** Aktive Tisch-QR-Codes eines Geltungsbereichs, je Tisch (der neueste). */
export function codesForScope(codes: QrCode[], scope: QrScope): Map<string, QrCode> {
  const byTable = new Map<string, QrCode>();
  const sorted = [...codes].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const code of sorted) {
    if (code.type !== 'table' || !code.isActive || !code.tableId) continue;
    if (scope === 'all' ? code.eventId !== null : code.eventId !== scope) continue;
    byTable.set(code.tableId, code);
  }
  return byTable;
}
