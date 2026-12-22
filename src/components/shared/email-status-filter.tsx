'use client';

import { useTranslations } from 'next-intl';
import { Segment } from '@openeos/ui';

import type { EmailStatus } from '@/types/admin';

/** Filter „E-Mail bestätigt?“ über den Super-Admin-Listen Benutzer und Organisationen. */
export function EmailStatusFilter({ value, onChange }: { value: EmailStatus; onChange: (value: EmailStatus) => void }) {
  const t = useTranslations('admin.emailStatus');
  return (
    <Segment<EmailStatus>
      aria-label={t('filter')}
      value={value}
      onChange={onChange}
      options={[
        { id: 'all', label: t('all') },
        { id: 'confirmed', label: t('confirmed') },
        { id: 'unconfirmed', label: t('unconfirmed') },
      ]}
    />
  );
}

export function EmailUnconfirmedBadge() {
  const t = useTranslations('admin.emailStatus');
  return (
    <span className="badge badge--warning" data-testid="email-unconfirmed">
      {t('badge')}
    </span>
  );
}
