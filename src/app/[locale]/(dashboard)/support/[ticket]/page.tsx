import { Suspense } from 'react';

import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { SupportArea } from '../components/support-area';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('support');
  return { title: t('title') };
}

/**
 * Deep link into one request: `/support/<ticket number>` (as used in the
 * mails Zammad sends) or `/support/<OpenEOS id>`. Only opens what the
 * signed-in user may see; otherwise the overview is shown.
 */
export default async function SupportTicketPage({
  params,
}: {
  params: Promise<{ ticket: string }>;
}) {
  const { ticket } = await params;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <Suspense>
        <SupportArea ticketRef={decodeURIComponent(ticket)} />
      </Suspense>
    </div>
  );
}
