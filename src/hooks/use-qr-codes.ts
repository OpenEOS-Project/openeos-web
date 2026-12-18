'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { qrCodesApi } from '@/lib/qr-codes-api';
import type { CreateTableQrCodesData } from '@/types/qr-code';

export const qrCodeKeys = {
  all: ['qrCodes'] as const,
  list: (organizationId: string) => [...qrCodeKeys.all, organizationId] as const,
};

export function useQrCodes(organizationId: string) {
  return useQuery({
    queryKey: qrCodeKeys.list(organizationId),
    queryFn: () => qrCodesApi.listAll(organizationId),
    enabled: !!organizationId,
  });
}

function useInvalidate(organizationId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: qrCodeKeys.list(organizationId) });
}

export function useCreateTableQrCodes(organizationId: string) {
  const invalidate = useInvalidate(organizationId);
  return useMutation({
    mutationFn: async (data: Omit<CreateTableQrCodesData, 'type'>) =>
      (await qrCodesApi.createForTables(organizationId, { type: 'table', ...data })).data,
    onSuccess: invalidate,
    retry: false,
  });
}

export function useUpdateQrCode(organizationId: string) {
  const invalidate = useInvalidate(organizationId);
  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) =>
      (await qrCodesApi.update(organizationId, id, { isActive })).data,
    onSuccess: invalidate,
  });
}

export function useDeleteQrCode(organizationId: string) {
  const invalidate = useInvalidate(organizationId);
  return useMutation({
    mutationFn: (id: string) => qrCodesApi.remove(organizationId, id),
    onSuccess: invalidate,
  });
}
