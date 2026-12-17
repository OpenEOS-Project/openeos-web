'use client';

import { useState } from 'react';

import { useLocale, useTranslations } from 'next-intl';

import { useDeployment } from '@/components/providers/setup-provider';
import { toast } from '@/components/shared/toast';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useSetTaxNotificationMandate, useTaxNotificationMandate } from '@/hooks/use-legal';
import { useLocaleFormat } from '@/hooks/use-locale-format';

import { taxNotificationDocsUrl } from '@/lib/tax-notification';

/**
 * Auftrag an OpenEOS, die Mitteilung über elektronische
 * Aufzeichnungssysteme (§ 146a Abs. 4 AO) zu übermitteln: Stand, wer/wann,
 * erteilen oder widerrufen. Nach dem Widerruf meldet der Verein selbst,
 * bis er den Auftrag wieder erteilt (der nächste Kauf mit Cloud-TSE fragt erneut).
 * Ohne automatische Kassenmeldung (`automatic: false`) nur ein neutraler
 * Hinweis zum selbst Melden; erteilen lässt sich dann nichts, ein
 * bestehender Auftrag bleibt sichtbar und widerrufbar.
 * Nur für Admins (die API verlangt die Rolle).
 */
export function TaxNotificationMandateBlock({
  organizationId,
  canEdit,
}: {
  organizationId: string;
  canEdit: boolean;
}) {
  const t = useTranslations('settings.organizationTax.mandate');
  const locale = useLocale();
  const apiErrorMessage = useApiErrorMessage();
  const { formatDateTime } = useLocaleFormat();
  const query = useTaxNotificationMandate(canEdit ? organizationId : undefined);
  const mutation = useSetTaxNotificationMandate(organizationId);
  const [confirmGrant, setConfirmGrant] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const selfHosted = useDeployment().mode === 'selfhosted';

  if (!canEdit || !query.data) return null;
  const mandate = query.data;
  // Fehlt bei älteren API-Ständen: wie bisher mit Auftrag.
  const automatic = mandate.automatic !== false;

  const change = (grant: boolean) =>
    mutation.mutate(
      { grant, ...(grant ? { version: mandate.version } : {}) },
      {
        onSuccess: () => {
          setConfirmGrant(false);
          setConfirmRevoke(false);
          toast.success(t(grant ? 'granted' : 'revoked'));
        },
        onError: (error) => toast.error(apiErrorMessage(error, t('failed'))),
      }
    );

  return (
    <div
      data-testid="settings-tax-mandate"
      style={{
        marginTop: 20,
        paddingTop: 16,
        borderTop: '1px solid color-mix(in oklab, var(--ink) 6%, transparent)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        fontSize: 13,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 14 }}>{t('title')}</b>
        <span
          className={`badge ${mandate.status === 'granted' ? 'badge--success' : mandate.status === 'revoked' ? 'badge--warning' : 'badge--neutral'}`}
          data-testid="settings-tax-mandate-status"
        >
          {t(`status.${mandate.status}`)}
        </span>
      </div>
      <p style={{ margin: 0, color: 'color-mix(in oklab, var(--ink) 70%, transparent)' }}>
        {!automatic
          ? selfHosted
            ? t('manualSelfHostedText')
            : t('manualText')
          : mandate.status === 'granted'
            ? t('grantedText')
            : mandate.status === 'revoked'
              ? t('revokedText')
              : t('noneText')}
      </p>
      {mandate.current && (
        <p
          style={{
            margin: 0,
            fontSize: 12,
            color: 'color-mix(in oklab, var(--ink) 55%, transparent)',
          }}
        >
          {t(mandate.current.action === 'granted' ? 'grantedBy' : 'revokedBy', {
            email: mandate.current.userEmail,
            date: formatDateTime(mandate.current.at),
          })}
        </p>
      )}

      {automatic &&
        mandate.status !== 'granted' &&
        (confirmGrant ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <blockquote
              style={{
                margin: 0,
                padding: '10px 12px',
                borderRadius: 8,
                background: 'color-mix(in oklab, var(--ink) 4%, var(--paper))',
              }}
            >
              {mandate.text}
            </blockquote>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => change(true)}
                disabled={mutation.isPending}
                data-testid="settings-tax-mandate-confirm"
              >
                {t('confirmGrant')}
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => setConfirmGrant(false)}
              >
                {t('cancel')}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => setConfirmGrant(true)}
              data-testid="settings-tax-mandate-grant"
            >
              {t('grant')}
            </button>
          </div>
        ))}

      {mandate.status === 'granted' &&
        (confirmRevoke ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span>{automatic ? t('revokeConfirmText') : t('revokeConfirmTextManual')}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn--danger btn--sm"
                onClick={() => change(false)}
                disabled={mutation.isPending}
                data-testid="settings-tax-mandate-revoke-confirm"
              >
                {t('confirmRevoke')}
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => setConfirmRevoke(false)}
              >
                {t('cancel')}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => setConfirmRevoke(true)}
              data-testid="settings-tax-mandate-revoke"
            >
              {t('revoke')}
            </button>
          </div>
        ))}

      <a
        href={taxNotificationDocsUrl(locale)}
        target="_blank"
        rel="noreferrer"
        style={{ fontSize: 12 }}
      >
        {t('docs')}
      </a>
    </div>
  );
}
