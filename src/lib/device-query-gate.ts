/**
 * Geraeteabfragen laufen nur fuer ein hydriertes, verifiziertes Geraet: ohne
 * Token (oder bei wartender/gesperrter Kopplung) antwortet die API mit 401, und
 * der API-Client wirft dann Token und Kopplung weg.
 */
export function deviceQueryEnabled(hasHydrated: boolean, status: string | null | undefined): boolean {
  return hasHydrated && status === 'verified';
}
