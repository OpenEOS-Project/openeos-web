'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/shared/toast';
import { Icon } from '@openeos/ui';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { usePermissions } from '@/hooks/use-permissions';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import { ordersApi } from '@/lib/api-client';
import { useAuthStore } from '@/stores/auth-store';
import { getOrderChannel, type Order, type OrderChannel, type OrderItemStatus } from '@/types/order';
import type { OrderDetail, OrderDisplayStatus } from '@/types/order-history';
import { cancellableQuantity, paymentIcon, paymentKey } from '@/utils/order-history';
import type { RefundPreset } from '@/utils/refund-form';
import { buildTotalRows, reviewMismatchOf, reviewTextKey } from '@/utils/order-totals-view';

import { TseReceiptBlock } from '@/components/tse/tse-receipt-block';
import { useOrderTse } from '@/hooks/use-tse';
import type { TseReceiptView } from '@/types/tse';

import { OrderCancelItemsDialog } from './order-cancel-items-dialog';
import { OrderRefundDialog } from './order-refund-dialog';

/** Ein Status je Bestellung, gleiche Bedeutung wie in der Kasse. */
export const displayStatusBadge: Record<OrderDisplayStatus, string> = {
  in_kitchen: 'badge badge--info',
  ready: 'badge badge--success',
  completed: 'badge badge--neutral',
  unpaid: 'badge badge--warning',
  cancelled: 'badge badge--error',
  partly_refunded: 'badge badge--warning',
  refunded: 'badge badge--neutral',
};

const itemBadge: Record<OrderItemStatus, string> = {
  pending: 'badge badge--neutral',
  preparing: 'badge badge--info',
  ready: 'badge badge--success',
  delivered: 'badge badge--neutral',
  cancelled: 'badge badge--error',
};

const channelBadge: Record<OrderChannel, string> = {
  service: 'badge badge--info',
  counter: 'badge badge--neutral',
  online: 'badge badge--success',
  qr: 'badge badge--success',
};

interface OrderDetailModalProps {
  order: Order | null;
  creatorLabel: string | null;
  /** Betriebsart „Nur Bons“: keine Preise, Summen und Zahlungen. */
  orderOnly?: boolean;
  onClose: () => void;
}

export function OrderDetailModal({ order, creatorLabel, orderOnly = false, onClose }: OrderDetailModalProps) {
  const t = useTranslations();
  const { formatCurrency, formatDateTime } = useLocaleFormat();
  const apiErrorMessage = useApiErrorMessage();
  const { currentOrganization } = useAuthStore();
  const organizationId = currentOrganization?.organizationId;

  // Detail wie in der Kasse: Positionsstatus, Zahlungen, Erstattungen, Verlauf.
  const { data: detail } = useQuery({
    queryKey: ['order-history', organizationId, order?.id],
    queryFn: async () => (await ordersApi.history(organizationId!, order!.id)).data,
    enabled: !!organizationId && !!order,
  });
  const queryClient = useQueryClient();
  const { hasPermission, isAdmin } = usePermissions();
  // Cloud-TSE je Bestellung (nur Admins, nur Deutschland): Kassenbelege,
  // Gegenbelege, Bestellvorgänge — mit QR-Code wie auf dem Bon.
  const isGermany = (currentOrganization?.organization?.country ?? '').toUpperCase() === 'DE';
  const orderTse = useOrderTse(organizationId, order?.id, isAdmin && isGermany);
  const mayRefund = hasPermission('orders');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [refund, setRefund] = useState<RefundPreset | null>(null);
  // Prüfhinweis: Notiz und „schon erledigt“ (die Zeile in der Liste ist ein Schnappschuss).
  const [reviewNote, setReviewNote] = useState('');
  const [reviewDoneId, setReviewDoneId] = useState<string | null>(null);

  /** Nach Storno/Erstattung: Detail, Liste und Kennzahlen neu laden. */
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['order-history', organizationId, order?.id] });
    void queryClient.invalidateQueries({ queryKey: ['orders', organizationId] });
    void queryClient.invalidateQueries({ queryKey: ['orders-stats', organizationId] });
  };

  const reprint = useMutation({
    mutationFn: (refundId: string) => ordersApi.reprintRefund(organizationId!, order!.id, refundId),
    onSuccess: (res) =>
      res.data?.printed ? toast.success(t('orders.history.reprinted')) : toast.error(t('orders.history.noPrinter')),
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  const resolveReview = useMutation({
    mutationFn: () => ordersApi.resolveReview(organizationId!, order!.id, reviewNote.trim() || undefined),
    onSuccess: () => {
      setReviewDoneId(order!.id);
      setReviewNote('');
      toast.success(t('orders.detail.review.resolved'));
      refresh();
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  if (!order) return null;

  const channel = getOrderChannel(order);
  // Nach Storno/Erstattung gelten die Zahlen des frisch geladenen Details.
  const subtotal = Number(detail?.subtotal ?? order.subtotal);
  const total = Number(detail?.total ?? order.total);
  const paidAmount = Number(detail?.paidAmount ?? order.paidAmount);
  const discount = Number(detail?.discountAmount ?? order.discountAmount ?? 0);
  const pfand = Number(detail?.pfandTotal ?? order.pfandTotal ?? 0);
  const tip = Number(detail?.tipAmount ?? order.tipAmount ?? 0);
  const rounding = Number(detail?.roundingAmount ?? order.roundingAmount ?? 0);
  const totalRows = buildTotalRows(
    {
      subtotal,
      discountAmount: discount,
      discountReason: order.discountReason,
      pfandTotal: pfand,
      tipAmount: tip,
      roundingAmount: rounding,
      total,
    },
    {
      subtotal: t('orders.detail.subtotal'),
      discount: t('orders.detail.discount'),
      pfand: t('orders.detail.pfand'),
      tip: t('orders.detail.tip'),
      rounding: t('orders.detail.rounding'),
      total: t('orders.detail.total'),
    },
    (value) => formatCurrency(value),
  );
  // Zahlung mit abweichendem Betrag gebucht: Prüfhinweis bis „Geprüft“.
  const needsReview = order.metadata?.reviewRequired === true && reviewDoneId !== order.id;
  const mismatch = reviewMismatchOf(order.metadata);

  // Wie an der Kasse: unbezahlte Positionen stornieren, bezahlte nur mit
  // Erstattung; erstatten, solange etwas erstattbar ist.
  const isCancelled = (detail?.status ?? order.status) === 'cancelled';
  const activeItems = detail?.items.filter((i) => cancellableQuantity(i) > 0) ?? [];
  const canCancelItems = !!detail && mayRefund && !isCancelled && activeItems.length > 0 && detail.refundable <= 0;
  const canCancelPaid = !!detail && mayRefund && !isCancelled && activeItems.length > 0 && detail.refundable > 0;
  const canRefund = !!detail && mayRefund && detail.refundable > 0;

  return (
    <>
      <div className="modal__overlay" onClick={onClose}>
        <div className="modal__panel modal__panel--md" onClick={(e) => e.stopPropagation()}>
          <div className="modal__head">
            <div>
              <h2 style={{ margin: 0 }}>{t('orders.detail.title', { number: order.dailyNumber })}</h2>
              <div style={{ fontSize: 12, color: 'color-mix(in oklab, var(--ink) 45%, transparent)', fontFamily: 'var(--f-mono)', marginTop: 2 }}>
                {order.orderNumber}
              </div>
            </div>
            <DialogCloseButton onClick={onClose} />
          </div>

          <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Badges */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <span className={channelBadge[channel]}>{t(`orders.channel.${channel}`)}</span>
              {(() => {
                const display = detail?.displayStatus ?? order.displayStatus ?? 'in_kitchen';
                return <span className={displayStatusBadge[display]}>{t(`orders.displayStatus.${display}`)}</span>;
              })()}
              {(detail?.isTest ?? order.isTest) && (
                <span className="badge badge--neutral orders-list__test" data-testid="order-detail-test-badge">
                  {t('orders.test')}
                </span>
              )}
            </div>

            {needsReview && !orderOnly && (
              <div
                data-testid="order-review-banner"
                role="alert"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--warning, #d9a400)',
                  background: 'color-mix(in oklab, var(--warning, #d9a400) 10%, transparent)',
                }}
              >
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 600 }}>
                  <Icon name="alert" size={16} />
                  {t('orders.detail.review.title')}
                </div>
                <div style={{ fontSize: 13 }}>{t(`orders.detail.review.${reviewTextKey(mismatch)}`)}</div>
                {mismatch && (
                  <div className="mono" style={{ fontSize: 13, display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
                    {mismatch.charged !== null && (
                      <span>
                        {t('orders.detail.review.charged')}: {formatCurrency(mismatch.charged)}
                      </span>
                    )}
                    {mismatch.expected !== null && (
                      <span>
                        {t('orders.detail.review.expected')}: {formatCurrency(mismatch.expected)}
                      </span>
                    )}
                    {mismatch.due !== null && (
                      <span>
                        {t('orders.detail.review.due')}: {formatCurrency(mismatch.due)}
                      </span>
                    )}
                    {mismatch.excess !== null && (
                      <span>
                        {t('orders.detail.review.excess')}: {formatCurrency(mismatch.excess)}
                      </span>
                    )}
                  </div>
                )}
                {mayRefund && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      value={reviewNote}
                      maxLength={500}
                      onChange={(e) => setReviewNote(e.target.value)}
                      placeholder={t('orders.detail.review.note')}
                      aria-label={t('orders.detail.review.note')}
                    />
                    <button
                      type="button"
                      className="btn btn--secondary"
                      disabled={resolveReview.isPending}
                      onClick={() => resolveReview.mutate()}
                    >
                      <Icon name="check" size={16} />
                      {t('orders.detail.review.resolve')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Meta grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12 }}>
              <MetaRow label={t('orders.detail.createdAt')} value={formatDateTime(order.createdAt)} />
              {creatorLabel && <MetaRow label={t('orders.detail.createdBy')} value={creatorLabel} />}
              {order.tableNumber && <MetaRow label={t('orders.columns.table')} value={order.tableNumber} />}
              {order.customerName && <MetaRow label={t('orders.customer')} value={order.customerName} />}
              {order.customerPhone && <MetaRow label={t('orders.detail.phone')} value={order.customerPhone} />}
            </div>

            {order.notes && (
              <div style={{ fontSize: 13, padding: '10px 12px', borderRadius: 8, background: 'color-mix(in oklab, var(--ink) 4%, transparent)' }}>
                <span style={{ color: 'color-mix(in oklab, var(--ink) 45%, transparent)' }}>{t('orders.detail.notes')}: </span>
                {order.notes}
              </div>
            )}

            {/* Items */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(detail?.items ?? order.items ?? []).map((item) => (
                <ItemRow key={item.id} item={item} refillLabel={t('orders.detail.refill')} showPrice={!orderOnly} />
              ))}
            </div>

            {/* Totals — nicht in „Nur Bons“ (OpenEOS erfasst dort kein Geld). */}
            {!orderOnly && (
              <div style={{ borderTop: '1px solid color-mix(in oklab, var(--ink) 10%, transparent)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {totalRows.map((row) => (
                  <TotalRow
                    key={row.key}
                    label={row.label}
                    value={row.negative ? row.value.replace('-', '−') : row.value}
                    strong={row.strong}
                  />
                ))}
                {paidAmount > 0 && (
                  <TotalRow label={t('orders.paid')} value={formatCurrency(paidAmount)} />
                )}
                {Number(detail?.refundedAmount ?? 0) > 0 && (
                  <>
                    <TotalRow label={t('orders.history.refunded')} value={formatCurrency(-Number(detail!.refundedAmount))} />
                    <TotalRow
                      label={t('orders.history.netTotal')}
                      value={formatCurrency(paidAmount - Number(detail!.refundedAmount))}
                    />
                  </>
                )}
              </div>
            )}

            {detail && <HistorySections detail={detail} orderOnly={orderOnly} onReprint={(id) => reprint.mutate(id)} reprinting={reprint.isPending} />}

            {orderTse.data && orderTse.data.length > 0 && <OrderTseSection views={orderTse.data} />}
          </div>

          <div className="modal__foot" style={{ flexWrap: 'wrap' }}>
            {(canCancelItems || canCancelPaid || canRefund) && (
              <div className="order-action__bar" style={{ marginRight: 'auto' }}>
                {canCancelItems && (
                  <button type="button" className="btn btn--danger-quiet" onClick={() => setCancelOpen(true)}>
                    <Icon name="ban" size={16} />
                    {t('orders.refund.cancelItems')}
                  </button>
                )}
                {canCancelPaid && (
                  <button
                    type="button"
                    className="btn btn--danger-quiet"
                    onClick={() => setRefund({ mode: 'items', cancelItems: true })}
                  >
                    <Icon name="ban" size={16} />
                    {t('orders.refund.cancelAndRefund')}
                  </button>
                )}
                {canRefund && (
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => setRefund({ mode: 'items', cancelItems: false })}
                  >
                    <Icon name="undo" size={16} />
                    {t('orders.refund.refund')}
                  </button>
                )}
              </div>
            )}
            <button type="button" className="btn btn--ghost" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      </div>

      {/* Außerhalb des Overlays: ein Klick auf deren Hintergrund schlösse sonst auch das Detail. */}
      {detail && organizationId && (
        <>
          <OrderCancelItemsDialog
            organizationId={organizationId}
            order={detail}
            open={cancelOpen}
            onClose={() => setCancelOpen(false)}
            onDone={(count) => {
              setCancelOpen(false);
              toast.success(t('orders.refund.cancelDone', { count }));
              refresh();
            }}
            onRefundRequired={() => {
              setCancelOpen(false);
              toast.error(t('orders.refund.paidNeedsRefund'));
              refresh();
              setRefund({ mode: 'items', cancelItems: true });
            }}
          />
          <OrderRefundDialog
            organizationId={organizationId}
            order={detail}
            preset={refund}
            onClose={() => setRefund(null)}
            onDone={refresh}
          />
        </>
      )}
    </>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: 'color-mix(in oklab, var(--ink) 45%, transparent)' }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 500 }}>{value}</div>
    </div>
  );
}

type ItemLike = {
  id: string;
  quantity: number;
  productName: string;
  totalPrice: number;
  status: OrderItemStatus;
  isRefill: boolean;
  notes: string | null;
  refundedQuantity?: number;
  options: { selected?: { option: string; excluded?: boolean }[] } | { option: string; excluded?: boolean }[];
};

function ItemRow({ item, refillLabel, showPrice }: { item: ItemLike; refillLabel: string; showPrice: boolean }) {
  const t = useTranslations('orders.history');
  const { formatCurrency } = useLocaleFormat();
  const options = Array.isArray(item.options) ? item.options : (item.options?.selected ?? []);
  const cancelled = item.status === 'cancelled';
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14, opacity: cancelled ? 0.6 : 1 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <span style={{ textDecoration: cancelled ? 'line-through' : undefined }}>
            {item.quantity}x {item.productName}
          </span>
          <span className={itemBadge[item.status]}>{t(`itemStatus.${item.status}`)}</span>
        </div>
        {Number(item.refundedQuantity ?? 0) > 0 && !cancelled && (
          <div style={{ fontSize: 12, color: 'var(--danger)' }}>
            {item.refundedQuantity}x {t('refunded')}
          </div>
        )}
        {options.length > 0 && (
          <div style={{ fontSize: 12, color: 'color-mix(in oklab, var(--ink) 50%, transparent)' }}>
            {options
              .map((o) => (o.excluded ? `− ${o.option}` : o.option))
              .join(', ')}
          </div>
        )}
        {item.isRefill && (
          <div style={{ fontSize: 12, color: 'var(--green-ink)' }}>{refillLabel}</div>
        )}
        {item.notes && (
          <div style={{ fontSize: 12, color: 'color-mix(in oklab, var(--ink) 50%, transparent)', fontStyle: 'italic' }}>
            {item.notes}
          </div>
        )}
      </div>
      {showPrice && (
        <div className="mono" style={{ flexShrink: 0, fontWeight: 600, textDecoration: cancelled ? 'line-through' : undefined }}>
          {formatCurrency(item.totalPrice)}
        </div>
      )}
    </div>
  );
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: strong ? 16 : 13 }}>
      <span style={{ color: strong ? 'var(--ink)' : 'color-mix(in oklab, var(--ink) 55%, transparent)', fontWeight: strong ? 700 : 400 }}>
        {label}
      </span>
      <span className="mono" style={{ fontWeight: strong ? 700 : 500 }}>{value}</span>
    </div>
  );
}

function HistorySections({
  detail,
  orderOnly,
  onReprint,
  reprinting,
}: {
  detail: OrderDetail;
  orderOnly: boolean;
  onReprint: (refundId: string) => void;
  reprinting: boolean;
}) {
  const t = useTranslations('orders.history');
  const { formatCurrency, formatDateTime } = useLocaleFormat();
  const muted = 'color-mix(in oklab, var(--ink) 50%, transparent)';
  const box = { border: '1px solid color-mix(in oklab, var(--ink) 10%, transparent)', borderRadius: 8, padding: '10px 12px' };
  const events = [
    ...detail.events.map((e) => ({
      at: e.createdAt,
      type: e.type,
      who: [e.data?.deviceName as string | undefined, e.actorName].filter(Boolean).join(' · '),
      values: { from: e.fromWaiter?.name ?? '—', to: e.toWaiter?.name ?? '—' },
    })),
    ...(detail.cancelledAt && !detail.events.some((e) => e.type === 'order_cancelled')
      ? [{ at: detail.cancelledAt, type: 'cancelled', who: '', values: { from: '', to: '' } }]
      : []),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <>
      {!orderOnly && detail.payments.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: muted, textTransform: 'uppercase', letterSpacing: '.05em' }}>
            {t('payments')}
          </div>
          {detail.payments.map((p) => (
            <div key={p.id} style={{ ...box, display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <Icon name={paymentIcon(p.paymentMethod)} size={16} />
                {t(`payment.${paymentKey(p.paymentMethod)}`)} · {formatDateTime(p.createdAt)}
                {p.deviceName ? ` · ${p.deviceName}` : ''}
              </span>
              <span className="mono" style={{ fontWeight: 600 }}>
                {formatCurrency(p.amount)}
              </span>
            </div>
          ))}
        </div>
      )}

      {detail.refunds.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: muted, textTransform: 'uppercase', letterSpacing: '.05em' }}>
            {t('refunds')}
          </div>
          {detail.refunds.map((r) => (
            <div key={r.id} style={{ ...box, display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span style={{ fontWeight: 600 }}>
                  {t(`kind.${r.kind}`)} <span className="mono">{r.refundNumber}</span>
                </span>
                <span style={{ color: muted }}>
                  {formatDateTime(r.createdAt)} · {t(`payment.${paymentKey(r.paymentMethod)}`)} · {t(`refundStatus.${r.status}`)}
                  {r.actorName ? ` · ${r.actorName}` : ''}
                  {r.deviceName ? ` · ${r.deviceName}` : ''}
                </span>
                <span style={{ color: muted }}>
                  {t('reason')}: {t(`reasons.${r.reasonCode}`)}
                  {r.reasonText ? ` (${r.reasonText})` : ''}
                </span>
                {r.items.length > 0 && (
                  <span style={{ color: muted }}>{r.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}</span>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                <span className="mono" style={{ fontWeight: 700, color: 'var(--danger)' }}>
                  {formatCurrency(r.amount)}
                </span>
                <button type="button" className="btn btn--ghost" style={{ fontSize: 12 }} disabled={reprinting} onClick={() => onReprint(r.id)}>
                  <Icon name="printer" size={14} /> {t('reprint')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {events.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: muted, textTransform: 'uppercase', letterSpacing: '.05em' }}>
            {t('timeline')}
          </div>
          {events.map((e, i) => (
            <div key={i} style={{ display: 'flex', gap: 10, fontSize: 13 }}>
              <span className="mono" style={{ color: muted, flexShrink: 0 }}>
                {formatDateTime(e.at)}
              </span>
              <span>
                {t(`timelineEvents.${e.type}`, { items: '', amount: '', ...e.values }).replace(/:\s*$/, '')}
                {e.who ? <span style={{ color: muted }}> · {e.who}</span> : null}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** TSE-Vorgänge der Bestellung; die Angaben samt QR-Code klappen auf. */
function OrderTseSection({ views }: { views: TseReceiptView[] }) {
  const t = useTranslations();
  const { formatDateTime } = useLocaleFormat();
  const [open, setOpen] = useState<string | null>(null);
  const muted = 'color-mix(in oklab, var(--ink) 50%, transparent)';
  const badge: Record<TseReceiptView['status'], string> = {
    signed: 'badge badge--success',
    training: 'badge badge--info',
    failed: 'badge badge--error',
    pending: 'badge badge--warning',
  };
  return (
    <div className="order-tse" data-testid="order-tse">
      <div style={{ fontSize: 12, fontWeight: 600, color: muted, textTransform: 'uppercase', letterSpacing: '.05em' }}>
        {t('orders.detail.tse.title')}
      </div>
      {views.map((view) => (
        <div key={view.id} className="order-tse__item">
          <div className="order-tse__head">
            <b>{t(`tse.kind.${view.kind}`)}</b>
            <span className={badge[view.status]}>{t(`tse.status.${view.status}`)}</span>
            {view.transactionNumber !== null && (
              <span className="mono" style={{ color: muted }}>
                {t('orders.detail.tse.number', { number: view.transactionNumber })}
              </span>
            )}
            <span style={{ color: muted }}>{formatDateTime(view.createdAt)}</span>
            <button
              type="button"
              className="btn btn--ghost"
              style={{ fontSize: 12, marginLeft: 'auto' }}
              onClick={() => setOpen(open === view.id ? null : view.id)}
              aria-expanded={open === view.id}
            >
              <Icon name="qr" size={14} /> {open === view.id ? t('orders.detail.tse.hide') : t('orders.detail.tse.show')}
            </button>
          </div>
          {open === view.id && <TseReceiptBlock view={view} variant="panel" qrSize={148} />}
        </div>
      ))}
    </div>
  );
}
