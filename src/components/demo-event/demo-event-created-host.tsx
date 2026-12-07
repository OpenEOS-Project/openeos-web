'use client';

import { usePathname, useRouter } from 'next/navigation';

import { useDemoEventDialog } from '@/stores/demo-event-store';

import { DEMO_GUIDE_ANCHOR } from './demo-event-button';
import { DemoEventCreatedDialog } from './demo-event-created-dialog';

/** Dialog nach dem Anlegen der Demo, einmal im Layout eingehängt. */
export function DemoEventCreatedHost() {
  const result = useDemoEventDialog((s) => s.result);
  const clear = useDemoEventDialog((s) => s.clear);
  const router = useRouter();
  const pathname = usePathname();

  if (!result) return null;

  const openGuide = () => {
    clear();
    if (/\/events\/?$/.test(pathname ?? '')) {
      document.getElementById(DEMO_GUIDE_ANCHOR)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    router.push(`/events#${DEMO_GUIDE_ANCHOR}`);
  };

  return <DemoEventCreatedDialog result={result} onClose={clear} onOpenGuide={openGuide} />;
}
