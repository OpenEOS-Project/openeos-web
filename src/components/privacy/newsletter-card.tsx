'use client';

import { useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { SettingToggle } from '@/components/shared/setting-toggle';
import { toast } from '@/components/shared/toast';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import { privacyApi } from '@/lib/api-client';
import { topicToggleBody, type NewsletterTopic, type NewsletterTopicStatus } from '@/lib/newsletter';
import { SettingsSectionHead } from '@/app/[locale]/(dashboard)/settings/components/settings-section-head';

export const NEWSLETTER_QUERY_KEY = ['users', 'me', 'newsletter'] as const;

/**
 * Newsletter je Thema abonnieren bzw. abbestellen (Datenschutzerklärung
 * 4.5, 13.3). Je Thema bleiben Zeitpunkt und Herkunft von Einwilligung
 * und Widerruf als Nachweis gespeichert.
 */
export function NewsletterCard() {
  const t = useTranslations('privacy.newsletter');
  const tN = useTranslations('newsletter');
  const tCommon = useTranslations('common');
  const apiErrorMessage = useApiErrorMessage();
  const { formatDateTime } = useLocaleFormat();
  const queryClient = useQueryClient();
  const { data: status, isLoading } = useQuery({
    queryKey: NEWSLETTER_QUERY_KEY,
    queryFn: async () => (await privacyApi.newsletter()).data,
  });
  const update = useMutation({
    mutationFn: async ({ topic, subscribed }: { topic: NewsletterTopic; subscribed: boolean }) =>
      (await privacyApi.setNewsletter(topicToggleBody(topic, subscribed))).data,
    onSuccess: (data, { topic, subscribed }) => {
      queryClient.setQueryData(NEWSLETTER_QUERY_KEY, data);
      const name = tN(`topics.${topic}.label`);
      toast.success(subscribed ? t('subscribed', { topic: name }) : t('unsubscribed', { topic: name }));
    },
    onError: (err) => toast.error(apiErrorMessage(err, tCommon('error'))),
  });

  const proof = (entry: NewsletterTopicStatus) => {
    const parts: string[] = [];
    if (entry.optedInAt) {
      parts.push(
        t('consentedAt', {
          date: formatDateTime(entry.optedInAt),
          source: entry.optInSource ? tN(`sources.${entry.optInSource}`) : '',
        }).trim(),
      );
    }
    if (entry.optedOutAt) {
      parts.push(
        t('withdrawnAt', {
          date: formatDateTime(entry.optedOutAt),
          source: entry.optOutSource ? tN(`sources.${entry.optOutSource}`) : '',
        }).trim(),
      );
    }
    return parts.join(' · ');
  };

  return (
    <div className="app-card" data-testid="newsletter-card">
      <SettingsSectionHead icon="mail" title={t('title')} description={t('description')} />
      {(status?.topics ?? []).map((entry) => {
        const line = proof(entry);
        return (
          <div key={entry.topic} data-testid={`newsletter-topic-${entry.topic}`}>
            <SettingToggle
              label={tN(`topics.${entry.topic}.label`)}
              hint={tN(`topics.${entry.topic}.hint`)}
              checked={entry.subscribed}
              disabled={isLoading || update.isPending}
              onChange={(checked) => update.mutate({ topic: entry.topic, subscribed: checked })}
            />
            {line && (
              <p className="privacy-muted" style={{ margin: '0 0 8px' }} data-testid={`newsletter-proof-${entry.topic}`}>
                {line}
              </p>
            )}
          </div>
        );
      })}
      <p className="privacy-muted" style={{ marginTop: 12 }}>
        {t('hint')}
      </p>
      <p className="privacy-muted" style={{ marginTop: 8 }} data-testid="newsletter-service-mails">
        {tN('serviceMails')}
      </p>
      {status?.subscribed && !status.emailVerified && (
        <p className="privacy-muted" style={{ marginTop: 8 }}>{t('unverified')}</p>
      )}
    </div>
  );
}
