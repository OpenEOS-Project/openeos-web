'use client';

import { useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { NewsletterCard } from '@/components/privacy/newsletter-card';
import { useDeployment } from '@/components/providers/setup-provider';
import { SettingToggle } from '@/components/shared/setting-toggle';
import { ListLoading } from '@/components/shared/list-states';
import { toast } from '@/components/shared/toast';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { usePreferences } from '@/hooks/use-user-settings';
import { userSettingsApi } from '@/lib/api-client';
import { useAuthStore } from '@/stores/auth-store';
import type { EventReminderPreferences, UserPreferences } from '@/types/settings';

import { SettingsSectionHead } from './settings-section-head';

type ReminderKey = keyof EventReminderPreferences;

const PREFERENCES_QUERY_KEY = ['user', 'preferences'] as const;

/**
 * Alle Mails von OpenEOS an einem Ort, nur für die angemeldete Person:
 *
 * 1. Erinnerungen zu Veranstaltungen, je Mail ein Schalter. Sie gehen nur
 *    an Admins; früher gab es dafür zusätzlich Schalter der Organisation
 *    und einen Hauptschalter „E-Mail-Benachrichtigungen“, der nur diese
 *    Mails steuerte. Beides hat die API in diese Schalter übernommen.
 *    „Noch nicht freigeschaltet“ gibt es nur mit Abrechnung.
 * 2. Newsletter je Thema.
 * 3. Hinweis: Pflichtmails kommen immer.
 */
export function NotificationsSection() {
  const t = useTranslations('settings.notifications');
  const tN = useTranslations('newsletter');
  const tCommon = useTranslations('common');
  const apiErrorMessage = useApiErrorMessage();
  const deployment = useDeployment();
  const organizations = useAuthStore((s) => s.organizations);
  const queryClient = useQueryClient();
  const { data: preferences, isLoading } = usePreferences();

  const update = useMutation({
    mutationFn: async (patch: Partial<EventReminderPreferences>) =>
      (await userSettingsApi.updatePreferences({ notifications: { reminders: patch } })).data,
    // Sofort umschalten; bei einem Fehler zurück auf den letzten Stand.
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: PREFERENCES_QUERY_KEY });
      const previous = queryClient.getQueryData<UserPreferences>(PREFERENCES_QUERY_KEY);
      if (previous) {
        queryClient.setQueryData<UserPreferences>(PREFERENCES_QUERY_KEY, {
          ...previous,
          notifications: {
            ...previous.notifications,
            reminders: { ...previous.notifications?.reminders, ...patch },
          },
        });
      }
      return { previous };
    },
    onSuccess: (data) => {
      queryClient.setQueryData(PREFERENCES_QUERY_KEY, data);
      toast.success(t('saved'));
    },
    onError: (err, _patch, context) => {
      if (context?.previous) queryClient.setQueryData(PREFERENCES_QUERY_KEY, context.previous);
      toast.error(apiErrorMessage(err, tCommon('error')));
    },
  });

  // Erinnerungen bekommen nur Admins — irgendeiner Organisation.
  const isAdminSomewhere = organizations.some((o) => o.role === 'admin');
  const reminders = preferences?.notifications?.reminders ?? {};
  const keys: ReminderKey[] = [
    'weekBefore',
    'dayBefore',
    'afterEvent',
    ...(deployment.billingEnabled ? (['notBooked'] as ReminderKey[]) : []),
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="app-card" data-testid="event-reminders">
        <SettingsSectionHead icon="bell" title={t('reminders.title')} description={t('reminders.description')} />
        {isLoading ? (
          <ListLoading />
        ) : isAdminSomewhere ? (
          <div className="oe-setting-list">
            {keys.map((key) => (
              <SettingToggle
                key={key}
                flush
                label={t(`reminders.${key}.label`)}
                hint={t(`reminders.${key}.hint`)}
                checked={reminders[key] !== false}
                disabled={update.isPending}
                onChange={(value) => update.mutate({ [key]: value })}
              />
            ))}
          </div>
        ) : (
          <p className="privacy-muted" style={{ margin: 0 }} data-testid="event-reminders-admins-only">
            {t('reminders.adminsOnly')}
          </p>
        )}
      </div>

      <NewsletterCard />

      <div className="app-card" data-testid="service-mails">
        <SettingsSectionHead icon="shield-check" title={t('serviceMails.title')} description={tN('serviceMails')} />
      </div>
    </div>
  );
}
