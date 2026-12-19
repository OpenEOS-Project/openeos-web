/** Spiegel der Typen aus der API — Quelle der Einträge ist dort. */
export type ChangelogArt = 'neu' | 'verbessert' | 'behoben';

export interface ChangelogEintrag {
  datum: string;
  art: ChangelogArt;
  titel: { de: string; en: string };
  text: { de: string; en: string };
  /** Eine Zeile für das Fenster beim Anmelden; sonst der volle Text. */
  kurz?: { de: string; en: string };
  /**
   * Veröffentlichung, in der dieser Eintrag erschienen ist: '2.0' bis zur
   * Umstellung, danach die Datumskennung '2026.12.19'. Ältere APIs liefern
   * nach 2.0 noch null — siehe releaseOf in @/lib/release.
   */
  version: string | null;
  /** 'legacy' (1.0 bis 2.0) oder 'date'; fehlt bei älteren APIs. */
  versionType?: ChangelogVersionsArt | null;
}

export type ChangelogVersionsArt = 'legacy' | 'date';

export interface ChangelogAntwort {
  entries: ChangelogEintrag[];
  /** Neuester Stand insgesamt — wird als „gesehen" gemerkt. */
  latest: string | null;
  /** Dieselbe Veröffentlichung als Kennung ('2.0' oder '2026.12.19'). */
  latestVersion: string | null;
  /** Fehlt bei älteren APIs. */
  latestVersionType?: ChangelogVersionsArt | null;
}
