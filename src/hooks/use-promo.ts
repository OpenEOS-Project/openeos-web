import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { adminApi, promoApi } from '@/lib/api-client';
import type { PromoCampaign, PromoCampaignInput } from '@/lib/promo';

const CAMPAIGNS = ['admin', 'promo-campaigns'] as const;

export function usePromoOffer(code: string) {
  return useQuery({
    queryKey: ['promo', code],
    queryFn: async () => (await promoApi.offer(code)).data,
    retry: 1,
  });
}

export function usePromoOrganizations(code: string, enabled: boolean) {
  return useQuery({
    queryKey: ['promo', code, 'organizations'],
    queryFn: async () => (await promoApi.organizations(code)).data,
    enabled,
  });
}

export function useRedeemPromo(code: string) {
  return useMutation({
    mutationFn: async (organizationId: string) => (await promoApi.redeem(organizationId, code)).data,
  });
}

export function usePromoCampaigns() {
  return useQuery({
    queryKey: CAMPAIGNS,
    queryFn: async () => (await adminApi.listPromoCampaigns()).data,
  });
}

export function useSavePromoCampaign() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id?: string; data: Partial<PromoCampaignInput> }): Promise<PromoCampaign> =>
      id
        ? (await adminApi.updatePromoCampaign(id, data)).data
        : (await adminApi.createPromoCampaign(data as PromoCampaignInput)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CAMPAIGNS }),
  });
}

export function usePromoRedemptions(id: string) {
  return useQuery({
    queryKey: [...CAMPAIGNS, id, 'redemptions'],
    queryFn: async () => (await adminApi.listPromoRedemptions(id)).data,
  });
}

export function useRemoveOrganizationDiscount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (organizationId: string) => adminApi.removeOrganizationDiscount(organizationId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CAMPAIGNS }),
  });
}
