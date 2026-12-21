'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Icon, type DataColumn, type RowAction } from '@openeos/ui';
import { BadgePercent, List, Power } from 'lucide-react';

import { AdminTable, CellMain, ListAction, ListCount, ListHead } from '@/components/shared/admin-table';
import { ListEmpty, ListError, ListLoading } from '@/components/shared/list-states';
import { toast } from '@/components/shared/toast';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import { usePromoCampaigns, useSavePromoCampaign } from '@/hooks/use-promo';
import { getPathname, useRouter } from '@/i18n/routing';
import { promoCampaignState, promoPath, type PromoCampaign, type PromoCampaignState } from '@/lib/promo';

import '@/styles/admin-table-wave4.css';

import { PromoCampaignFormDialog } from './promo-campaign-form-dialog';

const STATE_BADGE: Record<PromoCampaignState, string> = {
  active: 'badge badge--success',
  inactive: 'badge badge--neutral',
  expired: 'badge badge--warning',
  full: 'badge badge--warning',
};

export function PromoCampaignsContainer() {
  const t = useTranslations('admin.promo');
  const apiErrorMessage = useApiErrorMessage();
  const locale = useLocale();
  const router = useRouter();
  const { formatDate } = useLocaleFormat();
  const { data: campaigns, isLoading, isError, refetch } = usePromoCampaigns();
  const save = useSavePromoCampaign();
  const [form, setForm] = useState<{ campaign: PromoCampaign | null } | null>(null);

  const redemptionsHref = (campaign: PromoCampaign) => `/admin/promo-campaigns/${campaign.id}`;

  const copyLink = async (campaign: PromoCampaign) => {
    // Immer der Link ohne Sprachpräfix; die Seite wählt die Sprache selbst.
    const link = `${window.location.origin}${promoPath(campaign.code)}`;
    try {
      await navigator.clipboard.writeText(link);
      toast.success(t('linkCopied'));
    } catch {
      toast.error(t('copyFailed', { link }));
    }
  };

  const toggle = (campaign: PromoCampaign) =>
    save.mutate(
      { id: campaign.id, data: { isActive: !campaign.isActive } },
      {
        onSuccess: () => toast.success(campaign.isActive ? t('turnedOff') : t('turnedOn')),
        onError: (error) => toast.error(apiErrorMessage(error)),
      },
    );

  const columns: DataColumn<PromoCampaign>[] = [
    {
      id: 'name',
      header: t('table.name'),
      mobile: 'title',
      cell: (c) => <CellMain title={c.name} titleText={c.name} sub={c.partnerName} subText={c.partnerName} />,
    },
    {
      id: 'discount',
      header: t('table.discount'),
      mobile: 'meta',
      className: 'wave4-date',
      cell: (c) => t('discountValue', { percent: c.percent, months: c.durationMonths }),
    },
    {
      id: 'code',
      header: t('table.code'),
      mobile: 'hidden',
      priority: 3,
      cell: (c) => <span className="tse-mono">{c.code}</span>,
    },
    {
      id: 'until',
      header: t('table.until'),
      mobile: 'hidden',
      priority: 2,
      cell: (c) => (c.redeemableUntil ? formatDate(c.redeemableUntil) : t('unlimited')),
    },
    {
      id: 'redemptions',
      header: t('table.redemptions'),
      mobile: 'trailing',
      num: true,
      cell: (c) =>
        c.maxRedemptions === null
          ? c.redemptions
          : t('redemptionsOf', { count: c.redemptions, max: c.maxRedemptions }),
    },
    {
      id: 'state',
      header: t('table.state'),
      mobile: 'subtitle',
      cell: (c) => {
        const state = promoCampaignState(c);
        return <span className={STATE_BADGE[state]}>{t(`state.${state}`)}</span>;
      },
    },
  ];

  const actions = (campaign: PromoCampaign): RowAction[] => [
    { id: 'copy', label: t('copyLink'), icon: 'copy', primary: true, onClick: () => void copyLink(campaign) },
    {
      id: 'redemptions',
      label: t('showRedemptions'),
      icon: <List />,
      primary: true,
      href: getPathname({ href: redemptionsHref(campaign), locale }),
      onClick: (event) => {
        event.preventDefault();
        router.push(redemptionsHref(campaign));
      },
    },
    { id: 'edit', label: t('edit'), icon: 'edit', onClick: () => setForm({ campaign }) },
    {
      id: 'toggle',
      label: campaign.isActive ? t('turnOff') : t('turnOn'),
      icon: <Power />,
      disabled: save.isPending,
      onClick: () => toggle(campaign),
    },
  ];

  return (
    <>
      {isLoading ? (
        <ListLoading />
      ) : isError || !campaigns ? (
        <ListError onRetry={() => refetch()} />
      ) : campaigns.length === 0 ? (
        <ListEmpty
          title={t('empty.title')}
          description={t('empty.description')}
          icon={<BadgePercent size={28} />}
          action={
            <button type="button" className="btn btn--primary" onClick={() => setForm({ campaign: null })}>
              {t('create')}
            </button>
          }
        />
      ) : (
        <div className="app-card app-card--flat">
          <ListHead
            actions={
              <ListAction
                variant="primary"
                label={t('create')}
                icon={<Icon name="plus" />}
                onClick={() => setForm({ campaign: null })}
              />
            }
          >
            <ListCount>{t('count', { count: campaigns.length })}</ListCount>
          </ListHead>
          <AdminTable caption={t('title')} rows={campaigns} rowKey="id" columns={columns} actions={actions} />
        </div>
      )}

      {form && <PromoCampaignFormDialog campaign={form.campaign} onClose={() => setForm(null)} />}
    </>
  );
}
