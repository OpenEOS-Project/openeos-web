'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/auth-store';
import { organizationsApi } from '@/lib/api-client';
import { usePrinters } from '@/hooks/use-printers';
import { selectablePrinters } from '@/utils/printer-connection';
import { usePrintTemplates } from '@/hooks/use-print-templates';
import { ToggleSwitch } from '@/components/shared/toggle-switch';
import { SettingToggle } from '@/components/shared/setting-toggle';
import { printsAttribution } from '@/lib/openeos-attribution';
import { toast } from '@/components/shared/toast';
import type { OrganizationSettings } from '@/types/organization';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type KitchenTicketMode = 'per_order' | 'per_item' | 'per_station';
type ReceiptTrigger = 'payment_received' | 'order_completed' | 'manual';

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function WarningBanner({ text }: { text: string }) {
  return (
    <div style={{
      background: 'color-mix(in oklab, var(--warn) 12%, transparent)',
      border: '1px solid color-mix(in oklab, var(--warn) 35%, transparent)',
      borderRadius: 8,
      padding: '8px 12px',
      fontSize: 12,
      color: 'color-mix(in oklab, var(--ink) 80%, transparent)',
      marginBottom: 12,
    }}>
      {text}
    </div>
  );
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="auth-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function SaveStatus({ isPending }: { isPending: boolean }) {
  const t = useTranslations('common');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, marginTop: 8 }}>
      {isPending && <span style={{ color: 'color-mix(in oklab, var(--ink) 50%, transparent)' }}>{t('saving')}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
export function OrderFlowTab() {
  const t = useTranslations();
  const tf = useTranslations('printers.orderFlow');
  const { currentOrganization, setCurrentOrganization } = useAuthStore();
  const orgId = currentOrganization?.organizationId ?? '';

  // Derive initial state from org settings
  const settings = currentOrganization?.organization?.settings ?? {} as OrganizationSettings;
  const orderFlow = settings.orderFlow ?? {};
  const kitchen = orderFlow.kitchenTicketPrinting ?? { enabled: false, printerId: null, templateId: null, mode: 'per_order' as KitchenTicketMode };
  const orderTicket = orderFlow.orderTicketPrinting ?? { enabled: false, printerId: null, templateId: null };
  const receipt = orderFlow.receiptPrinting ?? { enabled: false, trigger: 'payment_received' as ReceiptTrigger, printerId: null, templateId: null };

  // Kitchen card state
  const [kitchenEnabled, setKitchenEnabled] = useState(kitchen.enabled);
  const [kitchenMode, setKitchenMode] = useState<KitchenTicketMode>((kitchen.mode as KitchenTicketMode) || 'per_order');
  const [kitchenPrinterId, setKitchenPrinterId] = useState(kitchen.printerId ?? '');
  const [kitchenTemplateId, setKitchenTemplateId] = useState(kitchen.templateId ?? '');
  // Eigener Drucker für Shop- und QR-Bestellungen (leer: wie Kassenbestellungen ohne Gerätedrucker).
  const [kitchenGuestPrinterId, setKitchenGuestPrinterId] = useState(kitchen.guestPrinterId ?? '');

  // Order ticket card state
  const [orderEnabled, setOrderEnabled] = useState(orderTicket.enabled);
  const [orderPrinterId, setOrderPrinterId] = useState(orderTicket.printerId ?? '');
  const [orderTemplateId, setOrderTemplateId] = useState(orderTicket.templateId ?? '');

  // Receipt card state
  const [receiptEnabled, setReceiptEnabled] = useState(receipt.enabled);
  const [receiptTrigger, setReceiptTrigger] = useState<ReceiptTrigger>(receipt.trigger ?? 'payment_received');
  const [receiptPrinterId, setReceiptPrinterId] = useState(receipt.printerId ?? '');
  const [receiptTemplateId, setReceiptTemplateId] = useState(receipt.templateId ?? '');
  // OpenEOS-Hinweis auf gedruckten Belegen (settings.receipt, Standard an).
  const [printAttribution, setPrintAttribution] = useState(printsAttribution(settings));

  // Shared data: printers + templates
  const { data: printersList } = usePrinters(orgId);
  // Only adopted/active printers are assignable; a deactivated one stays
  // listed while it is still stored so the select doesn't go blank.
  const printersFor = (currentId: string) => selectablePrinters(printersList, currentId);
  const { data: templatesList } = usePrintTemplates(orgId);

  const templates = templatesList ?? [];

  const kitchenTemplates = templates.filter((tmpl) => tmpl.type === 'kitchen_ticket');
  const orderTemplates = templates.filter((tmpl) => tmpl.type === 'order_ticket');
  const receiptTemplates = templates.filter((tmpl) => tmpl.type === 'receipt');

  // Helper to build merged settings payload
  function buildPayload(patch: NonNullable<OrganizationSettings['orderFlow']>) {
    const current = currentOrganization?.organization?.settings ?? {} as OrganizationSettings;
    // Nur `orderFlow`: die API fuehrt `settings` eine Ebene tief zusammen.
    return {
      orderFlow: {
        ...(current.orderFlow ?? {}),
        ...patch,
      },
    } as OrganizationSettings;
  }

  const kitchenMutation = useMutation({
    mutationFn: async () => {
      if (!orgId) throw new Error('Organisation fehlt');
      const merged = buildPayload({
        kitchenTicketPrinting: {
          enabled: kitchenEnabled,
          mode: kitchenMode,
          printerId: kitchenPrinterId || null,
          templateId: kitchenTemplateId || null,
          guestPrinterId: kitchenGuestPrinterId || null,
        },
      });
      const res = await organizationsApi.update(orgId, { settings: merged });
      return res.data;
    },
    onSuccess: (org) => {
      if (currentOrganization) setCurrentOrganization({ ...currentOrganization, organization: org });
      toast.success(tf('saved'));
    },
    onError: () => {
      toast.error(t('common.saveFailed'));
    },
  });

  const orderMutation = useMutation({
    mutationFn: async () => {
      if (!orgId) throw new Error('Organisation fehlt');
      const merged = buildPayload({
        orderTicketPrinting: {
          enabled: orderEnabled,
          printerId: orderPrinterId || null,
          templateId: orderTemplateId || null,
        },
      });
      const res = await organizationsApi.update(orgId, { settings: merged });
      return res.data;
    },
    onSuccess: (org) => {
      if (currentOrganization) setCurrentOrganization({ ...currentOrganization, organization: org });
      toast.success(tf('saved'));
    },
    onError: () => {
      toast.error(t('common.saveFailed'));
    },
  });

  const receiptMutation = useMutation({
    mutationFn: async () => {
      if (!orgId) throw new Error('Organisation fehlt');
      const merged = buildPayload({
        receiptPrinting: {
          enabled: receiptEnabled,
          trigger: receiptTrigger,
          printerId: receiptPrinterId || null,
          templateId: receiptTemplateId || null,
        },
      });
      // `receipt` wird als Ganzes ersetzt: vorhandene Werte mitschicken.
      const currentReceipt = currentOrganization?.organization?.settings?.receipt ?? {};
      const res = await organizationsApi.update(orgId, {
        settings: { ...merged, receipt: { ...currentReceipt, printAttribution } } as OrganizationSettings,
      });
      return res.data;
    },
    onSuccess: (org) => {
      if (currentOrganization) setCurrentOrganization({ ...currentOrganization, organization: org });
      toast.success(tf('saved'));
    },
    onError: () => {
      toast.error(t('common.saveFailed'));
    },
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

      {/* ------------------------------------------------------------------ */}
      {/* Küchenbon                                                            */}
      {/* ------------------------------------------------------------------ */}
      <section className="app-card">
        <div className="app-card__head">
          <div style={{ flex: 1 }}>
            <h2 className="app-card__title">{tf('kitchen.title')}</h2>
            <p className="app-card__sub">{tf('kitchen.description')}</p>
          </div>
          <ToggleSwitch checked={kitchenEnabled} onChange={setKitchenEnabled} aria-label={tf('kitchen.title')} />
        </div>
        <div className="app-card__body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!kitchenEnabled && (
            <WarningBanner text={tf('notPrintedWarning')} />
          )}

          {kitchenEnabled && (
            <FieldRow label={tf('kitchen.mode')}>
              <select
                className="select"
                value={kitchenMode}
                onChange={(e) => setKitchenMode(e.target.value as KitchenTicketMode)}
              >
                <option value="per_order">{tf('kitchen.modes.per_order')}</option>
                <option value="per_item">{tf('kitchen.modes.per_item')}</option>
                <option value="per_station">{tf('kitchen.modes.per_station')}</option>
              </select>
            </FieldRow>
          )}

          <FieldRow label={tf('overridePrinter')}>
            <select
              className="select"
              value={kitchenPrinterId}
              onChange={(e) => setKitchenPrinterId(e.target.value)}
            >
              <option value="">{tf('useRoutingChain')}</option>
              {printersFor(kitchenPrinterId).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.isOnline ? p.name : `${p.name} (${t('printers.offline')})`}
                </option>
              ))}
            </select>
            <p style={{ fontSize: 11, color: 'color-mix(in oklab, var(--ink) 50%, transparent)', margin: '2px 0 0' }}>
              {tf('routingChainHint')}
            </p>
          </FieldRow>

          <FieldRow label={tf('kitchen.guestPrinter')}>
            <select
              className="select"
              value={kitchenGuestPrinterId}
              onChange={(e) => setKitchenGuestPrinterId(e.target.value)}
              data-testid="kitchen-guest-printer"
            >
              <option value="">{tf('kitchen.guestPrinterSame')}</option>
              {printersFor(kitchenGuestPrinterId).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.isOnline ? p.name : `${p.name} (${t('printers.offline')})`}
                </option>
              ))}
            </select>
            <p style={{ fontSize: 11, color: 'color-mix(in oklab, var(--ink) 50%, transparent)', margin: '2px 0 0' }}>
              {tf('kitchen.guestPrinterHint')}
            </p>
          </FieldRow>

          <FieldRow label={tf('defaultTemplate')}>
            <select
              className="select"
              value={kitchenTemplateId}
              onChange={(e) => setKitchenTemplateId(e.target.value)}
            >
              <option value="">{tf('useBuiltInTemplate')}</option>
              {kitchenTemplates.map((tmpl) => (
                <option key={tmpl.id} value={tmpl.id}>{tmpl.name}</option>
              ))}
            </select>
          </FieldRow>

          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10 }}>
            <SaveStatus isPending={kitchenMutation.isPending} />
            <button
              className="btn btn--primary"
              onClick={() => kitchenMutation.mutate()}
              disabled={kitchenMutation.isPending}
            >
              {t('common.save')}
            </button>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ */}
      {/* Bestellbon                                                           */}
      {/* ------------------------------------------------------------------ */}
      <section className="app-card">
        <div className="app-card__head">
          <div style={{ flex: 1 }}>
            <h2 className="app-card__title">{tf('orderTicket.title')}</h2>
            <p className="app-card__sub">{tf('orderTicket.description')}</p>
          </div>
          <ToggleSwitch checked={orderEnabled} onChange={setOrderEnabled} aria-label={tf('orderTicket.title')} />
        </div>
        <div className="app-card__body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!orderEnabled && (
            <WarningBanner text={tf('notPrintedWarning')} />
          )}

          <FieldRow label={tf('overridePrinter')}>
            <select
              className="select"
              value={orderPrinterId}
              onChange={(e) => setOrderPrinterId(e.target.value)}
            >
              <option value="">{tf('useRoutingChain')}</option>
              {printersFor(orderPrinterId).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.isOnline ? p.name : `${p.name} (${t('printers.offline')})`}
                </option>
              ))}
            </select>
          </FieldRow>

          <FieldRow label={tf('defaultTemplate')}>
            <select
              className="select"
              value={orderTemplateId}
              onChange={(e) => setOrderTemplateId(e.target.value)}
            >
              <option value="">{tf('useBuiltInTemplate')}</option>
              {orderTemplates.map((tmpl) => (
                <option key={tmpl.id} value={tmpl.id}>{tmpl.name}</option>
              ))}
            </select>
          </FieldRow>

          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10 }}>
            <SaveStatus isPending={orderMutation.isPending} />
            <button
              className="btn btn--primary"
              onClick={() => orderMutation.mutate()}
              disabled={orderMutation.isPending}
            >
              {t('common.save')}
            </button>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ */}
      {/* Kassenbon                                                            */}
      {/* ------------------------------------------------------------------ */}
      <section className="app-card">
        <div className="app-card__head">
          <div style={{ flex: 1 }}>
            <h2 className="app-card__title">{tf('receipt.title')}</h2>
            <p className="app-card__sub">{tf('receipt.description')}</p>
          </div>
          <ToggleSwitch checked={receiptEnabled} onChange={setReceiptEnabled} aria-label={tf('receipt.title')} />
        </div>
        <div className="app-card__body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!receiptEnabled && (
            <WarningBanner text={tf('notPrintedWarning')} />
          )}

          {receiptEnabled && (
            <FieldRow label={tf('receipt.trigger')}>
              <select
                className="select"
                value={receiptTrigger}
                onChange={(e) => setReceiptTrigger(e.target.value as ReceiptTrigger)}
              >
                <option value="payment_received">{tf('receipt.triggers.payment_received')}</option>
                <option value="order_completed">{tf('receipt.triggers.order_completed')}</option>
                <option value="manual">{tf('receipt.triggers.manual')}</option>
              </select>
            </FieldRow>
          )}

          <FieldRow label={tf('overridePrinter')}>
            <select
              className="select"
              value={receiptPrinterId}
              onChange={(e) => setReceiptPrinterId(e.target.value)}
            >
              <option value="">{tf('useRoutingChain')}</option>
              {printersFor(receiptPrinterId).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.isOnline ? p.name : `${p.name} (${t('printers.offline')})`}
                </option>
              ))}
            </select>
          </FieldRow>

          <FieldRow label={tf('defaultTemplate')}>
            <select
              className="select"
              value={receiptTemplateId}
              onChange={(e) => setReceiptTemplateId(e.target.value)}
            >
              <option value="">{tf('useBuiltInTemplate')}</option>
              {receiptTemplates.map((tmpl) => (
                <option key={tmpl.id} value={tmpl.id}>{tmpl.name}</option>
              ))}
            </select>
          </FieldRow>

          <SettingToggle
            label={tf('receipt.printAttribution')}
            hint={tf('receipt.printAttributionHint')}
            checked={printAttribution}
            onChange={setPrintAttribution}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10 }}>
            <SaveStatus isPending={receiptMutation.isPending} />
            <button
              className="btn btn--primary"
              onClick={() => receiptMutation.mutate()}
              disabled={receiptMutation.isPending}
            >
              {t('common.save')}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
