'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import { useQuery } from '@tanstack/react-query';

import { useAuthStore } from '@/stores/auth-store';
import { useEvents, useActiveEvent } from '@/hooks/use-events';
import { ordersApi } from '@/lib/api-client';
import { countOrderItems, recentOrdersQuery, RECENT_ORDERS_LIMIT } from '@/lib/recent-orders';
import { todayKey } from '@/utils/calendar-date';
import type { Order } from '@/types/order';
import { usePreferences, useUpdatePreferences } from '@/hooks/use-user-settings';
import { WIDGET_REGISTRY, DEFAULT_WIDGET_IDS } from './widgets/index';
import { DashboardGrid } from './dashboard-grid';
import { Building, ShoppingBag } from 'lucide-react';
import { Dropdown, DropdownCaption, DropdownOption, Icon, type DataColumn } from '@openeos/ui';
import { AdminTable } from '@/components/shared/admin-table';
import '@/styles/admin-table-wave4.css';
import { DashboardRangeProvider, rangeFor, withDemoEvent, type RangeKey } from './dashboard-range';
import { SuperAdminDashboard } from './super-admin-dashboard';
import { ListEmpty } from '@/components/shared/list-states';
import type { DashboardWidgetSize } from '@/types/settings';
import { QuickStartCard } from './onboarding/quick-start-card';
import { DemoEventGuide } from '@/components/demo-event/demo-event-guide';
import { OperatingModeHint } from './operating-mode-hint';
import { SmallBusinessHint } from './small-business-hint';
import { KassenmeldungHint } from './kassenmeldung-hint';
import { NewsletterPrompt } from './newsletter-prompt';
import { EventEmergencySupportNotice } from '@/components/shared/event-emergency-support-notice';
import { PrintHealthBanner } from '@/components/printers/print-health-banner';
import { useDeployment } from '@/components/providers/setup-provider';
import { useOperatingMode } from '@/hooks/use-operating-mode';

const statusBadgeClass: Record<Order['status'], string> = {
  open: 'badge badge--warning',
  in_progress: 'badge badge--info',
  ready: 'badge badge--success',
  completed: 'badge badge--neutral',
  cancelled: 'badge badge--error',
};

export function DashboardContainer() {
  const t = useTranslations('dashboard');
  const tOrders = useTranslations('orders');
  const tCommon = useTranslations('common');
  const { formatCurrency, formatTime } = useLocaleFormat();
  const user = useAuthStore((state) => state.user);
  const currentOrganization = useAuthStore((state) => state.currentOrganization);
  const deployment = useDeployment();
  /* „Nur Bons“: keine Beträge — keine Umsatz-Kachel, keine Zahlarten (siehe
     Registry), keine Summen in den letzten Bestellungen. */
  const orderOnly = useOperatingMode().ordersOnly;

  /* Griffe erscheinen nur hier — sonst verschiebt jeder Scrollversuch
     die Anordnung. */
  const [isEditing, setIsEditing] = useState(false);
  const [rangeKey, setRangeKey] = useState<RangeKey>('today');

  const organizationId = currentOrganization?.organizationId || '';
  /* Fuer die Auswahl "Event": ohne laufende Veranstaltung bleibt der
     Knopf gesperrt. */
  const { data: activeEvent } = useActiveEvent(organizationId);
  const role = currentOrganization?.role;
  const permissions = currentOrganization?.permissions;

  // Preferences for widget config
  const { data: preferences } = usePreferences();
  const updatePreferences = useUpdatePreferences();

  // Resolve enabled widget ids from preferences (fall back to default)
  const enabledIds: string[] = useMemo(() => {
    const saved = preferences?.dashboard?.widgets;
    if (saved && saved.length > 0) return saved;
    return [...DEFAULT_WIDGET_IDS];
  }, [preferences]);

  // Permission check: mirrors canSeeNavItem logic from app-sidebar
  function canSeeWidget(requiredPermission?: 'reports'): boolean {
    if (!requiredPermission) return true;
    if (role === 'admin') return true;
    return !!permissions?.[requiredPermission];
  }

  // Available widgets for this user (all registry entries they have permission for)
  const availableWidgets = useMemo(
    () =>
      WIDGET_REGISTRY.filter(
        (w) => canSeeWidget(w.requiredPermission) && !(orderOnly && w.orderOnlyLabelKey === false),
      ),
    [role, permissions, orderOnly],
  );
  const widgetLabelKey = (w: (typeof WIDGET_REGISTRY)[number]) =>
    orderOnly && w.orderOnlyLabelKey ? w.orderOnlyLabelKey : w.labelKey;

  // Widgets to render: in saved order, filtered to available
  const activeWidgets = useMemo(() => {
    const availableIds = new Set(availableWidgets.map((w) => w.id));
    return enabledIds
      .filter((id) => availableIds.has(id))
      .map((id) => availableWidgets.find((w) => w.id === id)!)
      .filter(Boolean);
  }, [enabledIds, availableWidgets]);

  /* Groessen aus den Voreinstellungen; fehlt ein Eintrag, greift die
     Vorgabe des Widget-Typs. */
  const sizes: DashboardWidgetSize[] | undefined = preferences?.dashboard?.sizes;

  /* Was noch nicht auf dem Brett liegt — die Auswahl zum Hinzufuegen. */
  const inactiveWidgets = useMemo(
    () => availableWidgets.filter((w) => !enabledIds.includes(w.id)),
    [availableWidgets, enabledIds],
  );

  const range = useMemo(
    () =>
      withDemoEvent(
        rangeFor(rangeKey, activeEvent ?? undefined, deployment.businessDayStartHour),
        activeEvent,
      ),
    [rangeKey, activeEvent, deployment.businessDayStartHour],
  );

  // Fetch today's orders for recent-activity section
  // Local calendar day: toISOString() returned yesterday between 00:00 and
  // 02:00 in Berlin.
  const today = useMemo(() => todayKey(), []);

  const { data: ordersResponse, isLoading: isLoadingOrders } = useQuery({
    queryKey: ['orders', organizationId, 'today', today, 'recent'],
    queryFn: async () => {
      const response = await ordersApi.list(organizationId, recentOrdersQuery(today));
      return response.data;
    },
    enabled: !!organizationId,
  });

  const recentOrders = useMemo(() => {
    const orders = ordersResponse || [];
    return [...orders]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, RECENT_ORDERS_LIMIT);
  }, [ordersResponse]);

  const itemCountLabel = (order: Order) => {
    const count = countOrderItems(order);
    return count === null ? '—' : t('recentActivity.itemCount', { count });
  };

  /* Nur lesen. Telefon: Nummer und Betrag in Zeile 1, Status, Uhrzeit und
     Positionen in Zeile 2. */
  const recentColumns: DataColumn<Order>[] = [
    {
      id: 'number',
      header: tOrders('columns.orderNumber'),
      mobile: 'title',
      className: 'wave4-mono',
      cell: (order) => `#${order.dailyNumber}`,
    },
    {
      id: 'createdAt',
      header: tOrders('columns.createdAt'),
      mobile: 'meta',
      className: 'wave4-date',
      cell: (order) => formatTime(order.createdAt),
    },
    {
      id: 'items',
      header: tOrders('columns.items'),
      mobile: 'meta',
      cell: (order) => itemCountLabel(order),
    },
    ...(orderOnly
      ? []
      : [
          {
            id: 'total',
            header: tOrders('columns.total'),
            num: true,
            mobile: 'trailing',
            cell: (order) => formatCurrency(order.total),
          } satisfies DataColumn<Order>,
        ]),
    {
      id: 'status',
      header: tOrders('columns.status'),
      mobile: 'subtitle',
      cell: (order) => (
        <span className={statusBadgeClass[order.status] ?? 'badge badge--neutral'}>
          {tOrders(`status.${order.status}`)}
        </span>
      ),
    },
  ];


  /* Reihenfolge, Groesse und Entfernen schreiben alle denselben
     Datensatz — sonst ueberschriebe der jeweils letzte Aufruf die
     Aenderung des vorherigen. */
  function persist(next: { widgets?: string[]; sizes?: DashboardWidgetSize[] }) {
    updatePreferences.mutate({
      dashboard: {
        widgets: next.widgets ?? enabledIds,
        sizes: next.sizes ?? sizes,
      },
    });
  }

  /* Stand frueher ganz oben, noch vor einem Dutzend Hooks. Das verstiess
     gegen die Hook-Regeln: React verlangt, dass in jedem Durchlauf dieselben
     Hooks in derselben Reihenfolge laufen, und ein Rueckgabewert davor bricht
     genau das. Bemerkt hat es niemand, weil `isSuperAdmin` sich innerhalb
     einer Sitzung nie aendert — beim Wechsel waere die Anzeige jedoch mit
     einem Hook-Reihenfolgefehler stehengeblieben.

     Hier unten ist der Zweig unschaedlich: Alle Hooks sind gelaufen, und die
     Abfragen darueber haengen an `enabled: !!organizationId`, holen fuer
     einen Betreiber ohne Organisation also ohnehin nichts.

     Die Bedingung auf `multiTenant` stammt aus dem Self-Hosting-Zweig:
     eigenstaendig traegt der Administrator das Super-Admin-Recht nur, um an
     Geraete, Drucker und Protokoll zu kommen — eine Betreiberebene ueber der
     Organisation gibt es dort nicht, und das Plattform-Dashboard zaehlte ihm
     sonst Organisationen und Plattformumsatz vor statt sein Fest. */
  if (user?.isSuperAdmin && deployment.multiTenant) {
    return <SuperAdminDashboard />;
  }

  if (!organizationId) {
    return (
      <ListEmpty
        title={tCommon('noOrganization.title')}
        description={tCommon('noOrganization.description')}
        icon={
          <Building size={28} />
        }
      />
    );
  }

  return (
    <>
      <div className="app-page-head dash-head">
        <div className="app-page-head__copy">
          <h1 className="app-page-head__title">{t('title')}</h1>
          <p className="app-page-head__sub">
            {isEditing ? t('customize.editHint') : t('subtitle')}
          </p>
        </div>

        <div className="app-page-head__actions dash-head__actions">
          {isEditing ? (
            /* Hinzufuegen gehoert in den Bearbeitungsmodus — sonst
               braeuchte es einen zweiten Knopf daneben, der dasselbe
               Thema aus einer anderen Richtung angeht. */
            <Dropdown
              label={t('customize.add')}
              triggerSize="sm"
              align="end"
              prefix={inactiveWidgets.length > 0 ? String(inactiveWidgets.length) : undefined}
            >
              {inactiveWidgets.length === 0 ? (
                <DropdownCaption>{t('customize.allAdded')}</DropdownCaption>
              ) : (
                inactiveWidgets.map((w) => (
                  <DropdownOption
                    key={w.id}
                    onClick={() => persist({ widgets: [...enabledIds, w.id] })}
                  >
                    {t(widgetLabelKey(w))}
                  </DropdownOption>
                ))
              )}
            </Dropdown>
          ) : (
            <div className="oe-segment" role="group" aria-label={t('range.label')} data-tour="dashboard-range">
              {/* Dauerbetrieb: „Monat“ statt „Veranstaltung“ (die kein Ende hat). */}
              {((activeEvent?.isPermanent ? ['today', 'week', 'month'] : ['today', 'week', 'event']) as RangeKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={range.key === key}
                  className={range.key === key ? 'is-active' : undefined}
                  /* "Event" nur, wenn eine Veranstaltung laeuft — sonst
                     waere der Zeitraum leer und die Auswahl folgenlos. */
                  disabled={key === 'event' && !activeEvent}
                  onClick={() => setRangeKey(key)}
                >
                  {t(`range.${key}`)}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className={isEditing ? 'btn btn--primary btn--sm' : 'btn btn--ghost btn--sm'}
            onClick={() => setIsEditing((v) => !v)}
          >
            {!isEditing && (
              <Icon name="edit" size={14} />
            )}
            {isEditing ? t('customize.done') : t('customize.button')}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Bons werden nicht gedruckt (Agent offline, Bons warten oder
            fehlgeschlagen): betrifft den laufenden Betrieb, daher zuerst. */}
        <PrintHealthBanner organizationId={organizationId} showLink />

        {/* Ganz oben, solange die Einrichtung laeuft — sie blendet sich
            selbst aus, sobald alle Schritte sitzen. */}
        <QuickStartCard organizationId={organizationId} />
        {activeEvent?.isDemo && (
          <DemoEventGuide event={activeEvent} organizationId={organizationId} compact />
        )}

        {/* Land und Bestand: bis ein Admin Land bzw. Betriebsart festgelegt hat. */}
        <OperatingModeHint />

        {/* Kleinunternehmer nahe an oder über der Umsatzgrenze (§ 19 UStG). */}
        <SmallBusinessHint organizationId={organizationId} orderOnly={orderOnly} />

        {/* Kassenmeldung wartet auf Angaben des Vereins (nur Admins). */}
        <KassenmeldungHint organizationId={organizationId} />

        {/* Notfall-Support, solange eine gebuchte Veranstaltung geplant oder aktiv ist. */}
        <EventEmergencySupportNotice organizationId={organizationId} />

        {/* Einmal fragen, ob jemand Newsletter-Themen möchte — nach den
            Betriebshinweisen, damit er nichts Wichtiges verdrängt. */}
        <NewsletterPrompt />

        <DashboardRangeProvider value={range}>
          <DashboardGrid
          widgets={activeWidgets}
          sizes={sizes}
          organizationId={organizationId}
          editing={isEditing}
          onOrderChange={(ids) => persist({ widgets: ids })}
          onSizesChange={(next) => persist({ sizes: next })}
          onRemove={(id) => persist({ widgets: enabledIds.filter((w) => w !== id) })}
          />
        </DashboardRangeProvider>

        {/* Recent activity — always shown */}
        <div className="app-card app-card--flat">
          <div className="app-card__head">
            <div>
              <h2 className="app-card__title">{t('recentActivity.title')}</h2>
              <p className="app-card__sub">{t('recentActivity.subtitle')}</p>
            </div>
          </div>

          {isLoadingOrders ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '48px 24px' }}>
              <div style={{ width: 28, height: 28, borderRadius: '50%', border: '2px solid var(--green-ink)', borderTopColor: 'transparent', animation: 'spin 0.75s linear infinite' }} />
              <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
            </div>
          ) : recentOrders.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state__icon">
                <ShoppingBag size={28} />
              </div>
              <h3 className="empty-state__title">{t('recentActivity.empty.title')}</h3>
              <p className="empty-state__sub">{t('recentActivity.empty.description')}</p>
            </div>
          ) : (
            <AdminTable
              caption={t('recentActivity.title')}
              rows={recentOrders}
              rowKey="id"
              columns={recentColumns}
            />
          )}
        </div>
      </div>

      {/* Customize modal */}
    </>
  );
}
