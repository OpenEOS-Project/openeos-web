'use client';

import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';

import { ConfirmDialog, useRefreshCurrentOrganization } from '@/components/shared/operating-mode-notices';
import { toast } from '@/components/shared/toast';
import { useOrgCapability } from '@/hooks/use-api-capability';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useOrgCurrency } from '@/hooks/use-org-currency';
import { useTaxRates } from '@/hooks/use-tax-rates';
import { organizationsApi } from '@/lib/api-client';
import { vatDialogRates, vatDialogTextKeys, vatRatesText } from '@/lib/vat-status';

interface VatStatusDialogProps {
  organizationId: string;
  /** Neuer Status: true = Kleinunternehmer, false = umsatzsteuerpflichtig. */
  vatExempt: boolean;
  /** Land der Organisation: bestimmt Steuersätze und Hinweise im Text. */
  country?: string | null;
  onClose: () => void;
}

/**
 * Steuerstatus mit Cloud-TSE wechseln: OpenEOS erstellt zuerst einen
 * Kassenabschluss, damit alle bisherigen Vorgänge mit dem alten Status
 * abgeschlossen sind (DSFinV-K), dann gilt ab sofort der neue.
 */
export function VatStatusDialog({ organizationId, vatExempt, country, onClose }: VatStatusDialogProps) {
  const t = useTranslations('settings.organizationGeneral.vatStatus');
  const apiErrorMessage = useApiErrorMessage();
  const refresh = useRefreshCurrentOrganization();
  const locale = useLocale();
  const { intlLocale } = useOrgCurrency();
  /* Sätze des Landes (src/lib/vat-status.ts): mit der Fähigkeit `tax-rates`
     von der API (`?scope=country`, auch solange die Organisation noch
     steuerbefreit ist), sonst wie bisher aus der festen Liste. Die Schweiz
     schreibt sie schweizerisch („8.1 %“), sonst wie bisher nach der Sprache. */
  const capable = useOrgCapability('tax-rates');
  const { data: countryRates } = useTaxRates(capable ? organizationId : undefined, 'country');
  const swiss = (country ?? '').trim().toUpperCase() === 'CH';
  const rates = vatRatesText(
    vatDialogRates({ capable, apiRates: countryRates, country }),
    swiss ? intlLocale : locale,
  );
  /* Texte je Land: eigene Texte für die Schweiz, Grenzen nur für Deutschland. */
  const keys = vatDialogTextKeys(vatExempt ? 'toExempt' : 'toLiable', country, rates !== null);

  const change = useMutation({
    mutationFn: async () => (await organizationsApi.changeVatStatus(organizationId, vatExempt)).data,
    onSuccess: async (result) => {
      await refresh().catch(() => undefined);
      const numbers = result.closings.map((closing) => `Z${closing.zNr}`).join(', ');
      if (!result.changed) toast.success(t('unchanged'));
      else if (numbers) toast.success(t('changedWithClosing', { numbers }));
      else toast.success(t('changed'));
      onClose();
    },
    onError: (error) => toast.error(apiErrorMessage(error, t('failed'))),
  });

  return (
    <ConfirmDialog
      id="vat-status-dialog"
      title={t(keys.title)}
      confirmLabel={t(keys.confirm)}
      pending={change.isPending}
      onConfirm={() => change.mutate()}
      onCancel={onClose}
    >
      <p>{t('closingFirst')}</p>
      <p>{rates ? t(keys.effect, { rates }) : t(keys.effect)}</p>
      {keys.limits && <p>{t(keys.limits)}</p>}
      <p className="mode-dialog__muted">{t('logged')}</p>
    </ConfirmDialog>
  );
}
