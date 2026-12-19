import { toLocalDate } from '@/utils/calendar-date';
import { toIntlLocale } from '@/utils/format';
import type { ChangelogEintrag } from '@/types/changelog';

/**
 * Versionen von OpenEOS, wie die Oberfläche sie zeigt.
 *
 * Bis 2.0 (18.12.2026) gab es nummerierte Releases. Seitdem wird
 * fortlaufend veröffentlicht, und jede Veröffentlichung heißt nach ihrem
 * Tag: Git-Tag v2026.12.21, Image-Tag :2026.12.21, Build-Version
 * 2026.12.21 (am selben Tag ein zweites Mal: 2026.12.21.2).
 *
 * Alles hier ist tolerant gegenüber der API vor dieser Umstellung: die
 * kannte kein `versionType` und lieferte für Einträge nach 2.0 `null` als
 * Version. Dann zählt das Datum des Eintrags.
 */

export type ReleaseArt = 'legacy' | 'date';

/** '2.0' (legacy) oder '2026.12.19' mit dem Tag als JJJJ-MM-TT (date). */
export type Release =
  | { version: string; art: 'legacy' }
  | { version: string; art: 'date'; datum: string };

const DATUMS_KENNUNG = /^(\d{4})\.(\d{2})\.(\d{2})(?:\.\d+)?$/;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;

/** '2026.12.21' oder '2026.12.21.2' — eine Datumskennung? */
export function isDateVersion(version: string | null | undefined): boolean {
  return !!version && DATUMS_KENNUNG.test(version);
}

/** '2026.12.21(.2)' -> '2026-12-21', sonst null. */
export function dateOfVersion(version: string | null | undefined): string | null {
  const m = version ? DATUMS_KENNUNG.exec(version) : null;
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * Die Veröffentlichung eines Changelog-Eintrags (oder des neuesten Stands).
 *
 * Neue API: `version` + `versionType`. Alte API: nur `version`, nach 2.0
 * `null` — dann wird die Kennung aus dem Datum gebildet. Ohne beides: null.
 */
export function releaseOf(entry: {
  datum?: string | null;
  version?: string | null;
  versionType?: ReleaseArt | null;
}): Release | null {
  const { version, versionType, datum } = entry;
  if (version) {
    const art: ReleaseArt = versionType ?? (isDateVersion(version) ? 'date' : 'legacy');
    if (art === 'legacy') return { version, art };
    const tag = dateOfVersion(version) ?? (datum && DATUM.test(datum) ? datum : null);
    if (tag) return { version, art, datum: tag };
  }
  if (datum && DATUM.test(datum)) {
    return { version: datum.replaceAll('-', '.'), art: 'date', datum };
  }
  return null;
}

/** '2026-12-19' -> '19. Dezember 2026' / '19 December 2026'. */
export function formatReleaseDate(datum: string, locale: string): string {
  const d = toLocalDate(datum);
  if (Number.isNaN(d.getTime())) return datum;
  return new Intl.DateTimeFormat(toIntlLocale(locale), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

/**
 * Welche Version Seitenleiste, Kassenfuß und „Über“ nennen.
 *
 * Ein Produktions-Build trägt seine Datumskennung selbst (2026.12.21) —
 * die stimmt genau und kommt zuerst. Entwicklungs-Builds zählen nur Läufe
 * hoch (1.0.<Lauf>) oder heißen 'dev'; dort nennt die Oberfläche den
 * neuesten Stand aus dem Changelog und lässt die Build-Nummer im Tooltip.
 */
export function shownVersion(appVersion: string, latestRelease: string | null): string {
  if (isDateVersion(appVersion)) return appVersion;
  return latestRelease ?? appVersion;
}

/** Mit „v“ davor, wenn es mit einer Ziffer beginnt ('v2026.12.21', 'v2.0', 'dev'). */
export function versionTag(version: string): string {
  return /^\d/.test(version) ? `v${version}` : version;
}

/**
 * Aufeinanderfolgende Einträge derselben Veröffentlichung, neueste zuerst.
 * Einträge ohne erkennbare Veröffentlichung hängen an der vorigen Gruppe
 * (oder bilden eine ohne Überschrift).
 */
export function groupByRelease(
  eintraege: ChangelogEintrag[],
): Array<{ release: Release | null; eintraege: ChangelogEintrag[] }> {
  const gruppen: Array<{ release: Release | null; eintraege: ChangelogEintrag[] }> = [];
  for (const eintrag of eintraege) {
    const release = releaseOf(eintrag);
    const letzte = gruppen.at(-1);
    if (letzte && (!release || letzte.release?.version === release.version)) {
      letzte.eintraege.push(eintrag);
    } else {
      gruppen.push({ release, eintraege: [eintrag] });
    }
  }
  return gruppen;
}
