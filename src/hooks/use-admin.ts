import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { adminApi } from '@/lib/api-client';
import type { EmailStatus } from '@/types/admin';

export function useAdminUsers(params?: {
  search?: string;
  page?: number;
  limit?: number;
  emailStatus?: EmailStatus;
}) {
  return useQuery({
    queryKey: ['admin', 'users', params],
    queryFn: async () => {
      const response = await adminApi.listUsers(params);
      return response;
    },
  });
}

export function useAdminUser(userId: string) {
  return useQuery({
    queryKey: ['admin', 'users', userId],
    queryFn: async () => {
      const response = await adminApi.getUser(userId);
      return response.data;
    },
  });
}

export function useUnlockUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (userId: string) => adminApi.unlockUser(userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });
}

export function useAdminUpdateUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ userId, data }: { userId: string; data: { organizationLimit?: number | null } }) =>
      adminApi.updateUser(userId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });
}

export function useAdminOrganizations(params?: { search?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: ['admin', 'organizations', params],
    queryFn: async () => {
      const response = await adminApi.listOrganizations(params);
      return response;
    },
  });
}

export function useAdminStats() {
  return useQuery({
    queryKey: ['admin', 'stats', 'overview'],
    queryFn: async () => {
      const response = await adminApi.getOverviewStats();
      return response.data;
    },
  });
}

export function useAdminRevenueStats() {
  return useQuery({
    queryKey: ['admin', 'stats', 'revenue'],
    queryFn: async () => {
      const response = await adminApi.getRevenueStats();
      return response.data;
    },
  });
}

export function useAdminRecentActivity() {
  return useQuery({
    queryKey: ['admin', 'audit-logs', 'recent'],
    queryFn: async () => {
      const response = await adminApi.getAuditLogs({ limit: 10 });
      return response.data;
    },
  });
}
