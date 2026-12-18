'use client';

import { useMemo, useState } from 'react';

import { useLocale, useTranslations } from 'next-intl';

import { Icon, type DataColumn } from '@openeos/ui';

import { AdminTable } from '@/components/shared/admin-table';
import { CountrySelect } from '@/components/shared/country-select';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import { ListEmpty, ListError, ListLoading } from '@/components/shared/list-states';

import { useAdminTaxRates, useCloseTaxRate, useCreateTaxRate } from '@/hooks/use-admin-tax-rates';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';

import {
  ADMIN_TAX_LABEL_ORDER,
  REPLACES_NONE,
  adminTaxRatesUnsupported,
  adminToday,
  buildCloseTaxRateBody,
  buildCreateTaxRateBody,
  canCloseTaxRate,
  groupTaxRatesByCountry,
  taxRateSeries,
  taxRateStatus,
  type AdminTaxRate,
  type TaxRateStatus,
} from '@/lib/admin-tax-rates';
import { countryName } from '@/lib/countries';
import { parseDayKey } from '@/utils/calendar-date';

import '@/styles/admin-table-wave4.css';

const statusBadge: Record<TaxRateStatus, string> = {
  upcoming: 'badge badge--info',
  open: 'badge badge--success',
  closed: 'badge badge--neutral',
};

type Dialog = { kind: 'create'; prefill?: AdminTaxRate } | { kind: 'close'; rate: AdminTaxRate } | null;

/**
 * Super-Admin: Umsatzsteuersätze je Land. Sätze werden nie bearbeitet oder
 * gelöscht (Belege verweisen auf sie): man legt einen Nachfolger an (der
 * offene Satz derselben Art endet dann zu dessen Beginn) oder beendet einen.
 */
export function AdminTaxRatesContainer() {
  const t = useTranslations('admin.taxRates');
  const locale = useLocale();
  const query = useAdminTaxRates();
  const [dialog, setDialog] = useState<Dialog>(null);

  const groups = useMemo(() => groupTaxRatesByCountry(query.data ?? []), [query.data]);
  const today = adminToday();

  if (query.isLoading) return <ListLoading />;
  if (query.isError && adminTaxRatesUnsupported(query.error)) {
    return (
      <ListEmpty
        title={t('unsupported.title')}
        description={t('unsupported.description')}
        icon={<Icon name="shield" size={28} />}
      />
    );
  }
  if (query.isError) return <ListError onRetry={() => query.refetch()} />;

  const dayFormat = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
  const formatDay = (key: string) => dayFormat.format(parseDayKey(key));
  const rateFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

  const columns: DataColumn<AdminTaxRate>[] = [
    {
      id: 'label',
      header: t('columns.label'),
      mobile: 'title',
      cell: (rate) => t(`labels.${rate.labelKey}`),
    },
    {
      id: 'rate',
      header: t('columns.rate'),
      mobile: 'subtitle',
      num: true,
      cell: (rate) => `${rateFormat.format(rate.rate)} %`,
    },
    {
      id: 'validFrom',
      header: t('columns.validFrom'),
      mobile: 'meta',
      cell: (rate) => formatDay(rate.validFrom),
    },
    {
      id: 'validTo',
      header: t('columns.validTo'),
      mobile: 'meta',
      cell: (rate) => (rate.validTo ? formatDay(rate.validTo) : t('openEnded')),
    },
    {
      id: 'status',
      header: t('columns.status'),
      mobile: 'meta',
      cell: (rate) => {
        const status = taxRateStatus(rate, today);
        return <span className={statusBadge[status]}>{t(`status.${status}`)}</span>;
      },
    },
    {
      id: 'actions',
      header: t('columns.actions'),
      mobile: 'trailing',
      align: 'end',
      cell: (rate) => (
        <span style={{ display: 'inline-flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            data-testid={`tax-rate-successor-${rate.id}`}
            onClick={() => setDialog({ kind: 'create', prefill: rate })}
          >
            {t('createSuccessor')}
          </button>
          {canCloseTaxRate(rate) && (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              data-testid={`tax-rate-close-${rate.id}`}
              onClick={() => setDialog({ kind: 'close', rate })}
            >
              {t('close')}
            </button>
          )}
        </span>
      ),
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          className="btn btn--primary"
          data-testid="tax-rate-new"
          onClick={() => setDialog({ kind: 'create' })}
        >
          {t('newRate')}
        </button>
      </div>

      {groups.length === 0 ? (
        <ListEmpty
          title={t('empty.title')}
          description={t('empty.description')}
          icon={<Icon name="shield" size={28} />}
        />
      ) : (
        groups.map((group) => (
          <div key={group.country} className="app-card app-card--flat" data-testid={`tax-rates-${group.country}`}>
            <div className="app-card__head" style={{ borderBottom: 'none' }}>
              <h2 className="app-card__title">
                {countryName(group.country, locale)} ({group.country})
              </h2>
            </div>
            <AdminTable
              caption={countryName(group.country, locale)}
              rows={group.rates}
              rowKey="id"
              columns={columns}
            />
          </div>
        ))
      )}

      {dialog?.kind === 'create' && (
        <CreateRateModal prefill={dialog.prefill} allRates={query.data ?? []} today={today} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'close' && (
        <CloseRateModal rate={dialog.rate} today={today} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

function CreateRateModal({
  prefill,
  allRates,
  today,
  onClose,
}: {
  prefill?: AdminTaxRate;
  allRates: AdminTaxRate[];
  today: string;
  onClose: () => void;
}) {
  const t = useTranslations('admin.taxRates');
  const tRoot = useTranslations();
  const locale = useLocale();
  const apiErrorMessage = useApiErrorMessage();
  const create = useCreateTaxRate();
  const [country, setCountry] = useState(prefill?.country ?? '');
  const [labelKey, setLabelKey] = useState<string>(prefill?.labelKey ?? 'standard');
  const [rateText, setRateText] = useState(prefill ? String(prefill.rate) : '');
  const [validFrom, setValidFrom] = useState('');
  // Vorbelegt mit dem Satz, dessen Nachfolger angelegt wird.
  const [replaces, setReplaces] = useState(prefill?.id ?? '');
  const [error, setError] = useState<string | null>(null);

  const existing = taxRateSeries(allRates, country, labelKey);
  const dayFormat = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
  const rateFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const day = (key: string) => dayFormat.format(parseDayKey(key));

  function submit() {
    const result = buildCreateTaxRateBody({ country, rateText, labelKey, validFrom, existing, replaces }, today);
    if (!result.ok) {
      setError(t(`errors.${result.error}`));
      return;
    }
    setError(null);
    create.mutate(result.body, {
      onSuccess: onClose,
      onError: (err) => setError(apiErrorMessage(err, tRoot('errors.generic'))),
    });
  }

  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div
        className="modal__box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tax-rate-create-title"
        data-testid="tax-rate-create-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal__head">
          <div>
            <div className="modal__title" id="tax-rate-create-title">
              {t('createSuccessor')}
            </div>
            <div className="modal__sub">{t('successorHint')}</div>
          </div>
          <DialogCloseButton onClick={onClose} />
        </div>

        <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="auth-field">
            <label className="auth-field__label" htmlFor="tax-rate-country">
              {t('fields.country')}
            </label>
            <CountrySelect id="tax-rate-country" value={country} onChange={setCountry} />
          </div>
          <div className="auth-field">
            <label className="auth-field__label" htmlFor="tax-rate-label">
              {t('fields.labelKey')}
            </label>
            <select
              id="tax-rate-label"
              className="select"
              value={labelKey}
              onChange={(e) => setLabelKey(e.target.value)}
              data-testid="tax-rate-label"
            >
              {ADMIN_TAX_LABEL_ORDER.map((key) => (
                <option key={key} value={key}>
                  {t(`labels.${key}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="auth-field">
            <label className="auth-field__label" htmlFor="tax-rate-rate">
              {t('fields.rate')}
            </label>
            <input
              id="tax-rate-rate"
              className="input"
              inputMode="decimal"
              value={rateText}
              onChange={(e) => setRateText(e.target.value)}
              data-testid="tax-rate-rate"
              style={{ maxWidth: 140 }}
            />
          </div>
          <div className="auth-field">
            <label className="auth-field__label" htmlFor="tax-rate-valid-from">
              {t('fields.validFrom')}
            </label>
            <input
              id="tax-rate-valid-from"
              className="input"
              type="date"
              required
              min={today}
              value={validFrom}
              onChange={(e) => setValidFrom(e.target.value)}
              data-testid="tax-rate-valid-from"
              style={{ maxWidth: 180 }}
            />
          </div>
          {existing.length > 0 && (
            <div className="auth-field">
              <label className="auth-field__label" htmlFor="tax-rate-replaces">
                {t('fields.replaces')}
              </label>
              <select
                id="tax-rate-replaces"
                className="select"
                required
                value={replaces === REPLACES_NONE || existing.some((r) => r.id === replaces) ? replaces : ''}
                onChange={(e) => setReplaces(e.target.value)}
                data-testid="tax-rate-replaces"
              >
                <option value="" disabled>
                  {t('replaces.choose')}
                </option>
                {existing.map((r) => (
                  <option key={r.id} value={r.id}>
                    {t('replaces.option', {
                      rate: rateFormat.format(r.rate),
                      from: day(r.validFrom),
                      to: r.validTo ? day(r.validTo) : t('openEnded'),
                    })}
                  </option>
                ))}
                <option value={REPLACES_NONE}>{t('replaces.none')}</option>
              </select>
            </div>
          )}
          {error && (
            <p role="alert" style={{ fontSize: 13, color: 'var(--danger)', margin: 0 }}>
              {error}
            </p>
          )}
        </div>

        <div className="modal__foot">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            {tRoot('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={submit}
            disabled={create.isPending}
            data-testid="tax-rate-create-submit"
          >
            {create.isPending ? tRoot('common.saving') : t('createSuccessor')}
          </button>
        </div>
      </div>
    </div>
  );
}

function CloseRateModal({ rate, today, onClose }: { rate: AdminTaxRate; today: string; onClose: () => void }) {
  const t = useTranslations('admin.taxRates');
  const tRoot = useTranslations();
  const locale = useLocale();
  const apiErrorMessage = useApiErrorMessage();
  const close = useCloseTaxRate();
  const [validTo, setValidTo] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const result = buildCloseTaxRateBody(rate, validTo, today);
    if (!result.ok) {
      setError(t(`errors.${result.error}`));
      return;
    }
    setError(null);
    close.mutate(
      { id: rate.id, body: result.body },
      {
        onSuccess: onClose,
        onError: (err) => setError(apiErrorMessage(err, tRoot('errors.generic'))),
      },
    );
  }

  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div
        className="modal__box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tax-rate-close-title"
        data-testid="tax-rate-close-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal__head">
          <div>
            <div className="modal__title" id="tax-rate-close-title">
              {t('closeTitle')}
            </div>
            <div className="modal__sub">
              {t('closeText', {
                country: countryName(rate.country, locale),
                label: t(`labels.${rate.labelKey}`),
                rate: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(rate.rate),
              })}
            </div>
          </div>
          <DialogCloseButton onClick={onClose} />
        </div>

        <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="auth-field">
            <label className="auth-field__label" htmlFor="tax-rate-valid-to">
              {t('fields.validTo')}
            </label>
            <input
              id="tax-rate-valid-to"
              className="input"
              type="date"
              required
              min={today}
              value={validTo}
              onChange={(e) => setValidTo(e.target.value)}
              data-testid="tax-rate-valid-to"
              style={{ maxWidth: 180 }}
            />
          </div>
          {error && (
            <p role="alert" style={{ fontSize: 13, color: 'var(--danger)', margin: 0 }}>
              {error}
            </p>
          )}
        </div>

        <div className="modal__foot">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            {tRoot('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={submit}
            disabled={close.isPending}
            data-testid="tax-rate-close-submit"
          >
            {close.isPending ? tRoot('common.saving') : t('closeConfirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
