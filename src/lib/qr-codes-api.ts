import { apiClient } from '@/lib/api-client';
import type { ApiResponse } from '@/types/api';
import type { CreateTableQrCodesData, QrCode } from '@/types/qr-code';

const base = (organizationId: string) => `/organizations/${organizationId}/qr-codes`;

export const qrCodesApi = {
  /** Alle Codes der Organisation (die API liefert höchstens 500 je Seite). */
  listAll: async (organizationId: string) => {
    const all: QrCode[] = [];
    for (let page = 1; ; page++) {
      const { data } = await apiClient.get<ApiResponse<QrCode[]>>(`${base(organizationId)}?limit=500&page=${page}`);
      all.push(...data);
      if (data.length < 500) return all;
    }
  },

  /** Je Tisch ein Code; Tische mit aktivem Code bleiben unverändert. */
  createForTables: (organizationId: string, data: CreateTableQrCodesData) =>
    apiClient.post<ApiResponse<QrCode[]>>(`${base(organizationId)}/bulk`, data),

  update: (organizationId: string, id: string, data: { isActive?: boolean }) =>
    apiClient.patch<ApiResponse<QrCode>>(`${base(organizationId)}/${id}`, data),

  remove: (organizationId: string, id: string) => apiClient.delete<void>(`${base(organizationId)}/${id}`),

  /**
   * QR-Code serverseitig erzeugt: PNG als Data-URL bzw. SVG-Text in `data`
   * (die API liefert `{ data, contentType }` ohne weitere Huelle).
   */
  image: (organizationId: string, id: string, format: 'png' | 'svg' = 'png') =>
    apiClient.get<{ data: string; contentType: string }>(
      `${base(organizationId)}/${id}/image?format=${format}`,
    ),
};
