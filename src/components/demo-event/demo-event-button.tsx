'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { FlaskConical } from 'lucide-react';

import { toast } from '@/components/shared/toast';
import { useCreateDemoEvent, useDemoEvent } from '@/hooks/use-demo-event';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import type { DemoEventCreateResult } from '@/types/event';

import { DemoEventCreatedDialog } from './demo-event-created-dialog';

interface Props {
  organizationId: string;
  /** Beschriftung: „Mit Beispieldaten ausprobieren“ oder „Demo-Veranstaltung anlegen“. */
  label?: 'try' | 'create';
  className?: string;
  /** Schon auf der Veranstaltungsseite: zur Anleitung scrollen statt navigieren. */
  onShowGuide?: () => void;
}

export const DEMO_GUIDE_ANCHOR = 'demo-guide';

/**
 * Ein Klick zur Demo-Veranstaltung. Gibt es schon eine, führt der Knopf zu
 * ihr (höchstens eine je Organisation).
 */
export function DemoEventButton({ organizationId, label = 'try', className, onShowGuide }: Props) {
  const t = useTranslations('demoEvent');
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const { data: demo, isLoading, isError } = useDemoEvent(organizationId);
  const createDemo = useCreateDemoEvent();
  const [result, setResult] = useState<DemoEventCreateResult | null>(null);

  // Ältere API ohne Demo-Endpunkt: Knopf weglassen.
  if (!organizationId || isError) return null;

  const showGuide = () => {
    if (onShowGuide) {
      onShowGuide();
      return;
    }
    router.push(`/events#${DEMO_GUIDE_ANCHOR}`);
  };

  const create = async () => {
    try {
      setResult(await createDemo.mutateAsync({ organizationId }));
    } catch (error) {
      toast.error(apiErrorMessage(error, t('createError')));
    }
  };

  const classes = className ?? 'btn btn--ghost btn--sm';

  return (
    <>
      {demo ? (
        <button type="button" className={classes} onClick={showGuide}>
          <FlaskConical size={14} aria-hidden />
          {t('openDemo')}
        </button>
      ) : (
        <button
          type="button"
          className={classes}
          onClick={create}
          disabled={isLoading || createDemo.isPending}
          aria-busy={createDemo.isPending}
        >
          <FlaskConical size={14} aria-hidden />
          {createDemo.isPending ? t('creating') : label === 'create' ? t('createButton') : t('tryWithSampleData')}
        </button>
      )}
      {result && (
        <DemoEventCreatedDialog
          result={result}
          onClose={() => setResult(null)}
          onOpenGuide={() => {
            setResult(null);
            showGuide();
          }}
        />
      )}
    </>
  );
}
