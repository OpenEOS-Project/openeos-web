/** Doku „Mitteilung ans Finanzamt“ (Cloud-TSE, § 146a Abs. 4 AO). */
export function taxNotificationDocsUrl(locale: string): string {
  return locale === 'en'
    ? 'https://docs.openeos.de/en/integrationen/cloud-tse#mitteilung'
    : 'https://docs.openeos.de/integrationen/cloud-tse#mitteilung';
}
