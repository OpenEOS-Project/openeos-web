'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { EventVenue } from '@/types/billing';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useAllEvents, useCreateEvent, useUpdateEvent } from '@/hooks/use-events';
import { EventSourceSelect } from '@/components/shared/event-source-select';
import { toast } from '@/components/shared/toast';
import { eventsByStart } from '@/lib/event-copy';
import { useEventPricePreview } from '@/hooks/use-event-price-preview';
import { useDeployment } from '@/components/providers/setup-provider';
import { useLocaleFormat, useIntlLocale } from '@/hooks/use-locale-format';
import { shopUrlForEvent } from '@/lib/shop-url';
import { LegalInfoWarning } from '@/components/shared/legal-info-warning';
import { getShopUrl } from '@/lib/runtime-config';
import {
  countEventDays,
  DEFAULT_BUSINESS_DAY_START_HOUR,
  fromStoredDays,
  isOvernight,
  parseDayKey,
  syncShopDays,
  toDayKey,
  toIsoAtMidnight,
  toStoredDays,
  type ShopDayRow,
} from '@/lib/event-schedule';
import { useAuthStore } from '@/stores/auth-store';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import { ModalPanel } from '@/components/shared/modal-panel';
import type { Event } from '@/types';
import { SettingToggle } from '@/components/shared/setting-toggle';
import { useTableAreas } from '@/hooks/use-tables';
import { useOrganization } from '@/hooks/use-organizations';
import { resolveOrderingMode } from '@/utils/ordering-mode';
import { Link } from '@/i18n/routing';
import type { TableMode } from '@/types/table';
import { Banner, Checkbox, Icon } from '@openeos/ui';
import { currentEventPhase, phaseMoment } from '@/lib/event-phase';
import '@/styles/event-tables.css';
import '@/styles/event-copy.css';
import { defaultCopySourceId } from '@/lib/demo-event';

// Als Factory, damit die Meldungen ueber next-intl uebersetzt werden —
// ausserhalb der Komponente gibt es noch kein t().
function createEventSchema(t: (key: string) => string, tTables: (key: string) => string) {
  return z
    .object({
      name: z.string().min(1, t('nameRequired')).max(200),
      description: z.string().optional(),
      startDate: z.string().min(1, t('startRequired')),
      orderingMode: z.enum(['immediate', 'tab']).optional(),
      endDate: z.string().optional(),
      shopEnabled: z.boolean().optional(),
      shopServiceFee: z.string().optional(),
      presale: z.boolean().optional(),
      earlyStartHours: z.string().optional(),
      tablesMode: z.enum(['none', 'free', 'predefined']),
      tablesAllAreas: z.boolean(),
      tablesAreaIds: z.array(z.string()),
    })
    .refine((data) => !data.endDate || data.endDate >= data.startDate, {
      path: ['endDate'],
      message: t('endBeforeStart'),
    })
    .refine(
      (data) => data.tablesMode !== 'predefined' || data.tablesAllAreas || data.tablesAreaIds.length > 0,
      { path: ['tablesAreaIds'], message: tTables('areasRequired') },
    );
}

type EventFormData = z.infer<ReturnType<typeof createEventSchema>>;

interface EventFormModalProps {
  isOpen: boolean;
  event?: Event | null;
  onClose: () => void;
  /** Vorgewählte Vorlage (z. B. „Demo als Vorlage nutzen“). */
  initialCopySourceId?: string | null;
}

const EMPTY_VENUE: EventVenue = { name: '', street: '', zip: '', city: '' };

const EMPTY_FORM: EventFormData = {
  name: '',
  description: '',
  startDate: '',
  endDate: '',
  shopEnabled: false,
  shopServiceFee: '',
  presale: false,
  earlyStartHours: '',
  // Ohne Angabe erbt die Veranstaltung den Kassiermodus der Organisation.
  orderingMode: undefined,
  // Ohne Angabe gilt freie Tischnummer — wie vor den Tischen.
  tablesMode: 'free',
  tablesAllAreas: true,
  tablesAreaIds: [],
};

export function EventFormModal({ isOpen, event, onClose, initialCopySourceId = null }: EventFormModalProps) {
  const t = useTranslations('events');
  const tCommon = useTranslations('common');
  const tValidation = useTranslations('validation');
  const tTables = useTranslations('events.form.tables');
  const apiErrorMessage = useApiErrorMessage();
  const validationSchema = useMemo(() => createEventSchema(tValidation, tTables), [tValidation, tTables]);
  const tErrors = useTranslations('errors');
  const locale = useIntlLocale();
  const { formatCurrency } = useLocaleFormat();
  const dayFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: '2-digit' }),
    [locale],
  );
  const isEditing = !!event;
  const currentOrganization = useAuthStore((state) => state.currentOrganization);
  const organizationId = currentOrganization?.organizationId || '';
  const [error, setError] = useState<string | null>(null);
  // Festort (Betriebsstätte für die Mitteilung ans Finanzamt), nur beim Bearbeiten.
  const [venueElsewhere, setVenueElsewhere] = useState(false);
  const [venue, setVenue] = useState<EventVenue>(EMPTY_VENUE);
  const [venueError, setVenueError] = useState(false);
  const showVenue = isEditing && (currentOrganization?.organization?.country ?? 'DE').toUpperCase() === 'DE';

  const { data: tableAreas = [] } = useTableAreas(isOpen ? organizationId : '');
  const { data: organization } = useOrganization(isOpen ? organizationId : '');
  const createEvent = useCreateEvent();
  const updateEvent = useUpdateEvent();

  /* Vorlage beim Anlegen: ohne eigene Wahl die Veranstaltung mit dem
     juengsten Beginn. '' heisst „Nichts übernehmen“. */
  const { data: allEvents, isLoading: loadingSources } = useAllEvents(isOpen && !isEditing ? organizationId : '');
  const sourceEvents = useMemo(() => eventsByStart(allEvents ?? []), [allEvents]);
  const [chosenSource, setChosenSource] = useState<string | null>(null);
  // Ohne eigene Wahl nie die Demo — die gibt es nur ausdrücklich.
  const copySourceId = chosenSource ?? initialCopySourceId ?? defaultCopySourceId(sourceEvents);
  const copySource = sourceEvents.find((candidate) => candidate.id === copySourceId);

  /* Die Oeffnungstage stehen neben dem Formular, nicht darin: sie haengen am
     Zeitraum und werden bei jeder Datumsaenderung angeglichen. Ein
     Formularfeld je Tag wuerde bedeuten, Felder zur Laufzeit an- und
     abzumelden. */
  const [shopDays, setShopDays] = useState<ShopDayRow[]>([]);

  const {
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<EventFormData>({
    resolver: zodResolver(validationSchema),
    defaultValues: EMPTY_FORM,
  });

  /* Phasen: nach Beginn des Verkaufs ist der Beginn fest und das Ende laesst
     sich nur vorziehen; nach dem Ende gar nichts mehr. Der Server prueft
     dasselbe (EVENT_DATES_LOCKED). */
  const phase = currentEventPhase(event);
  const datesLocked = event?.phaseDetails?.datesLocked === true;
  const eventEnded = datesLocked && phase === 'ended';
  const lockedEnd = event?.endDate ? toDayKey(event.endDate) : event?.startDate ? toDayKey(event.startDate) : '';
  const defaultLead = event?.phaseDetails?.earlyStartHours ?? 12;

  const startDate = watch('startDate');
  const tablesMode = watch('tablesMode');
  const tablesAllAreas = watch('tablesAllAreas');
  const tablesAreaIds = watch('tablesAreaIds');
  const endDate = watch('endDate');

  useEffect(() => {
    if (event) {
      const fee = event.settings?.shop?.serviceFee;
      const start = event.startDate ? toDayKey(event.startDate) : '';
      const end = event.endDate ? toDayKey(event.endDate) : start;
      reset({
        name: event.name,
        description: event.description || '',
        startDate: start,
        endDate: end,
        shopEnabled: event.settings?.shop?.enabled === true,
        shopServiceFee: typeof fee === 'number' && fee > 0 ? String(fee) : '',
        presale: event.settings?.sales?.presale === true,
        earlyStartHours:
          typeof event.settings?.sales?.earlyStartHours === 'number'
            ? String(event.settings.sales.earlyStartHours)
            : '',
        // Nur ein an der Veranstaltung gesetzter Wert; ohne ihn gilt der
        // der Organisation (Anzeige siehe Auswahlfeld).
        orderingMode: event.settings?.orderingMode,
        tablesMode: event.settings?.tables?.mode ?? 'free',
        tablesAllAreas: !event.settings?.tables?.areaIds,
        tablesAreaIds: event.settings?.tables?.areaIds ?? [],
      });
      setShopDays(start ? fromStoredDays(start, end, event.settings?.shop?.days) : []);
      setVenueElsewhere(!!event.venue);
      setVenue(event.venue ?? EMPTY_VENUE);
      setVenueError(false);
    } else {
      reset(EMPTY_FORM);
      setShopDays([]);
    }
  }, [event, reset]);

  /* Der Zeitraum bestimmt, welche Tage es gibt. Schon eingestellte Tage
     behalten dabei ihre Uhrzeiten — siehe syncShopDays. */
  useEffect(() => {
    if (!startDate) {
      setShopDays([]);
      return;
    }
    setShopDays((previous) => syncShopDays(startDate, endDate || startDate, previous));
  }, [startDate, endDate]);

  const days = startDate ? countEventDays(startDate, endDate || startDate) : 0;
  /* Der Preis gehoert neben den Zeitraum, nicht in den Bezahldialog: dort
     steht er erst, wenn die Einrichtung schon hinter einem liegt. */
  /* Ohne Abrechnung gibt es keinen Preis — und der Endpunkt dahinter
     antwortet mit 404. Die Vorschau wird deshalb gar nicht erst geholt. */
  const deployment = useDeployment();
  const preis = useEventPricePreview(
    deployment.billingEnabled ? organizationId : '',
    startDate || undefined,
    endDate || undefined,
  );

  const updateDay = (date: string, patch: Partial<ShopDayRow>) =>
    setShopDays((previous) =>
      previous.map((row) => (row.date === date ? { ...row, ...patch } : row)),
    );

  const onSubmit = async (data: EventFormData) => {
    if (!organizationId) return;
    setError(null);

    try {
      const parsedFee = parseFloat(String(data.shopServiceFee ?? '').replace(',', '.'));
      const serviceFee = Number.isFinite(parsedFee) && parsedFee > 0 ? Math.round(parsedFee * 100) / 100 : undefined;
      const shopSettings = {
        enabled: !!data.shopEnabled,
        hoursMode: 'event' as const,
        days: toStoredDays(shopDays),
        serviceFee,
      };

      /* Bereiche nur bei vordefinierten Tischen; null heißt alle. Auch
         gelöschte Bereiche fallen beim Speichern heraus. */
      const knownAreaIds = new Set(tableAreas.map((a) => a.id));
      const tables = {
        mode: data.tablesMode,
        areaIds:
          data.tablesMode === 'predefined' && !data.tablesAllAreas
            ? data.tablesAreaIds.filter((id) => knownAreaIds.has(id))
            : null,
      };

      /* Den Kassiermodus nur schreiben, wenn er an der Veranstaltung gesetzt
         ist — sonst bliebe die Vorgabe der Organisation nach dem ersten
         Speichern als fester Wert hängen. */
      const orderingMode = data.orderingMode ? { orderingMode: data.orderingMode } : {};

      /* Verkaufsfenster: eigener Vorlauf (leer = Standard des Servers) und
         Vorverkauf im Shop. */
      const parsedLead = parseFloat(String(data.earlyStartHours ?? '').replace(',', '.'));
      const sales = {
        presale: !!data.presale,
        earlyStartHours: Number.isFinite(parsedLead) ? parsedLead : null,
      };

      /* Den Zeitraum nur schicken, wenn er sich geaendert hat: nach Beginn
         des Verkaufs ist er gesperrt (Ende nur vorziehen), und eine
         Veranstaltung mit Uhrzeit (aus der API) wuerde sonst beim Speichern
         auf Mitternacht gesetzt. */
      const originalStart = event?.startDate ? toDayKey(event.startDate) : '';
      const originalEnd = event?.endDate ? toDayKey(event.endDate) : originalStart;
      const nextEnd = data.endDate || data.startDate;
      const datesChanged =
        !isEditing || data.startDate !== originalStart || nextEnd !== originalEnd;
      const payload = {
        name: data.name,
        description: data.description || undefined,
        ...(datesChanged
          ? {
              startDate: toIsoAtMidnight(data.startDate),
              endDate: toIsoAtMidnight(nextEnd),
            }
          : {}),
      };

      const trimmedVenue = {
        name: venue.name.trim(),
        street: venue.street.trim(),
        zip: venue.zip.trim(),
        city: venue.city.trim(),
      };
      const nextVenue = venueElsewhere ? trimmedVenue : null;
      const venueChanged = JSON.stringify(nextVenue) !== JSON.stringify(event?.venue ?? null);
      if (showVenue && venueElsewhere && Object.values(trimmedVenue).some((v) => !v)) {
        setVenueError(true);
        return;
      }

      if (isEditing && event) {
        await updateEvent.mutateAsync({
          organizationId,
          id: event.id,
          data: {
            ...payload,
            settings: { ...event.settings, ...orderingMode, shop: shopSettings, tables, sales },
            // Nur bei Änderung mitschicken — ältere API-Stände kennen `venue` nicht.
            ...(showVenue && venueChanged ? { venue: nextVenue } : {}),
          },
        });
      } else {
        const created = await createEvent.mutateAsync({
          organizationId,
          data: {
            ...payload,
            startDate: toIsoAtMidnight(data.startDate),
            settings: { ...orderingMode, shop: shopSettings, tables, sales },
            ...(copySource ? { copyFromEventId: copySource.id } : {}),
          },
        });
        if (copySource && created.copySummary) {
          toast.success(
            t('copyFrom.created', {
              name: copySource.name,
              products: created.copySummary.productsCopied,
              categories: created.copySummary.categoriesCopied,
              stations: created.copySummary.stationsCopied,
            }),
          );
        }
        setChosenSource(null);
      }
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, tErrors('generic')));
    }
  };

  const handleClose = () => {
    reset();
    setError(null);
    setChosenSource(null);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="modal__overlay" onClick={handleClose}>
      <ModalPanel titleId="event-form-modal-title" className="modal__panel--md">
        <div className="modal__head">
          <h2 id="event-form-modal-title">{isEditing ? t('editTitle') : t('create')}</h2>
          <DialogCloseButton onClick={handleClose} />
        </div>

        <form onSubmit={handleSubmit(onSubmit)} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Controller
              name="name"
              control={control}
              render={({ field }) => (
                <label className="auth-field" style={errors.name ? { '--field-border': 'var(--danger)' } as React.CSSProperties : {}}>
                  <span>{t('form.name')} <span className="auth-field__req">*</span></span>
                  <input type="text" placeholder={t('form.namePlaceholder')} {...field} />
                  {errors.name && (
                    <span role="alert" className="auth-field__error">{errors.name.message}</span>
                  )}
                </label>
              )}
            />

            <Controller
              name="description"
              control={control}
              render={({ field }) => (
                <label className="auth-field">
                  <span>{t('form.description')}</span>
                  <input type="text" placeholder={t('form.descriptionPlaceholder')} {...field} />
                </label>
              )}
            />

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="field-row">
                <Controller
                  name="startDate"
                  control={control}
                  render={({ field }) => (
                    <label
                      className="auth-field"
                      style={errors.startDate ? ({ '--field-border': 'var(--danger)' } as React.CSSProperties) : {}}
                    >
                      <span>
                        {t('form.startDate')} <span className="auth-field__req">*</span>
                      </span>
                      <input type="date" disabled={datesLocked} {...field} />
                    </label>
                  )}
                />
                <Controller
                  name="endDate"
                  control={control}
                  render={({ field }) => (
                    <label
                      className="auth-field"
                      style={errors.endDate ? ({ '--field-border': 'var(--danger)' } as React.CSSProperties) : {}}
                    >
                      <span>{t('form.endDate')}</span>
                      <input
                        type="date"
                        min={startDate || undefined}
                        max={datesLocked && lockedEnd ? lockedEnd : undefined}
                        disabled={eventEnded}
                        {...field}
                      />
                    </label>
                  )}
                />
              </div>
              {errors.startDate && (
                <span role="alert" className="auth-field__error">{t('form.startRequired')}</span>
              )}
              {errors.endDate && (
                <span role="alert" className="auth-field__error">{t('form.endBeforeStart')}</span>
              )}
              <span className="auth-field__hint">
                {days > 0 ? t('form.dayCount', { days }) : t('form.endHint')}
              </span>
              {/* Nach Beginn des Verkaufs: Beginn fest, Ende nur vorziehen
                  (verschieben erst wieder ueber den Support). */}
              {datesLocked && (
                <Banner tone="info" icon={<Icon name="lock" />}>
                  {eventEnded ? t('form.sales.datesEnded') : t('form.sales.datesLocked')}
                </Banner>
              )}

              {deployment.billingEnabled && preis && days > 0 && (
                <div className="event-price-hint">
                  <strong className="event-price-hint__sum">
                    {t('form.priceSum', { price: formatCurrency(preis.finalPrice) })}
                  </strong>
                  <span className="event-price-hint__calc">
                    {preis.discountPercent > 0
                      ? t('form.priceCalcDiscounted', {
                          days: preis.days,
                          perDay: formatCurrency(preis.pricePerDay),
                          gross: formatCurrency(preis.price),
                          percent: preis.discountPercent,
                        })
                      : t('form.priceCalc', {
                          days: preis.days,
                          perDay: formatCurrency(preis.pricePerDay),
                        })}
                  </span>
                  {/* Nur hier, wo es um den Preis geht: die Tage oben zaehlen
                      nach Datum, abgerechnet wird von 6 bis 6 Uhr. */}
                  <span className="event-price-hint__calc">
                    {t('form.priceDayRule', {
                      hour: preis.businessDayStartHour ?? DEFAULT_BUSINESS_DAY_START_HOUR,
                    })}
                  </span>
                  {/* Cloud-TSE-Zuschlag nur, wenn einer eingestellt ist
                      (derzeit inklusive): je Veranstaltung, nicht je Tag. */}
                  {preis.tse?.offer && preis.tse.surcharge > 0 && (
                    <span className="event-price-hint__calc" data-testid="event-price-tse">
                      {t(preis.tse.offer === 'included' ? 'form.priceTse' : 'form.priceTseOptional', {
                        amount: formatCurrency(preis.tse.surcharge),
                      })}
                    </span>
                  )}
                  <span className="event-price-hint__free">
                    {t('form.priceTestFree', { max: preis.testEventMaxOrders })}
                  </span>
                </div>
              )}
            </div>

            {!isEditing && sourceEvents.length > 0 && (
              <div className="event-copy-source" data-testid="event-copy-source">
                <Icon name="copy" size={16} />
                <span className="event-copy-source__text">
                  {copySource ? t('copyFrom.line', { name: copySource.name }) : t('copyFrom.lineNone')}
                </span>
                <EventSourceSelect
                  events={sourceEvents}
                  value={copySourceId}
                  onChange={setChosenSource}
                  label={t('copyFrom.label')}
                  noneLabel={t('copyFrom.none')}
                  className="event-copy-source__select"
                />
              </div>
            )}

            <Controller
              name="orderingMode"
              control={control}
              render={({ field }) => (
                <label className="auth-field">
                  <span>{t('form.orderingMode')}</span>
                  {/* Ohne eigenen Wert zeigt das Feld den wirksamen Modus
                      (Organisation, sonst „Sofort“) — wie Kasse und API. */}
                  <select
                    className="select"
                    value={field.value || resolveOrderingMode(null, organization?.settings)}
                    onChange={field.onChange}
                  >
                    <option value="immediate">{t('form.orderingModeImmediate')}</option>
                    <option value="tab">{t('form.orderingModeTab')}</option>
                  </select>
                  <span className="auth-field__hint">
                    {t('form.orderingModeHint')}
                    {!field.value && <> {t('form.orderingModeInherited')}</>}
                  </span>
                </label>
              )}
            />

            <Controller
              name="earlyStartHours"
              control={control}
              render={({ field }) => (
                <label className="auth-field">
                  <span>{t('form.sales.earlyStart')}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="number"
                      min="0"
                      max="24"
                      step="1"
                      inputMode="numeric"
                      placeholder={String(defaultLead)}
                      value={field.value ?? ''}
                      onChange={(e) => field.onChange(e.target.value)}
                      disabled={datesLocked}
                      className="input"
                      style={{ flex: 1, fontFamily: 'var(--oe-f-mono)' }}
                    />
                    <span style={{ fontSize: 12, color: 'color-mix(in oklab, var(--ink) 55%, transparent)' }}>
                      {t('form.sales.earlyStartUnit')}
                    </span>
                  </div>
                  <span className="auth-field__hint">
                    {t('form.sales.earlyStartHint', { hours: defaultLead })}
                    {event?.realSalesFrom && (
                      <> {t('form.sales.realSalesFrom', phaseMoment(event.realSalesFrom, locale))}</>
                    )}
                    {event?.phaseDetails?.earlyStartLimitedByMonth && <> {t('form.sales.limitedByMonth')}</>}
                  </span>
                </label>
              )}
            />

            <Controller
              name="tablesMode"
              control={control}
              render={({ field }) => (
                <label className="auth-field">
                  <span>{tTables('label')}</span>
                  <select
                    className="select"
                    aria-label={tTables('label')}
                    value={field.value}
                    onChange={(e) => field.onChange(e.target.value as TableMode)}
                  >
                    <option value="none">{tTables('none')}</option>
                    <option value="free">{tTables('free')}</option>
                    <option value="predefined">{tTables('predefined')}</option>
                  </select>
                  <span className="auth-field__hint">{tTables(`${field.value}Hint`)}</span>
                </label>
              )}
            />

            {tablesMode === 'predefined' && (
              <fieldset className="event-tables">
                <legend className="event-tables__legend">{tTables('areas')}</legend>
                {tableAreas.length > 0 && (
                  <div className="event-tables__list">
                    <Controller
                      name="tablesAllAreas"
                      control={control}
                      render={({ field }) => (
                        <Checkbox checked={field.value} onChange={(e) => field.onChange(e.target.checked)}>
                          {tTables('allAreas')}
                        </Checkbox>
                      )}
                    />
                    {!tablesAllAreas && (
                      <Controller
                        name="tablesAreaIds"
                        control={control}
                        render={({ field }) => (
                          <>
                            {tableAreas.map((area) => (
                              <Checkbox
                                key={area.id}
                                className="event-tables__area"
                                checked={field.value.includes(area.id)}
                                onChange={(e) =>
                                  field.onChange(
                                    e.target.checked
                                      ? [...field.value, area.id]
                                      : field.value.filter((id) => id !== area.id),
                                  )
                                }
                              >
                                {area.name}
                                <span className="event-tables__count">
                                  {tTables('tableCount', { count: area.tables.filter((x) => x.isActive).length })}
                                </span>
                              </Checkbox>
                            ))}
                          </>
                        )}
                      />
                    )}
                  </div>
                )}
                {errors.tablesAreaIds && (
                  <span role="alert" className="auth-field__error">{errors.tablesAreaIds.message}</span>
                )}
                {(() => {
                  const chosen = tablesAllAreas ? tableAreas : tableAreas.filter((a) => tablesAreaIds.includes(a.id));
                  const count = chosen.reduce((sum, a) => sum + a.tables.filter((x) => x.isActive).length, 0);
                  return count === 0 ? (
                    <Banner tone="warn" icon={<Icon name="alert" />}>
                      {tableAreas.length === 0 ? tTables('noTables') : tTables('noTablesInAreas')}
                    </Banner>
                  ) : null;
                })()}
                <Link href="/tables" className="event-tables__manage">
                  <Icon name="table" />
                  {tTables('manage')}
                </Link>
              </fieldset>
            )}

            <Controller
              name="shopEnabled"
              control={control}
              render={({ field: { value, onChange } }) => {
                const shopUrl = event ? shopUrlForEvent(event.id) : getShopUrl();
                return (
                  <SettingToggle
                    label={t('form.shop.enable')}
                    hint={t('form.shop.enableHint')}
                    checked={!!value}
                    onChange={onChange}
                  >
                    {/* Der Verein verkauft — ohne Impressum und
                        Datenschutzhinweis nimmt der Shop keine Bestellungen
                        an (auch im Testmodus). Einschalten geht trotzdem;
                        die Warnung fuehrt direkt zu den Angaben. */}
                    <LegalInfoWarning context="shop" />
                    {event && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                        <code
                          style={{
                            flex: 1,
                            fontSize: 12,
                            padding: '7px 10px',
                            borderRadius: 8,
                            border: '1px solid color-mix(in oklab, var(--ink) 10%, transparent)',
                            background: 'var(--paper)',
                            color: 'var(--ink)',
                            fontFamily: 'var(--f-mono)',
                            wordBreak: 'break-all',
                          }}
                        >
                          {shopUrl}
                        </code>
                        <button
                          type="button"
                          className="btn btn--ghost"
                          style={{ flexShrink: 0, padding: '7px 12px', fontSize: 12 }}
                          onClick={() => {
                            navigator.clipboard?.writeText(shopUrl);
                          }}
                        >
                          {t('form.shop.copyLink')}
                        </button>
                      </div>
                    )}

                    {/* Vorverkauf: echte Bestellungen schon vor dem
                        Verkaufsfenster der Veranstaltung. Ohne ihn startet
                        der Shop mit der Veranstaltung. */}
                    <Controller
                      name="presale"
                      control={control}
                      render={({ field: presaleField }) => (
                        <Checkbox
                          checked={!!presaleField.value}
                          onChange={(e) => presaleField.onChange(e.target.checked)}
                        >
                          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <span>{t('form.sales.presale')}</span>
                            <span className="auth-field__hint">{t('form.sales.presaleHint')}</span>
                          </span>
                        </Checkbox>
                      )}
                    />

                    <div>
                      {/* Kein .auth-field-Huelle: deren Eingaberegel wuerde auch
                          die Tages-Checkboxen auf Feldhoehe ziehen. */}
                      <div className="form-section__head">
                        <span className="auth-field__label">{t('form.shop.openingHours')}</span>
                      </div>

                        {shopDays.length === 0 ? (
                          <p style={{ fontSize: 12, color: 'color-mix(in oklab, var(--ink) 55%, transparent)', margin: 0 }}>
                            {t('form.shop.periodFirst')}
                          </p>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {shopDays.map((row) => (
                              <div
                                key={row.date}
                                style={{
                                  display: 'grid',
                                  gridTemplateColumns: '92px 18px 1fr 1fr 34px',
                                  alignItems: 'center',
                                  gap: 8,
                                }}
                              >
                                <span style={{ fontSize: 13, color: 'var(--ink)' }}>
                                  {dayFormat.format(parseDayKey(row.date))}
                                </span>
                                <input
                                  type="checkbox"
                                  checked={row.open}
                                  onChange={(e) => updateDay(row.date, { open: e.target.checked })}
                                  aria-label={t('form.shop.dayOpen', { day: dayFormat.format(parseDayKey(row.date)) })}
                                  style={{ width: 16, height: 16, accentColor: 'var(--green-ink)', cursor: 'pointer' }}
                                />
                                <input
                                  type="time"
                                  value={row.start}
                                  disabled={!row.open}
                                  onChange={(e) => updateDay(row.date, { start: e.target.value })}
                                  className="input"
                                  style={{ opacity: row.open ? 1 : 0.5 }}
                                />
                                <input
                                  type="time"
                                  value={row.end}
                                  disabled={!row.open}
                                  onChange={(e) => updateDay(row.date, { end: e.target.value })}
                                  className="input"
                                  style={{ opacity: row.open ? 1 : 0.5 }}
                                />
                                {/* Ohne diesen Hinweis liest sich "10:00 – 02:00"
                                    wie ein Zahlendreher statt wie eine Nacht. */}
                                <span
                                  style={{ fontSize: 11, color: 'color-mix(in oklab, var(--ink) 50%, transparent)' }}
                                  title={t('form.shop.endsNextDay')}
                                >
                                  {row.open && isOvernight(row) ? '+1' : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        <p className="auth-field__hint" style={{ margin: '8px 0 0' }}>
                          {t('form.shop.openingHoursHint')}
                        </p>
                    </div>

                    <div className="auth-field">
                      <span className="auth-field__label">{t('form.shop.serviceFee')}</span>
                        <Controller
                          name="shopServiceFee"
                          control={control}
                          render={({ field: feeField }) => (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                inputMode="decimal"
                                placeholder="0.00"
                                value={feeField.value ?? ''}
                                onChange={(e) => feeField.onChange(e.target.value)}
                                className="input"
                                style={{ flex: 1, fontFamily: 'var(--oe-f-mono)' }}
                              />
                              <span style={{ fontSize: 12, color: 'color-mix(in oklab, var(--ink) 55%, transparent)' }}>
                                {t('form.shop.serviceFeeUnit')}
                              </span>
                            </div>
                          )}
                        />
                        <span className="auth-field__hint">{t('form.shop.serviceFeeHint')}</span>
                    </div>
                  </SettingToggle>
                );
              }}
            />

            {showVenue && (
              <fieldset
                style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}
                data-testid="event-venue"
              >
                <legend style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)', marginBottom: 6 }}>
                  {t('form.venue.question')}
                </legend>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      type="radio"
                      name="event-venue"
                      checked={!venueElsewhere}
                      onChange={() => setVenueElsewhere(false)}
                      data-testid="event-venue-home"
                    />
                    {t('form.venue.home')}
                  </label>
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      type="radio"
                      name="event-venue"
                      checked={venueElsewhere}
                      onChange={() => setVenueElsewhere(true)}
                      data-testid="event-venue-elsewhere"
                    />
                    {t('form.venue.elsewhere')}
                  </label>
                </div>
                {venueElsewhere && (
                  <>
                    {(['name', 'street'] as const).map((key) => (
                      <label key={key} className="auth-field">
                        <span>
                          {t(`form.venue.${key}`)} <span className="auth-field__req">*</span>
                        </span>
                        <input
                          type="text"
                          className="input"
                          value={venue[key]}
                          maxLength={200}
                          onChange={(e) => setVenue((prev) => ({ ...prev, [key]: e.target.value }))}
                          data-testid={`event-venue-${key}`}
                        />
                      </label>
                    ))}
                    <div className="field-row field-row--narrow-start">
                      {(['zip', 'city'] as const).map((key) => (
                        <label key={key} className="auth-field">
                          <span>
                            {t(`form.venue.${key}`)} <span className="auth-field__req">*</span>
                          </span>
                          <input
                            type="text"
                            className="input"
                            value={venue[key]}
                            maxLength={key === 'zip' ? 10 : 100}
                            onChange={(e) => setVenue((prev) => ({ ...prev, [key]: e.target.value }))}
                            data-testid={`event-venue-${key}`}
                          />
                        </label>
                      ))}
                    </div>
                    {venueError && (
                      <span role="alert" className="auth-field__error">
                        {t('form.venue.incomplete')}
                      </span>
                    )}
                  </>
                )}
                <span className="auth-field__hint">{t('form.venue.hint')}</span>
              </fieldset>
            )}

            {error && (
              <div role="alert" style={{ padding: '10px 14px', borderRadius: 8, background: 'color-mix(in oklab, var(--danger) 10%, var(--paper))', color: 'var(--danger)', fontSize: 13 }}>
                {error}
              </div>
            )}
          </div>

          <div className="modal__foot">
            <button type="button" className="btn btn--ghost" onClick={handleClose} disabled={isSubmitting}>
              {tCommon('cancel')}
            </button>
            <button type="submit" className="btn btn--primary" disabled={isSubmitting || loadingSources}>
              {isSubmitting ? tCommon('saving') : isEditing ? tCommon('save') : tCommon('create')}
            </button>
          </div>
        </form>
      </ModalPanel>
    </div>
  );
}
