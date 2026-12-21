import type { Metadata } from 'next';

import { pageTitle } from '@/lib/page-title';

import { PromoView } from './promo-view';

const title = pageTitle('promo');

// Aktionslinks sind für Kunden des Partners gedacht, nicht für Suchmaschinen.
export async function generateMetadata(): Promise<Metadata> {
  return { ...(await title()), robots: { index: false, follow: false } };
}

export default async function PromoPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  let decoded = code;
  try {
    decoded = decodeURIComponent(code);
  } catch {
    // Kaputte Kodierung: der Code ist dann ohnehin unbekannt.
  }
  return <PromoView code={decoded} />;
}
