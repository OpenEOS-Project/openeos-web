'use client';

import { useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';
import { Button, Icon } from '@openeos/ui';

import { ListEmpty, ListLoading } from '@/components/shared/list-states';
import { useAllEvents } from '@/hooks/use-events';
import { useQrCodes } from '@/hooks/use-qr-codes';
import { useTableAreas } from '@/hooks/use-tables';
import { OpenEosAttribution } from '@/components/shared/openeos-attribution';
import { Link } from '@/i18n/routing';
import { useAuthStore } from '@/stores/auth-store';

import { sortTables } from '../../components/table-utils';
import { codesForScope } from '../components/qr-scope';

interface CardData {
  id: string;
  label: string;
  url: string;
}

/**
 * Tischkarten zum Ausdrucken: Tischnummer groß, QR-Code, Name der
 * Veranstaltung (bzw. des Vereins) und eine kurze Anleitung. Gedruckt
 * wird mit dem Browser (Drucken bzw. „Als PDF speichern“); alles außer dem
 * Bogen blendet das Druck-CSS aus.
 */
export function QrPrintSheet() {
  const t = useTranslations('tableQr.print');
  const search = useSearchParams();
  const scope = search.get('scope') || 'all';
  const organization = useAuthStore((s) => s.currentOrganization);
  const organizationId = organization?.organizationId ?? '';
  const areasQuery = useTableAreas(organizationId);
  const codesQuery = useQrCodes(organizationId);
  const { data: events } = useAllEvents(organizationId);

  const heading =
    scope === 'all'
      ? (organization?.organization?.name ?? '')
      : (events?.find((e) => e.id === scope)?.name ?? organization?.organization?.name ?? '');

  const cards: CardData[] = useMemo(() => {
    const codes = codesForScope(codesQuery.data ?? [], scope);
    return (areasQuery.data ?? []).flatMap((area) =>
      sortTables(area.tables).flatMap((table) => {
        const code = table.isActive ? codes.get(table.id) : undefined;
        return code ? [{ id: code.id, label: table.label, url: code.scanUrl }] : [];
      }),
    );
  }, [areasQuery.data, codesQuery.data, scope]);

  if (areasQuery.isLoading || codesQuery.isLoading) return <ListLoading />;

  return (
    <div className="qr-print">
      <div className="qr-print__bar">
        <Link href="/tables/qr-codes" className="qr-codes__back">
          ← {t('back')}
        </Link>
        <p className="qr-print__info">{t('info', { count: cards.length })}</p>
        <Button variant="primary" onClick={() => window.print()} disabled={cards.length === 0} data-testid="qr-print-now">
          <Icon name="printer" />
          {t('print')}
        </Button>
      </div>

      {cards.length === 0 ? (
        <ListEmpty title={t('empty')} description={t('emptyHint')} />
      ) : (
        <div className="qr-print__sheet" data-testid="qr-print-sheet">
          {cards.map((card) => (
            <article key={card.id} className="qr-card">
              <p className="qr-card__event">{heading}</p>
              <p className="qr-card__kicker">{t('table')}</p>
              <p className="qr-card__label">{card.label}</p>
              <QRCodeSVG value={card.url} level="Q" marginSize={0} className="qr-card__qr" title={t('qrTitle', { label: card.label })} />
              <p className="qr-card__steps">{t('steps')}</p>
              <p className="qr-card__hint">{t('hint')}</p>
              <OpenEosAttribution className="qr-card__brand" />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
