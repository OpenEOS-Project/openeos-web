'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import { useOrgCurrency } from '@/hooks/use-org-currency';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

import { Banner, Button, Icon } from '@openeos/ui';

import { ProductImage } from '@/components/shared/product-image';
import { PosIconImage } from '@/components/shared/pos-icon-image';
import { PosIconPicker } from '@/components/shared/pos-icon-picker';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import { toast } from '@/components/shared/toast';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useCategories } from '@/hooks/use-categories';
import { useCreateProduct, useUpdateProduct } from '@/hooks/use-products';
import { useProductionStations } from '@/hooks/use-production-stations';
import { usePfandTypes } from '@/hooks/use-pfand-types';
import { useAssistantUsable, useIconSuggestions } from '@/hooks/use-assistant';
import { uploadsApi } from '@/lib/api-client';
import { useAuthStore } from '@/stores/auth-store';
import type { Category } from '@/types/category';
import type { Product, ProductOptionGroup } from '@/types/product';

import { CategoryFormModal } from '@/components/shared/category-form-modal';
import { SettingToggle } from '@/components/shared/setting-toggle';
import { AiSuggestionLabel } from '@/components/shared/ai-suggestion-label';
import { hasModelSuggestion } from '@/lib/assistant';
import { PriceInput } from '@/components/shared/price-input';
import { useTaxRates } from '@/hooks/use-tax-rates';
import { defaultProductTaxRate, formatRateNumber, productRateOptions } from '@/lib/tax-rate-options';
import { parsePosIcon } from '@/utils/product-icon';
import '@/styles/assistant.css';

// Als Factory, damit die Meldungen ueber next-intl uebersetzt werden —
// ausserhalb der Komponente gibt es noch kein t().
function createProductSchema(t: (key: string) => string) {
  return z.object({
    name: z.string().min(1, t('nameRequired')).max(200),
    description: z.string().optional(),
    categoryId: z.guid(t('categoryRequired')),
    price: z.coerce.number<number>().min(0, t('priceNotNegative')),
    taxRate: z.coerce.number<number>().min(0).max(100).optional(),
    isActive: z.boolean(),
    isAvailable: z.boolean(),
    trackInventory: z.boolean(),
    stockQuantity: z.coerce.number<number>().min(0).optional(),
    stockUnit: z.string().optional(),
    sortOrder: z.coerce.number<number>().min(0).optional(),
    productionStationId: z.string().optional(),
    pfandTypeId: z.string().optional(),
    isFavorite: z.boolean(),
  });
}

type ProductFormData = z.infer<ReturnType<typeof createProductSchema>>;

interface ProductFormModalProps {
  isOpen: boolean;
  eventId: string;
  product?: Product | null;
  onClose: () => void;
}

export function ProductFormModal({ isOpen, eventId, product, onClose }: ProductFormModalProps) {
  const t = useTranslations('products');
  const { currency } = useOrgCurrency();
  const tCommon = useTranslations('common');
  const tValidation = useTranslations('validation');
  const tIcon = useTranslations('posIconPicker');
  const apiErrorMessage = useApiErrorMessage();
  const { formatCurrency } = useLocaleFormat();
  // Vorgabe fuer neue Produkte in der Sprache der Oberflaeche; gespeichert
  // wird der Text, den das Feld beim Absenden enthaelt.
  const defaultStockUnit = t('form.defaultStockUnit');
  const validationSchema = useMemo(() => createProductSchema(tValidation), [tValidation]);
  const isEditing = !!product;

  const { data: categories } = useCategories(eventId);
  const { data: productionStations } = useProductionStations(eventId);
  const createProduct = useCreateProduct();
  const updateProduct = useUpdateProduct();
  const currentOrganization = useAuthStore((state) => state.currentOrganization);
  const uiLocale = useLocale();
  const organizationId = currentOrganization?.organizationId || '';

  /* Welche Steuersätze zur Auswahl stehen, hängt an der Organisation:
     ein steuerbefreiter Verein bekommt nur 0 %. */
  const { data: apiTaxRates, isError: taxRatesError, legacy } = useTaxRates(organizationId || undefined);
  // Ohne Sätze würde ein neues Produkt mit 0 % gespeichert: Speichern sperren (Laden und Fehler).
  // Ältere API (feste Liste): nichts zu laden, Vorgabe 0 % wie bisher.
  const taxRatesUnavailable = !legacy && !apiTaxRates;
  const taxRates = useMemo(() => productRateOptions(apiTaxRates ?? []), [apiTaxRates]);
  const defaultTaxRate = legacy ? 0 : defaultProductTaxRate(currentOrganization?.organization?.country, taxRates);
  const taxExempt = taxRates.length === 1 && taxRates[0].rate === 0;
  const { data: pfandTypes } = usePfandTypes(organizationId || undefined);

  const [optionGroups, setOptionGroups] = useState<ProductOptionGroup[]>([]);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  /* Produkt-Icon (`pos-icon:<id>`) — hat an der Kasse Vorrang vor dem Foto. */
  const [icon, setIcon] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isIconPickerOpen, setIsIconPickerOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  /* Icon-Vorschlag (Assistent): holt zum eingegebenen Namen bis zu drei
     passende Produkt-Icons; nur sichtbar, wenn die Organisation die
     Assistent-Funktionen eingeschaltet hat. */
  const assistantUsable = useAssistantUsable(organizationId || undefined);
  const iconSuggestions = useIconSuggestions(organizationId);
  const [suggestedFor, setSuggestedFor] = useState<string | null>(null);
  const [isCategoryFormOpen, setIsCategoryFormOpen] = useState(false);
  const categoryFieldId = useId();

  const {
    control,
    handleSubmit,
    reset,
    watch,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<ProductFormData>({
    resolver: zodResolver(validationSchema),
    defaultValues: {
      name: '',
      description: '',
      categoryId: '',
      price: 0,
      taxRate: 0,
      isActive: true,
      isAvailable: true,
      trackInventory: false,
      stockQuantity: 0,
      stockUnit: defaultStockUnit,
      sortOrder: 0,
      productionStationId: '',
      pfandTypeId: '',
      isFavorite: false,
    },
  });

  const trackInventory = watch('trackInventory');
  const productName = watch('name');

  const suggestIcons = () => {
    const name = productName?.trim();
    if (!name) {
      toast.error(t('form.iconSuggest.needName'));
      return;
    }
    setSuggestedFor(name);
    iconSuggestions.mutate([name], {
      onError: (err) => {
        setSuggestedFor(null);
        toast.error(apiErrorMessage(err, tCommon('error')));
      },
    });
  };
  const suggested = suggestedFor
    ? (iconSuggestions.data?.find((entry) => entry.name === suggestedFor)?.suggestions ?? []).slice(0, 3)
    : [];
  const isActiveVal = watch('isActive');
  const isAvailableVal = watch('isAvailable');

  useEffect(() => {
    if (product) {
      reset({
        name: product.name,
        description: product.description || '',
        categoryId: product.categoryId,
        price: product.price,
        taxRate: product.taxRate ?? 0,
        isActive: product.isActive,
        isAvailable: product.isAvailable,
        trackInventory: product.trackInventory,
        stockQuantity: product.stockQuantity,
        stockUnit: product.stockUnit || defaultStockUnit,
        sortOrder: product.sortOrder,
        productionStationId: product.productionStationId || '',
        pfandTypeId: product.pfandTypeId || '',
        isFavorite: product.isFavorite ?? false,
      });
      setOptionGroups(product.options?.groups || []);
      setImageUrl(product.imageUrl ?? null);
      setIcon(product.icon ?? null);
    } else {
      reset({
        name: '',
        description: '',
        categoryId: '',
        price: 0,
      taxRate: 0,
        isActive: true,
        isAvailable: true,
        trackInventory: false,
        stockQuantity: 0,
        stockUnit: defaultStockUnit,
        sortOrder: 0,
        productionStationId: '',
        pfandTypeId: '',
        isFavorite: false,
      });
      setOptionGroups([]);
      setImageUrl(null);
      setIcon(null);
    }
  }, [product, reset, defaultStockUnit]);

  // Neues Produkt: Vorgabe-Satz (CH: Normalsatz), sobald die Sätze da sind —
  // aber nur, solange der Nutzer noch nichts gewählt hat (Feld auf 0).
  useEffect(() => {
    if (isOpen && !product && defaultTaxRate !== 0 && getValues('taxRate') === 0) {
      setValue('taxRate', defaultTaxRate);
    }
  }, [isOpen, product, defaultTaxRate, getValues, setValue]);

  const handleAddGroup = () => {
    setOptionGroups([...optionGroups, { name: '', type: 'multiple', required: false, options: [] }]);
  };

  const handleRemoveGroup = (groupIndex: number) => {
    setOptionGroups(optionGroups.filter((_, i) => i !== groupIndex));
  };

  const handleUpdateGroup = (groupIndex: number, field: keyof ProductOptionGroup, value: unknown) => {
    setOptionGroups(optionGroups.map((g, i) => (i === groupIndex ? { ...g, [field]: value } : g)));
  };

  const handleAddOption = (groupIndex: number) => {
    setOptionGroups(
      optionGroups.map((g, i) =>
        i === groupIndex
          ? { ...g, options: [...g.options, { name: '', priceModifier: 0, default: false }] }
          : g,
      ),
    );
  };

  const handleRemoveOption = (groupIndex: number, optionIndex: number) => {
    setOptionGroups(
      optionGroups.map((g, i) =>
        i === groupIndex
          ? { ...g, options: g.options.filter((_, oi) => oi !== optionIndex) }
          : g,
      ),
    );
  };

  const handleUpdateOption = (groupIndex: number, optionIndex: number, field: string, value: unknown) => {
    setOptionGroups(
      optionGroups.map((g, i) =>
        i === groupIndex
          ? { ...g, options: g.options.map((o, oi) => (oi === optionIndex ? { ...o, [field]: value } : o)) }
          : g,
      ),
    );
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !organizationId) return;
    setIsUploading(true);
    try {
      const result = await uploadsApi.uploadProductImage(organizationId, file);
      setImageUrl(result.data.url);
    } catch {
      // Upload failed — silently ignore
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCategoryCreated = (category: Category) => {
    setValue('categoryId', category.id);
    setIsCategoryFormOpen(false);
  };

  const onSubmit = async (data: ProductFormData) => {
    if (!eventId) return;

    try {
      const cleanedGroups = optionGroups
        .filter((g) => g.name.trim())
        .map((g) => ({ ...g, options: g.options.filter((o) => o.name.trim()) }));

      const payload = {
        name: data.name,
        description: data.description || undefined,
        categoryId: data.categoryId,
        price: data.price,
        /* Bei Steuerbefreiung zaehlt die 0, die im Feld steht — nicht ein
           alter Satz aus der Zeit, als die Organisation noch steuerpflichtig
           war. Sonst schickte das Formular etwas anderes, als es anzeigt,
           und der Server wiese es zu Recht zurueck. */
        taxRate: taxExempt ? 0 : data.taxRate ?? 0,
        isActive: data.isActive,
        isAvailable: data.isAvailable,
        trackInventory: data.trackInventory,
        stockQuantity: data.trackInventory ? data.stockQuantity : undefined,
        stockUnit: data.trackInventory ? data.stockUnit : undefined,
        sortOrder: data.sortOrder,
        options: { groups: cleanedGroups },
        productionStationId: data.productionStationId || null,
        pfandTypeId: data.pfandTypeId || null,
        isFavorite: data.isFavorite,
      };

      if (isEditing && product) {
        await updateProduct.mutateAsync({
          eventId,
          id: product.id,
          data: { ...payload, imageUrl: imageUrl || null, icon: icon || null },
        });
      } else {
        await createProduct.mutateAsync({
          eventId,
          data: { ...payload, imageUrl: imageUrl || undefined, icon: icon || undefined },
        });
      }
      onClose();
    } catch {
      // Error is handled by the mutation
    }
  };

  const handleClose = () => {
    reset();
    setOptionGroups([]);
    setImageUrl(null);
    setIcon(null);
    setSuggestedFor(null);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <>
      <div className="modal__overlay" onClick={handleClose}>
        <div className="modal__panel modal__panel--lg" onClick={(e) => e.stopPropagation()}>
          <div className="modal__head">
            <h2>{isEditing ? t('edit') : t('create')}</h2>
            <DialogCloseButton onClick={handleClose} />
          </div>

          <form onSubmit={handleSubmit(onSubmit)}>
            <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {taxRatesError && (
                <Banner tone="danger" icon={<Icon name="alert" />}>
                  {tCommon('taxRatesError')}
                </Banner>
              )}

              {/* Produkt-Icon und Foto: das Icon gewinnt, ohne beides zeigt
                  die Kasse das Icon der Kategorie (utils/product-icon.ts). */}
              <div className="auth-field">
                <span className="auth-field__label">{t('form.image.title')}</span>
                <div className="icon-field">
                  <ProductImage
                    product={{ icon, imageUrl }}
                    category={categories?.find((c) => c.id === watch('categoryId'))}
                    productName={watch('name') || '?'}
                    size="lg"
                  />
                  <div className="icon-field__actions">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      style={{ display: 'none' }}
                      onChange={handleFileUpload}
                    />
                    <Button variant="secondary" size="sm" onClick={() => setIsIconPickerOpen(true)}>
                      <Icon name="grid" />
                      {icon ? tIcon('change') : tIcon('choose')}
                    </Button>
                    {icon && (
                      <Button variant="quiet" size="sm" onClick={() => setIcon(null)}>
                        {tIcon('remove')}
                      </Button>
                    )}
                    {assistantUsable && (
                      <Button variant="ghost" size="sm" disabled={iconSuggestions.isPending} onClick={suggestIcons}>
                        {iconSuggestions.isPending ? t('form.iconSuggest.loading') : t('form.iconSuggest.button')}
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" disabled={isUploading} onClick={() => fileInputRef.current?.click()}>
                      {isUploading ? t('form.image.uploading') : t('form.image.upload')}
                    </Button>
                    {imageUrl && (
                      <Button variant="danger-quiet" size="sm" onClick={() => setImageUrl(null)}>
                        {t('form.image.remove')}
                      </Button>
                    )}
                  </div>
                  {suggestedFor && !iconSuggestions.isPending && (
                    <div className="icon-suggest" role="group" aria-label={t('form.iconSuggest.title', { name: suggestedFor })}>
                      <span>{suggested.length > 0 ? t('form.iconSuggest.title', { name: suggestedFor }) : t('form.iconSuggest.none')}</span>
                      {/* Nur Modell-Treffer sind KI-generiert; Treffer aus dem
                          Icon-Verzeichnis (Wortvergleich) nicht. */}
                      {hasModelSuggestion(suggested) && <AiSuggestionLabel />}
                      {suggested.length > 0 && (
                        <div className="icon-suggest__options">
                          {suggested.map((suggestion) => {
                            const id = parsePosIcon(suggestion.icon);
                            if (!id) return null;
                            const label = id.replace(/-/g, ' ');
                            const active = icon === suggestion.icon;
                            // Modell-Treffer sind nur eine Vermutung: gedämpft dargestellt.
                            const fromModel = suggestion.source === 'model';
                            const text = t(fromModel ? 'form.iconSuggest.useModel' : 'form.iconSuggest.use', { label });
                            const className = [
                              'icon-suggest__btn',
                              active ? 'is-selected' : '',
                              fromModel ? 'icon-suggest__btn--model' : '',
                            ].filter(Boolean).join(' ');
                            return (
                              <button
                                key={suggestion.icon}
                                type="button"
                                className={className}
                                title={text}
                                aria-label={text}
                                aria-pressed={active}
                                onClick={() => {
                                  setIcon(suggestion.icon);
                                  if (imageUrl?.startsWith('pos-icon:')) setImageUrl(null);
                                }}
                              >
                                <PosIconImage id={id} />
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                  <p className="icon-field__hint">{icon ? tIcon('iconWins') : tIcon('fromCategory')}</p>
                </div>
              </div>

              {/* Name + Category */}
              <div className="field-row">
                <Controller
                  name="name"
                  control={control}
                  render={({ field }) => (
                    <label className="auth-field">
                      <span>{t('form.name')} <span className="auth-field__req">*</span></span>
                      <input type="text" placeholder={t('form.namePlaceholder')} {...field} />
                      {errors.name && <span role="alert" className="auth-field__error">{errors.name.message}</span>}
                    </label>
                  )}
                />

                <Controller
                  name="categoryId"
                  control={control}
                  render={({ field }) => (
                    <div className="auth-field">
                      <label className="auth-field__label" htmlFor={categoryFieldId}>
                        {t('form.category')} <span className="auth-field__req">*</span>
                      </label>
                      <div className="auth-field__control">
                        <select
                          id={categoryFieldId}
                          className="select"
                          value={field.value || ''}
                          onChange={(e) => field.onChange(e.target.value)}
                          onBlur={field.onBlur}
                        >
                          <option value="">{t('form.categoryPlaceholder')}</option>
                          {categories?.map((cat) => (
                            <option key={cat.id} value={cat.id}>{cat.name}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn btn--ghost btn--field"
                          onClick={() => setIsCategoryFormOpen(true)}
                          title={t('form.createCategory')}
                          aria-label={t('form.createCategory')}
                        >
                          <Icon name="plus" />
                        </button>
                      </div>
                      {errors.categoryId && (
                        <span role="alert" className="auth-field__error">{errors.categoryId.message}</span>
                      )}
                    </div>
                  )}
                />
              </div>

              {/* Description */}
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

              {/* Preis und Steuersatz gehören zusammen gelesen — ein Betrag
                  ohne seinen Satz sagt nicht, was der Gast zahlt. */}
              <div className="field-row">
                <Controller
                  name="price"
                  control={control}
                  render={({ field }) => (
                    <label className="auth-field">
                      <span>{t('form.price')} <span className="auth-field__req">*</span></span>
                      <PriceInput
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        invalid={!!errors.price}
                      />
                      {/* invalid_type = unlesbare Eingabe (NaN); das meldet PriceInput selbst. */}
                      {errors.price && errors.price.type !== 'invalid_type' && <span role="alert" className="auth-field__error">{errors.price.message}</span>}
                    </label>
                  )}
                />

                {/* Bei einer steuerbefreiten Organisation bleibt das Feld
                    sichtbar, steht auf 0 und lässt sich nicht ändern. Es
                    ganz wegzulassen sähe aus, als sei der Satz ungeklärt —
                    er ist geklärt, nur eben null. */}
                <Controller
                  name="taxRate"
                  control={control}
                  render={({ field }) => (
                    <label className="auth-field">
                      <span>{t('form.taxRate.label')}</span>
                      <select
                        className="select"
                        value={String(taxExempt ? 0 : field.value ?? 0)}
                        disabled={taxExempt}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                        onBlur={field.onBlur}
                      >
                        {taxRates.map((option) => (
                          <option key={option.rate} value={option.rate}>
                            {t(`form.taxRate.${option.labelKey}`, {
                              // Schweiz: „8.1 %“, sonst nach der Sprache wie bisher.
                              rate: formatRateNumber(option.rate, uiLocale, currentOrganization?.organization?.country),
                            })}
                          </option>
                        ))}
                      </select>
                      {/* Der Hinweis gehoert unter das Feld, das er erklaert.
                          Ueber die ganze Breite gesetzt sah er aus, als
                          betraefe er auch den Preis. */}
                      {/* Als <p class="auth-field__hint">, nicht als <span>:
                          ".auth-field > span" ist die Beschriftung und setzt
                          Grossbuchstaben in Schreibmaschinenschrift — der
                          Hinweis kam darin als zweite Ueberschrift heraus. */}
                      {taxExempt && (
                        <p className="auth-field__hint" style={{ margin: '4px 0 0' }}>
                          {t('form.taxRate.exemptHint')}
                        </p>
                      )}
                    </label>
                  )}
                />
              </div>

              {/* Production Station */}
              {(productionStations?.length ?? 0) > 0 && (
                <Controller
                  name="productionStationId"
                  control={control}
                  render={({ field }) => (
                    <label className="auth-field">
                      <span>{t('form.productionStation')}</span>
                      <select className="select" value={field.value || ''} onChange={field.onChange} onBlur={field.onBlur}>
                        <option value="">{t('form.productionStationNone')}</option>
                        {productionStations?.map((station) => (
                          <option key={station.id} value={station.id}>{station.name}</option>
                        ))}
                      </select>
                      <span className="auth-field__hint">
                        {field.value ? t('form.productionStationOverride') : t('form.productionStationInherit')}
                      </span>
                    </label>
                  )}
                />
              )}

              {/* Pfand (deposit) type */}
              {(pfandTypes?.length ?? 0) > 0 && (
                <Controller
                  name="pfandTypeId"
                  control={control}
                  render={({ field }) => (
                    <label className="auth-field">
                      <span>{t('form.pfandType')}</span>
                      <select className="select" value={field.value || ''} onChange={field.onChange} onBlur={field.onBlur}>
                        <option value="">{t('form.pfandTypeNone')}</option>
                        {pfandTypes?.map((pt) => (
                          <option key={pt.id} value={pt.id}>
                            {pt.name} (+{formatCurrency(Number(pt.amount))})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                />
              )}

              {/* Option Groups */}
              <div>
                <div className="form-section__head">
                  <span className="auth-field__label">{t('form.optionGroups')}</span>
                  <button type="button" className="btn btn--ghost btn--xs" onClick={handleAddGroup}>
                    <Icon name="plus" />
                    {t('form.addGroup')}
                  </button>
                </div>

                {optionGroups.map((group, groupIndex) => (
                  <div key={groupIndex} style={{ border: '1px solid color-mix(in oklab, var(--ink) 10%, transparent)', borderRadius: 10, padding: 12, marginBottom: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="text"
                        className="input"
                        // .input/.select haben global width:100% — ohne feste
                        // Breite der Auswahl verdraengt sie das Namensfeld.
                        style={{ flex: '1 1 0', minWidth: 120 }}
                        placeholder={t('form.groupNamePlaceholder')}
                        value={group.name}
                        onChange={(e) => handleUpdateGroup(groupIndex, 'name', e.target.value)}
                      />
                      <select
                        className="select"
                        style={{ flex: 'none', width: 'auto' }}
                        value={group.type}
                        onChange={(e) => handleUpdateGroup(groupIndex, 'type', e.target.value)}
                      >
                        <option value="single">{t('form.typeSingle')}</option>
                        <option value="multiple">{t('form.typeMultiple')}</option>
                        <option value="ingredients">{t('form.typeIngredients')}</option>
                      </select>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--ink)', whiteSpace: 'nowrap', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={group.required}
                          onChange={(e) => handleUpdateGroup(groupIndex, 'required', e.target.checked)}
                        />
                        {t('form.required')}
                      </label>
                      <button type="button" className="btn btn--ghost btn--field" style={{ color: 'var(--danger)' }} onClick={() => handleRemoveGroup(groupIndex)} aria-label={tCommon('delete')}>
                        <Icon name="x" />
                      </button>
                    </div>

                    {group.options.length > 0 && (
                      <div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 100px 84px var(--oe-control-h-md, 34px)', gap: 6, marginBottom: 4 }}>
                          <span className="auth-field__label">{t('form.optionName')}</span>
                          <span className="auth-field__label">{t('form.optionPrice', { currency: currency.symbol })}</span>
                          <span className="auth-field__label">
                            {group.type === 'ingredients' ? t('form.includedOption') : t('form.defaultOption')}
                          </span>
                          <span />
                        </div>
                        {group.options.map((option, optionIndex) => (
                          <div key={optionIndex} style={{ display: 'grid', gridTemplateColumns: '1fr 100px 84px var(--oe-control-h-md, 34px)', gap: 6, marginBottom: 4, alignItems: 'center' }}>
                            <input
                              type="text"
                              className="input"
                              placeholder={t('form.optionName')}
                              value={option.name}
                              onChange={(e) => handleUpdateOption(groupIndex, optionIndex, 'name', e.target.value)}
                            />
                            <input
                              type="number"
                              step="0.01"
                              className="input"
                              placeholder="0.00"
                              value={option.priceModifier}
                              onChange={(e) => handleUpdateOption(groupIndex, optionIndex, 'priceModifier', parseFloat(e.target.value) || 0)}
                            />
                            <div style={{ display: 'flex', justifyContent: 'center' }}>
                              <input
                                type="checkbox"
                                checked={option.default ?? false}
                                onChange={(e) => handleUpdateOption(groupIndex, optionIndex, 'default', e.target.checked)}
                              />
                            </div>
                            <button type="button" className="btn btn--ghost btn--field" onClick={() => handleRemoveOption(groupIndex, optionIndex)} aria-label={tCommon('delete')}>
                              <Icon name="x" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      className="btn btn--quiet btn--xs"
                      style={{ alignSelf: 'flex-start', color: 'var(--green-ink)' }}
                      onClick={() => handleAddOption(groupIndex)}
                    >
                      <Icon name="plus" />
                      {t('form.addOption')}
                    </button>
                  </div>
                ))}
              </div>

              {/* Status Toggles */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Controller
                name="isFavorite"
                control={control}
                render={({ field }) => (
                  <SettingToggle
                    label={t('favorite')}
                    hint={t('favoriteHint')}
                    checked={!!field.value}
                    onChange={field.onChange}
                  />
                )}
              />

              <Controller
                name="isActive"
                control={control}
                render={({ field }) => (
                  <SettingToggle
                    label={t('form.isActive')}
                    hint={t('form.activeDescription')}
                    checked={!!field.value}
                    onChange={field.onChange}
                  />
                )}
              />

              <Controller
                name="isAvailable"
                control={control}
                render={({ field }) => (
                  <SettingToggle
                    label={t('form.isAvailable')}
                    hint={t('form.availableDescription')}
                    checked={!!field.value}
                    onChange={field.onChange}
                  />
                )}
              />

              <Controller
                name="trackInventory"
                control={control}
                render={({ field }) => (
                  <SettingToggle
                    label={t('form.trackInventory')}
                    hint={t('form.trackInventoryDescription')}
                    checked={!!field.value}
                    onChange={field.onChange}
                  />
                )}
              />
              </div>

              {/* Inventory Fields */}
              {trackInventory && (
                <div className="field-row" style={{ border: '1px solid color-mix(in oklab, var(--ink) 10%, transparent)', borderRadius: 10, padding: 12 }}>
                  <Controller
                    name="stockQuantity"
                    control={control}
                    render={({ field }) => (
                      <label className="auth-field">
                        <span>{t('form.stockQuantity')}</span>
                        <input type="number" value={String(field.value ?? 0)} onChange={field.onChange} onBlur={field.onBlur} />
                      </label>
                    )}
                  />

                  <Controller
                    name="stockUnit"
                    control={control}
                    render={({ field }) => (
                      <label className="auth-field">
                        <span>{t('form.stockUnit')}</span>
                        <input type="text" placeholder={defaultStockUnit} {...field} />
                      </label>
                    )}
                  />
                </div>
              )}
            </div>

            <div className="modal__foot">
              <button type="button" className="btn btn--ghost" onClick={handleClose} disabled={isSubmitting}>
                {tCommon('cancel')}
              </button>
              <button type="submit" className="btn btn--primary" disabled={isSubmitting || taxRatesUnavailable}>
                {isSubmitting ? tCommon('saving') : isEditing ? tCommon('save') : tCommon('create')}
              </button>
            </div>
          </form>
        </div>
      </div>

      <CategoryFormModal
        isOpen={isCategoryFormOpen}
        eventId={eventId}
        onClose={() => setIsCategoryFormOpen(false)}
        onCreated={handleCategoryCreated}
      />

      <PosIconPicker
        isOpen={isIconPickerOpen}
        value={icon ?? (imageUrl?.startsWith('pos-icon:') ? imageUrl : null)}
        onClose={() => setIsIconPickerOpen(false)}
        onSelect={(value) => {
          setIcon(value);
          // Altes POS-Icon im Bildfeld ablösen; ein Foto bleibt stehen.
          if (imageUrl?.startsWith('pos-icon:')) setImageUrl(null);
        }}
      />
    </>
  );
}
