'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Badge, Banner, Button, Card, CardBody, Icon, Select, type DataColumn, type RowAction } from '@openeos/ui';

import { AdminTable } from '@/components/shared/admin-table';
import { ListEmpty, ListError, ListLoading } from '@/components/shared/list-states';
import { ShopPaymentWarning } from '@/components/shared/shop-payment-warning';
import { toast } from '@/components/shared/toast';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useAllEvents } from '@/hooks/use-events';
import { useCreateTableQrCodes, useDeleteQrCode, useQrCodes } from '@/hooks/use-qr-codes';
import { useTableAreas } from '@/hooks/use-tables';
import { Link, useRouter } from '@/i18n/routing';
import { qrCodesApi } from '@/lib/qr-codes-api';
import { useAuthStore } from '@/stores/auth-store';
import type { QrCode } from '@/types/qr-code';
import type { DiningTable, TableArea } from '@/types/table';

import { ConfirmDialog } from '../../components/tables-dialogs';
import { sortTables } from '../../components/table-utils';
import { codesForScope, type QrScope } from './qr-scope';

interface Row {
  table: DiningTable;
  area: TableArea;
  code: QrCode | null;
}

/**
 * Tisch-QR-Codes: je Tisch ein Code, der in den Shop der Veranstaltung
 * führt — mit diesem Tisch fest eingestellt. Codes gelten für jede
 * laufende Veranstaltung mit Shop (Standard, einmal drucken) oder nur für
 * eine bestimmte Veranstaltung.
 */
export function QrCodesContainer() {
  const t = useTranslations('tableQr');
  const errorMessage = useApiErrorMessage();
  const organizationId = useAuthStore((s) => s.currentOrganization?.organizationId) ?? '';
  const areasQuery = useTableAreas(organizationId);
  const codesQuery = useQrCodes(organizationId);
  const { data: events } = useAllEvents(organizationId);
  const createCodes = useCreateTableQrCodes(organizationId);
  const deleteCode = useDeleteQrCode(organizationId);
  const [scope, setScope] = useState<QrScope>('all');
  const [deleting, setDeleting] = useState<Row | null>(null);
  const router = useRouter();

  const shopEvents = events ?? [];
  const scopedCodes = useMemo(() => codesForScope(codesQuery.data ?? [], scope), [codesQuery.data, scope]);
  const rows: Row[] = useMemo(
    () =>
      (areasQuery.data ?? []).flatMap((area) =>
        sortTables(area.tables)
          .filter((table) => table.isActive)
          .map((table) => ({ table, area, code: scopedCodes.get(table.id) ?? null })),
      ),
    [areasQuery.data, scopedCodes],
  );
  const missing = rows.filter((r) => !r.code);
  const withCode = rows.length - missing.length;

  const create = (tables: DiningTable[]) =>
    createCodes.mutate(
      { tableIds: tables.map((x) => x.id), eventId: scope === 'all' ? undefined : scope },
      {
        onSuccess: (created) => toast.success(t('created', { count: created.length })),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );

  const download = async (row: Row) => {
    if (!row.code) return;
    try {
      const image = await qrCodesApi.image(organizationId, row.code.id, 'png');
      const link = document.createElement('a');
      link.href = image.data;
      link.download = `tisch-${row.table.label}.png`;
      link.click();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const copy = async (row: Row) => {
    if (!row.code) return;
    try {
      await navigator.clipboard.writeText(row.code.scanUrl);
      toast.success(t('linkCopied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  };

  if (areasQuery.isLoading || codesQuery.isLoading) return <ListLoading />;
  if (areasQuery.isError || codesQuery.isError) {
    return (
      <ListError
        message={errorMessage(areasQuery.error ?? codesQuery.error)}
        onRetry={() => {
          void areasQuery.refetch();
          void codesQuery.refetch();
        }}
      />
    );
  }

  const columns: DataColumn<Row>[] = [
    {
      id: 'table',
      header: t('columns.table'),
      mobile: 'title',
      cell: ({ table }) => <b>{table.label}</b>,
    },
    { id: 'area', header: t('columns.area'), mobile: 'meta', cell: ({ area }) => area.name },
    {
      id: 'code',
      header: t('columns.code'),
      mobile: 'meta',
      cell: ({ code }) =>
        code ? <code className="qr-codes__code">{code.code}</code> : <Badge tone="warn" className="qr-codes__none">{t('noCode')}</Badge>,
    },
    {
      id: 'scans',
      header: t('columns.scans'),
      num: true,
      priority: 2,
      cell: ({ code }) => (code ? code.scanCount : '–'),
    },
  ];

  const actions = (row: Row): RowAction[] =>
    row.code
      ? [
          { id: 'download', label: t('actions.download'), icon: 'download', onClick: () => void download(row) },
          { id: 'copy', label: t('actions.copy'), icon: 'copy', onClick: () => void copy(row) },
          { id: 'delete', label: t('actions.delete'), icon: 'trash', danger: true, onClick: () => setDeleting(row) },
        ]
      : [
          {
            id: 'create',
            label: t('actions.create'),
            icon: 'qr',
            primary: true,
            disabled: createCodes.isPending,
            onClick: () => create([row.table]),
          },
        ];

  const printHref = `/tables/qr-codes/print?scope=${encodeURIComponent(scope)}`;

  return (
    <div className="qr-codes">
      <Banner tone="info" title={t('howTitle')}>
        {t('howText')}
      </Banner>
      <ShopPaymentWarning context="tableQr" />

      <Card>
        <CardBody>
          <div className="qr-codes__bar">
            <Select
              label={t('scope')}
              hint={t('scopeHint')}
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              fieldClassName="qr-codes__scope"
              data-testid="qr-scope"
            >
              <option value="all">{t('scopeAll')}</option>
              {shopEvents.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name}
                </option>
              ))}
            </Select>
            <div className="qr-codes__actions">
              <Button
                variant="primary"
                onClick={() => create(missing.map((r) => r.table))}
                disabled={missing.length === 0}
                loading={createCodes.isPending}
                data-testid="qr-create-all"
              >
                <Icon name="qr" />
                {t('createAll', { count: missing.length })}
              </Button>
              <Button
                variant="secondary"
                onClick={() => router.push(printHref)}
                disabled={withCode === 0}
                data-testid="qr-print"
              >
                <Icon name="printer" />
                {t('printSheet')}
              </Button>
            </div>
          </div>
        </CardBody>
      </Card>

      {rows.length === 0 ? (
        <ListEmpty
          title={t('noTables')}
          description={t('noTablesHint')}
          action={
            <Link href="/tables" className="btn btn--ghost">
              {t('toTables')}
            </Link>
          }
        />
      ) : (
        <div className="app-card">
          <AdminTable<Row>
            caption={t('caption')}
            rows={rows}
            rowKey={({ table, code }) => `${table.id}:${code?.id ?? '-'}`}
            columns={columns}
            actions={actions}
            inlineActions={3}
          />
        </div>
      )}

      {deleting?.code && (
        <ConfirmDialog
          title={t('deleteTitle', { label: deleting.table.label })}
          text={t('deleteText')}
          confirmLabel={t('actions.delete')}
          pending={deleteCode.isPending}
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            deleteCode.mutate(deleting.code!.id, {
              onSuccess: () => {
                setDeleting(null);
                toast.success(t('deleted'));
              },
              onError: (error) => toast.error(errorMessage(error)),
            })
          }
        />
      )}
    </div>
  );
}
