'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Banner, Icon, type DataColumn, type RowAction } from '@openeos/ui';
import { BadgePercent, Undo2 } from 'lucide-react';

import { AdminTable, CellMain, ListCount, ListHead } from '@/components/shared/admin-table';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import { ListEmpty, ListError, ListLoading } from '@/components/shared/list-states';
import { ModalPanel } from '@/components/shared/modal-panel';
import { toast } from '@/components/shared/toast';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import { usePromoCampaigns, usePromoRedemptions, useRemoveOrganizationDiscount } from '@/hooks/use-promo';
import { Link } from '@/i18n/routing';
import type { PromoRedemption } from '@/lib/promo';

import '@/styles/admin-table-wave4.css';

const STATUS_BADGE: Record<PromoRedemption['status'], string> = {
  active: 'badge badge--success',
  expired: 'badge badge--neutral',
  revoked: 'badge badge--error',
};

export function PromoRedemptionsContainer({ campaignId }: { campaignId: string }) {
  const t = useTranslations('admin.promo.redemptions');
  const tPromo = useTranslations('admin.promo');
  const { formatDate, formatDateTime } = useLocaleFormat();
  const campaign = usePromoCampaigns().data?.find((c) => c.id === campaignId);
  const { data: redemptions, isLoading, isError, refetch } = usePromoRedemptions(campaignId);
  const [revoking, setRevoking] = useState<PromoRedemption | null>(null);

  const hint = (r: PromoRedemption) =>
    r.possibleDuplicates.length === 0 ? null : (
      <span className="flex flex-col items-start gap-0.5 whitespace-normal" data-testid="promo-duplicate">
        <span className="badge badge--warning">{t('duplicate')}</span>
        {r.possibleDuplicates.map((d) => (
          <span key={d.id} style={{ maxWidth: 320, fontSize: 12, fontWeight: 400, color: 'var(--oe-mute)' }}>
            {t(`duplicateReason.${d.reason}`, { name: d.name })}
            {d.redeemed && ` ${t('duplicateRedeemed')}`}
          </span>
        ))}
      </span>
    );

  const columns: DataColumn<PromoRedemption>[] = [
    {
      id: 'organization',
      header: t('table.organization'),
      mobile: 'title',
      cell: (r) => (
        <>
          <CellMain
            title={r.organization.name}
            titleText={r.organization.name}
            sub={r.organization.deleted ? t('deleted') : undefined}
          />
          {/* Mobil hat die Liste keinen Platz für die Hinweis-Spalte. */}
          <span className="block md:hidden">{hint(r)}</span>
        </>
      ),
    },
    {
      id: 'date',
      header: t('table.date'),
      mobile: 'hidden',
      className: 'wave4-date',
      cell: (r) => formatDateTime(r.createdAt),
    },
    {
      id: 'discount',
      header: t('table.discount'),
      mobile: 'meta',
      className: 'wave4-date',
      cell: (r) => t('discountUntil', { percent: r.percent, date: formatDate(r.validUntil) }),
    },
    {
      id: 'status',
      header: t('table.status'),
      mobile: 'subtitle',
      cell: (r) => <span className={STATUS_BADGE[r.status]}>{t(`status.${r.status}`)}</span>,
    },
    {
      id: 'hint',
      header: t('table.hint'),
      mobile: 'hidden',
      cell: hint,
    },
  ];

  const actions = (r: PromoRedemption): RowAction[] => [
    {
      id: 'revoke',
      label: t('revoke'),
      icon: <Undo2 />,
      hidden: r.status !== 'active' || r.organization.deleted,
      onClick: () => setRevoking(r),
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div className="app-page-head">
        <div className="app-page-head__copy">
          <h1 className="app-page-head__title">{campaign?.name ?? t('title')}</h1>
          {campaign && (
            <p className="app-page-head__sub">
              {campaign.partnerName} ·{' '}
              {tPromo('discountValue', { percent: campaign.percent, months: campaign.durationMonths })}
            </p>
          )}
        </div>
        <Link href="/admin/promo-campaigns" className="btn btn--ghost">
          {t('back')}
        </Link>
      </div>

      {isLoading ? (
        <ListLoading />
      ) : isError || !redemptions ? (
        <ListError onRetry={() => refetch()} />
      ) : redemptions.length === 0 ? (
        <ListEmpty title={t('empty.title')} description={t('empty.description')} icon={<BadgePercent size={28} />} />
      ) : (
        <div className="app-card app-card--flat">
          <ListHead>
            <ListCount>{t('count', { count: redemptions.length })}</ListCount>
          </ListHead>
          <AdminTable caption={t('title')} rows={redemptions} rowKey="id" columns={columns} actions={actions} />
        </div>
      )}

      {revoking && <RevokeDialog redemption={revoking} onClose={() => setRevoking(null)} />}
    </div>
  );
}

function RevokeDialog({ redemption, onClose }: { redemption: PromoRedemption; onClose: () => void }) {
  const t = useTranslations('admin.promo.redemptions');
  const tCommon = useTranslations('common');
  const apiErrorMessage = useApiErrorMessage();
  const remove = useRemoveOrganizationDiscount();
  const close = remove.isPending ? () => {} : onClose;

  return (
    <div className="modal__overlay" onClick={close}>
      <ModalPanel titleId="promo-revoke-title" className="modal__panel--sm">
        <div className="modal__head">
          <h2 id="promo-revoke-title">{t('revokeTitle')}</h2>
          <DialogCloseButton onClick={close} />
        </div>
        <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {remove.isError && (
            <Banner tone="danger" icon={<Icon name="alert" />}>
              {apiErrorMessage(remove.error, tCommon('error'))}
            </Banner>
          )}
          <p style={{ margin: 0, fontSize: 14 }}>{t('revokeText', { name: redemption.organization.name })}</p>
        </div>
        <div className="modal__foot">
          <button type="button" className="btn btn--ghost" onClick={close} disabled={remove.isPending}>
            {tCommon('cancel')}
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={remove.isPending}
            onClick={() =>
              remove.mutate(redemption.organization.id, {
                onSuccess: () => {
                  toast.success(t('revoked'));
                  onClose();
                },
              })
            }
          >
            {t('revoke')}
          </button>
        </div>
      </ModalPanel>
    </div>
  );
}
