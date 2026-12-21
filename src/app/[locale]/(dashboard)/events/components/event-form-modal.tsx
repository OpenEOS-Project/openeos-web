'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { EventVenue } from '@/types/billing';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import {
  useAllEvents,
  useCreateEvent,
  useEventModeState,
  useSetEventOperatingMode,
  useUpdateEvent,
} from '@/hooks/use-events';
import { resolveEventOperatingMode, type OperatingMode } from '@/lib/operating-mode';
import { EventModeField } from './event-mode-field';
import { usePermissions } from '@/hooks/use-permissions';
import { EventSourceSelect } from '@/components/shared/event-source-select';
import { toast } from '@/components/shared/toast';
import { eventsByStart } from '@/lib/event-copy';
import { useEventPricePreview } from '@/hooks/use-event-price-preview';
import { useDeployment } from '@/components/providers/setup-provider';
import { useLocaleFormat, useIntlLocale } from '@/hooks/use-locale-format';
import { capReduces, cappedPriceOf, showMonthRows } from '@/utils/monthly-cap';
import { MonthlyCapBreakdown } from './monthly-cap-breakdown';
import { shopUrlForEvent } from '@/lib/shop-url';
import { LegalInfoWarning } from '@/components/shared/legal-info-warning';
import { ShopPaymentWarning } from '@/components/shared/shop-payment-warning';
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
import type { ShopOpeningHours, ShopWeekday } from '@/types/event';
import { formatDayStartHour, normalizeDayStartHour, presaleFor } from '@/lib/business-day';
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
      shopTableService: z.boolean().optional(),
      shopServiceFee: z.string().optional(),
      presale: z.boolean().optional(),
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

/** Zeitraum (Beginn und Ende) oder Dauerbetrieb (ohne Ende, nur eigene Installation). */
type ScheduleMode = 'period' | 'permanent';

const WEEKDAYS: ShopWeekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

interface WeeklyRow {
  day: ShopWeekday;
  open: boolean;
  start: string;
  end: string;
}

/** Wochentags-Tabelle des Shops (Dauerbetrieb) als Zeilen; ohne Eintrag geschlossen. */
function toWeeklyRows(hours: ShopOpeningHours | null | undefined): WeeklyRow[] {
  return WEEKDAYS.map((day) => {
    const window = hours?.[day];
    return window
      ? { day, open: true, start: window.start, end: window.end }
      : { day, open: false, start: '11:00', end: '22:00' };
  });
}

function fromWeeklyRows(rows: WeeklyRow[]): ShopOpeningHours {
  const hours: ShopOpeningHours = {};
  for (const row of rows) {
    if (row.open && row.start && row.end) hours[row.day] = { start: row.start, end: row.end };
  }
  return hours;
}

const EMPTY_FORM: EventFormData = {
  name: '',
  description: '',
  startDate: '',
  endDate: '',
  shopEnabled: false,
  shopTableService: true,
  shopServiceFee: '',
  presale: false,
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
  const { formatCurrency, formatDate } = useLocaleFormat();
  const dayFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: '2-digit' }),
    [locale],
  );
  const isEditing = !!event;
  const currentOrganization = useAuthStore((state) => state.currentOrganization);
  const organizationId = currentOrganization?.organizationId || '';
  const [error, setError] = useState<string | null>(null);
  // Festort (Betriebsstätte für die Mitteilung ans Finanzamt), beim Anlegen
  // und Bearbeiten (nur deutsche Organisationen).
  const [venueElsewhere, setVenueElsewhere] = useState(false);
  const [venue, setVenue] = useState<EventVenue>(EMPTY_VENUE);
  const [venueError, setVenueError] = useState(false);
  // Beim Anlegen: eigene Wahl, sonst gilt der Festort der Vorlage.
  const [venueTouched, setVenueTouched] = useState(false);
  const showVenue = (currentOrganization?.organization?.country ?? 'DE').toUpperCase() === 'DE';

  const { data: tableAreas = [] } = useTableAreas(isOpen ? organizationId : '');
  const { data: organization } = useOrganization(isOpen ? organizationId : '');
  const createEvent = useCreateEvent();
  const updateEvent = useUpdateEvent();
  const setEventMode = useSetEventOperatingMode();
  const { isAdmin } = usePermissions();

  /* Vorlage beim Anlegen: ohne eigene Wahl „Nichts übernehmen“ ('').
     Vorgewählt ist nur, was ausdrücklich als Vorlage gewählt wurde
     („Als Vorlage nutzen“ bei der Demo). */
  const { data: allEvents, isLoading: loadingSources } = useAllEvents(isOpen && !isEditing ? organizationId : '');
  const sourceEvents = useMemo(() => eventsByStart(allEvents ?? []), [allEvents]);
  const [chosenSource, setChosenSource] = useState<string | null>(null);
  const copySourceId = chosenSource ?? initialCopySourceId ?? '';
  const copySource = sourceEvents.find((candidate) => candidate.id === copySourceId);

  /* Betriebsart: eigene Wahl, sonst beim Bearbeiten die gespeicherte, beim
     Anlegen die der Vorlage bzw. die Vorgabe der Organisation (wie die API). */
  const [chosenMode, setChosenMode] = useState<OperatingMode | null>(null);
  const modeState = useEventModeState(organizationId, isOpen ? event?.id : null);
  const currentOrg = currentOrganization?.organization;
  const savedMode = modeState.data?.operatingMode ?? resolveEventOperatingMode(currentOrg, event ?? copySource).mode;
  const operatingMode = chosenMode ?? savedMode;

  /* Beim Anlegen mit Vorlage übernimmt die API deren Festort — das Formular
     zeigt ihn deshalb vorausgefüllt, solange niemand selbst gewählt hat. */
  const copySourceVenue = copySource?.venue ?? null;
  useEffect(() => {
    if (isEditing || venueTouched) return;
    setVenueElsewhere(!!copySourceVenue);
    setVenue(copySourceVenue ?? EMPTY_VENUE);
  }, [isEditing, venueTouched, copySourceVenue]);

  /* Die Oeffnungstage stehen neben dem Formular, nicht darin: sie haengen am
     Zeitraum und werden bei jeder Datumsaenderung angeglichen. Ein
     Formularfeld je Tag wuerde bedeuten, Felder zur Laufzeit an- und
     abzumelden. */
  const [shopDays, setShopDays] = useState<ShopDayRow[]>([]);

  /* Dauerbetrieb: nur auf einer eigenen Installation (der Server lehnt ihn
     gehostet ab). Ohne Ende gibt es keine Tagesliste fuer den Shop, dafuer
     eine Wochentags-Tabelle, die von selbst weiterrollt. */
  const deployment = useDeployment();
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('period');
  const [reopen, setReopen] = useState(false);
  const [weeklyRows, setWeeklyRows] = useState<WeeklyRow[]>(() => toWeeklyRows(null));
  const permanentAllowed = deployment.permanentEvents === true;
  const showSchedule = permanentAllowed || event?.isPermanent === true;
  const permanent = scheduleMode === 'permanent';
  const permanentEnded = permanent && event?.isPermanent === true && !!event.endDate && !reopen;
  const dayStartHour = normalizeDayStartHour(
    event?.phaseDetails?.dayStartHour ?? deployment.businessDayStartHour,
  );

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
  /* Echter Verkauf ab dem Vorabend: fest 12 Stunden vor dem ersten Tag, nicht
     einstellbar (die API rechnet ebenso, siehe event-phase.util.ts). */
  const salesLead = event?.phaseDetails?.earlyStartHours ?? 12;
  const salesFromHour = (((dayStartHour - salesLead) % 24) + 24) % 24;

  const startDate = watch('startDate');
  const tablesMode = watch('tablesMode');
  const tablesAllAreas = watch('tablesAllAreas');
  const tablesAreaIds = watch('tablesAreaIds');
  const endDate = watch('endDate');

  useEffect(() => {
    setChosenMode(null);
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
        // „An den Tisch“ im Shop: ohne Angabe an (Bestand).
        shopTableService: event.settings?.enableTableService !== false,
        shopServiceFee: typeof fee === 'number' && fee > 0 ? String(fee) : '',
        presale: event.settings?.sales?.presale === true,
        // Nur ein an der Veranstaltung gesetzter Wert; ohne ihn gilt der
        // der Organisation (Anzeige siehe Auswahlfeld).
        orderingMode: event.settings?.orderingMode,
        tablesMode: event.settings?.tables?.mode ?? 'free',
        tablesAllAreas: !event.settings?.tables?.areaIds,
        tablesAreaIds: event.settings?.tables?.areaIds ?? [],
      });
      setShopDays(start ? fromStoredDays(start, end, event.settings?.shop?.days) : []);
      setScheduleMode(event.isPermanent ? 'permanent' : 'period');
      setReopen(false);
      setWeeklyRows(toWeeklyRows(event.settings?.shop?.openingHours));
      setVenueElsewhere(!!event.venue);
      setVenue(event.venue ?? EMPTY_VENUE);
      setVenueError(false);
    } else {
      reset(EMPTY_FORM);
      setShopDays([]);
      setScheduleMode('period');
      setReopen(false);
      setWeeklyRows(toWeeklyRows(null));
      setVenueElsewhere(false);
      setVenue(EMPTY_VENUE);
      setVenueError(false);
      setVenueTouched(false);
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

  const days = startDate && !permanent ? countEventDays(startDate, endDate || startDate) : 0;
  /* Der Preis gehoert neben den Zeitraum, nicht in den Bezahldialog: dort
     steht er erst, wenn die Einrichtung schon hinter einem liegt. */
  /* Ohne Abrechnung gibt es keinen Preis — und der Endpunkt dahinter
     antwortet mit 404. Die Vorschau wird deshalb gar nicht erst geholt. */
  const preis = useEventPricePreview(
    deployment.billingEnabled ? organizationId : '',
    startDate || undefined,
    endDate || undefined,
    operatingMode,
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
      /* Dauerbetrieb: Wochentags-Tabelle (rollt weiter) statt Tagesliste. */
      const shopSettings = permanent
        ? {
            ...(event?.settings?.shop ?? {}),
            enabled: !!data.shopEnabled,
            hoursMode: 'weekly' as const,
            openingHours: fromWeeklyRows(weeklyRows),
            serviceFee,
          }
        : {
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

      /* Verkaufsfenster: nur der Vorverkauf im Shop — der Vorlauf ist fest. */
      const sales = { presale: presaleFor(permanent, data.presale) };

      /* Den Zeitraum nur schicken, wenn er sich geaendert hat: nach Beginn
         des Verkaufs ist er gesperrt (Ende nur vorziehen), und eine
         Veranstaltung mit Uhrzeit (aus der API) wuerde sonst beim Speichern
         auf Mitternacht gesetzt. */
      const originalStart = event?.startDate ? toDayKey(event.startDate) : '';
      const originalEnd = event?.endDate ? toDayKey(event.endDate) : originalStart;
      const nextEnd = data.endDate || data.startDate;
      const wasPermanent = event?.isPermanent === true;
      const startChanged = !isEditing || data.startDate !== originalStart;
      const datesChanged = startChanged || nextEnd !== originalEnd;
      /* Dauerbetrieb: ohne Ende. Einschalten leert das Ende auf dem Server,
         Ausschalten schickt den Zeitraum mit, „Wieder öffnen“ das leere Ende. */
      let schedule: { startDate?: string; endDate?: string | null; isPermanent?: boolean };
      if (permanent) {
        schedule = {
          ...(startChanged ? { startDate: toIsoAtMidnight(data.startDate) } : {}),
          ...(!wasPermanent ? { isPermanent: true } : {}),
          ...(wasPermanent && reopen ? { endDate: null } : {}),
        };
      } else if (wasPermanent) {
        schedule = {
          isPermanent: false,
          startDate: toIsoAtMidnight(data.startDate),
          endDate: toIsoAtMidnight(nextEnd),
        };
      } else {
        schedule = datesChanged
          ? { startDate: toIsoAtMidnight(data.startDate), endDate: toIsoAtMidnight(nextEnd) }
          : {};
      }
      const payload = {
        name: data.name,
        description: data.description || undefined,
        ...schedule,
      };

      const trimmedVenue = {
        name: venue.name.trim(),
        street: venue.street.trim(),
        zip: venue.zip.trim(),
        city: venue.city.trim(),
      };
      const nextVenue = venueElsewhere ? trimmedVenue : null;
      /* Verglichen mit dem, was ohne Angabe gälte: beim Bearbeiten der
         gespeicherte Festort, beim Anlegen der der Vorlage. */
      const venueBefore = isEditing ? (event?.venue ?? null) : copySourceVenue;
      const venueChanged = JSON.stringify(nextVenue) !== JSON.stringify(venueBefore);
      if (showVenue && venueElsewhere && Object.values(trimmedVenue).some((v) => !v)) {
        setVenueError(true);
        return;
      }

      if (isEditing && event) {
        // Zuerst: lehnt die API ab (inzwischen echte Bestellungen), ist noch nichts gespeichert.
        if (operatingMode !== savedMode) {
          await setEventMode.mutateAsync({ organizationId, id: event.id, mode: operatingMode });
          setChosenMode(null);
        }
        await updateEvent.mutateAsync({
          organizationId,
          id: event.id,
          data: {
            ...payload,
            settings: {
              ...event.settings,
              ...orderingMode,
              shop: shopSettings,
              tables,
              sales,
              enableTableService: data.shopTableService !== false,
            },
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
            endDate: permanent ? undefined : toIsoAtMidnight(nextEnd),
            ...(permanent ? { isPermanent: true } : {}),
            settings: {
              ...orderingMode,
              shop: shopSettings,
              tables,
              sales,
              enableTableService: data.shopTableService !== false,
            },
            ...(copySource ? { copyFromEventId: copySource.id } : {}),
            ...(chosenMode ? { operatingMode: chosenMode } : {}),
            // Nur bei Abweichung mitschicken — wie beim Bearbeiten.
            ...(showVenue && venueChanged ? { venue: nextVenue } : {}),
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
        setChosenMode(null);
        setVenueTouched(false);
      }
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, tErrors('generic')));
    }
  };

  const handleClose = () => {
    reset();
    setError(null);
    setChosenMode(null);
    setChosenSource(null);
    setVenueTouched(false);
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

            {showSchedule && (
              <fieldset
                className="event-schedule"
                style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}
                data-testid="event-schedule"
              >
                <legend className="auth-field__label" style={{ marginBottom: 6 }}>
                  {t('form.schedule.label')}
                </legend>
                <div
                  className="oe-segment"
                  role="radiogroup"
                  aria-label={t('form.schedule.label')}
                  style={{ alignSelf: 'flex-start' }}
                >
                  {(['period', 'permanent'] as ScheduleMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={scheduleMode === mode}
                      className={scheduleMode === mode ? 'is-active' : undefined}
                      /* Einschalten nur, wo der Server es erlaubt; zurück zum
                         Zeitraum geht immer. */
                      disabled={mode === 'permanent' && !permanentAllowed && scheduleMode !== 'permanent'}
                      onClick={() => setScheduleMode(mode)}
                      data-testid={`event-schedule-${mode}`}
                    >
                      {t(`form.schedule.${mode}`)}
                    </button>
                  ))}
                </div>
                <span className="auth-field__hint">
                  {permanent
                    ? t('form.schedule.permanentHint', { time: formatDayStartHour(dayStartHour) })
                    : t('form.schedule.periodHint')}
                </span>
              </fieldset>
            )}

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
                        {permanent ? t('form.schedule.since') : t('form.startDate')}{' '}
                        <span className="auth-field__req">*</span>
                      </span>
                      <input type="date" disabled={datesLocked} {...field} />
                    </label>
                  )}
                />
                {!permanent && (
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
                )}
              </div>
              {permanentEnded && event?.endDate && (
                <Banner tone="info" icon={<Icon name="calendar" />}>
                  <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                    {t('form.schedule.endedOn', {
                      date: parseDayKey(toDayKey(event.endDate)).toLocaleDateString(locale),
                    })}
                    {permanentAllowed && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setReopen(true)}
                        data-testid="event-schedule-reopen"
                      >
                        {t('form.schedule.reopen')}
                      </button>
                    )}
                  </span>
                </Banner>
              )}
              {permanent && reopen && (
                <span className="auth-field__hint">{t('form.schedule.reopenPending')}</span>
              )}
              {errors.startDate && (
                <span role="alert" className="auth-field__error">{t('form.startRequired')}</span>
              )}
              {errors.endDate && (
                <span role="alert" className="auth-field__error">{t('form.endBeforeStart')}</span>
              )}
              {!permanent && (
                <span className="auth-field__hint">
                  {days > 0 ? t('form.dayCount', { days }) : t('form.endHint')}
                </span>
              )}
              {/* Echter Verkauf: fest am Vorabend, nur zur Information. */}
              <span className="auth-field__hint" data-testid="event-sales-start-info">
                {t(salesFromHour > dayStartHour ? 'form.sales.salesStartInfo' : 'form.sales.salesStartInfoSameDay', {
                  hours: salesLead,
                  time: `${String(salesFromHour).padStart(2, '0')}:00`,
                  dayStart: formatDayStartHour(dayStartHour),
                })}
                {event?.realSalesFrom && (
                  <> {t('form.sales.realSalesFrom', phaseMoment(event.realSalesFrom, locale))}</>
                )}
                {event?.phaseDetails?.earlyStartLimitedByMonth && <> {t('form.sales.limitedByMonth')}</>}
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
                    {capReduces(preis)
                      ? t(preis.discountPercent > 0 ? 'form.priceCalcCappedDiscounted' : 'form.priceCalcCapped', {
                          days: preis.days,
                          perDay: formatCurrency(preis.pricePerDay),
                          gross: formatCurrency(preis.price),
                          capped: formatCurrency(cappedPriceOf(preis)),
                          percent: preis.discountPercent,
                          reason: preis.discountReason === 'first-event' ? 'first' : 'organization',
                        })
                      : preis.discountPercent > 0
                        ? t('form.priceCalcDiscounted', {
                            days: preis.days,
                            perDay: formatCurrency(preis.pricePerDay),
                            gross: formatCurrency(preis.price),
                            percent: preis.discountPercent,
                            reason: preis.discountReason === 'first-event' ? 'first' : 'organization',
                          })
                        : t('form.priceCalc', {
                            days: preis.days,
                            perDay: formatCurrency(preis.pricePerDay),
                          })}
                  </span>
                  {preis.discountValidUntil && (
                    <span className="event-price-hint__calc">
                      {t('checkout.discountUntil', { date: formatDate(preis.discountValidUntil) })}
                    </span>
                  )}
                  {/* Monatsdeckel: je Monat, sobald er etwas abzieht oder die
                      Veranstaltung über einen Monatswechsel geht. */}
                  {showMonthRows(preis) && (
                    <MonthlyCapBreakdown price={preis} locale={locale} className="event-price-hint__calc" />
                  )}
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

            <EventModeField
              organization={currentOrg}
              value={operatingMode}
              onChange={setChosenMode}
              isAdmin={isAdmin}
              inheritedFrom={isEditing || chosenMode ? null : copySource ? 'template' : 'organization'}
              state={modeState.data}
              loading={isEditing && modeState.isLoading}
            />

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
                    {/* Online bezahlt wird im Shop nur mit SumUp. */}
                    <ShopPaymentWarning context="shop" operatingMode={operatingMode} />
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
                        der Shop mit der Veranstaltung. Im Dauerbetrieb gibt
                        es kein „vor der Veranstaltung“ – dort ausgeblendet. */}
                    {!permanent && (
                      <Controller
                        name="presale"
                        control={control}
                        render={({ field: presaleField }) => (
                          <Checkbox
                            checked={!!presaleField.value}
                            onChange={(e) => presaleField.onChange(e.target.checked)}
                            data-testid="event-shop-presale"
                          >
                            <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span>{t('form.sales.presale')}</span>
                              <span className="auth-field__hint">{t('form.sales.presaleHint')}</span>
                            </span>
                          </Checkbox>
                        )}
                      />
                    )}

                    {/* „An den Tisch“: Gäste lassen sich die Bestellung an
                        den Tisch bringen (Tischnummer oder Tisch-QR-Code).
                        Aus: im Shop nur Abholung. */}
                    <Controller
                      name="shopTableService"
                      control={control}
                      render={({ field: tableField }) => (
                        <Checkbox
                          checked={tableField.value !== false}
                          onChange={(e) => tableField.onChange(e.target.checked)}
                          data-testid="event-shop-table-service"
                        >
                          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <span>{t('form.shop.tableService')}</span>
                            <span className="auth-field__hint">{t('form.shop.tableServiceHint')}</span>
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

                        {permanent ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="event-shop-weekly">
                            {weeklyRows.map((row) => {
                              const dayLabel = t(`form.shop.weekly.days.${row.day}`);
                              const updateWeekly = (patch: Partial<WeeklyRow>) =>
                                setWeeklyRows((previous) =>
                                  previous.map((r) => (r.day === row.day ? { ...r, ...patch } : r)),
                                );
                              return (
                                <div
                                  key={row.day}
                                  style={{
                                    display: 'grid',
                                    gridTemplateColumns: '92px 18px 1fr 1fr 34px',
                                    alignItems: 'center',
                                    gap: 8,
                                  }}
                                >
                                  <span style={{ fontSize: 13, color: 'var(--ink)' }}>{dayLabel}</span>
                                  <input
                                    type="checkbox"
                                    checked={row.open}
                                    onChange={(e) => updateWeekly({ open: e.target.checked })}
                                    aria-label={t('form.shop.weekly.dayOpen', { day: dayLabel })}
                                    style={{ width: 16, height: 16, accentColor: 'var(--green-ink)', cursor: 'pointer' }}
                                  />
                                  <input
                                    type="time"
                                    value={row.start}
                                    disabled={!row.open}
                                    onChange={(e) => updateWeekly({ start: e.target.value })}
                                    className="input"
                                    style={{ opacity: row.open ? 1 : 0.5 }}
                                  />
                                  <input
                                    type="time"
                                    value={row.end}
                                    disabled={!row.open}
                                    onChange={(e) => updateWeekly({ end: e.target.value })}
                                    className="input"
                                    style={{ opacity: row.open ? 1 : 0.5 }}
                                  />
                                  <span />
                                </div>
                              );
                            })}
                            <p className="auth-field__hint" style={{ margin: '8px 0 0' }}>
                              {t('form.shop.weekly.hint')}
                            </p>
                          </div>
                        ) : shopDays.length === 0 ? (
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

                        {!permanent && (
                          <p className="auth-field__hint" style={{ margin: '8px 0 0' }}>
                            {t('form.shop.openingHoursHint')}
                          </p>
                        )}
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
                      onChange={() => {
                        setVenueElsewhere(false);
                        setVenueTouched(true);
                      }}
                      data-testid="event-venue-home"
                    />
                    {t('form.venue.home')}
                  </label>
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      type="radio"
                      name="event-venue"
                      checked={venueElsewhere}
                      onChange={() => {
                        setVenueElsewhere(true);
                        setVenueTouched(true);
                      }}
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
                          onChange={(e) => {
                            setVenue((prev) => ({ ...prev, [key]: e.target.value }));
                            setVenueTouched(true);
                          }}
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
                            onChange={(e) => {
                              setVenue((prev) => ({ ...prev, [key]: e.target.value }));
                              setVenueTouched(true);
                            }}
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
