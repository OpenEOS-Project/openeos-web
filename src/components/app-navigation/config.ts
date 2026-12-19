import type { FC, ReactNode } from "react";
import type { OrganizationPermissions, OrganizationRole } from "@/types/auth";

export type NavItemType = {
    /**
     * Übersetzungsschlüssel unter `navigation.*`. Feste Einträge nutzen
     * ihn, damit die Seitenleiste in jeder Sprache stimmt.
     */
    labelKey?: string;
    /**
     * Fester Text — nur für Einträge, die nicht übersetzt werden, etwa
     * Markennamen von Integrationen ("SumUp"). Wird ignoriert, wenn
     * `labelKey` gesetzt ist.
     */
    label?: string;
    /** URL to navigate to when the nav item is clicked. */
    href?: string;
    /** Icon component to display. */
    icon?: FC<{ className?: string }>;
    /** Badge to display. */
    badge?: ReactNode;
    /** List of sub-items to display. */
    items?: { label: string; href: string; icon?: FC<{ className?: string }>; badge?: ReactNode }[];
    /** Whether this nav item is a divider. */
    divider?: boolean;
    /** Roles that can see this nav item. If not specified, all roles can see it. */
    roles?: OrganizationRole[];
    /** Required permission to see this nav item. Admins always see it. */
    requiredPermission?: keyof OrganizationPermissions;
    /** If true, only admins can see this nav item. */
    adminOnly?: boolean;
    /**
     * Gehoert dieser Eintrag zum gehosteten Angebot?
     *
     * In einer eigenstaendigen Installation gibt es die zugehoerigen
     * Endpunkte nicht (sie antworten mit 404) — der Eintrag waere eine
     * Sackgasse und wird deshalb ausgeblendet.
     */
    saasOnly?: boolean;
    /** Untereintrag des vorherigen Eintrags (z. B. eine aktive Integration); leicht eingerückt. */
    nested?: boolean;
    /** Nur, wenn die Organisation Bargeld annehmen darf (z. B. Kassenbuch). */
    cashOnly?: boolean;
    /**
     * Nur, wo es die Cloud-TSE gibt oder gab (isTseMenuVisible in
     * lib/tse.ts): Deutschland in „Alle Funktionen“, gehostet bzw. mit
     * angebundener TSE — oder es gab schon eine TSE (Exporte).
     */
    tseOnly?: boolean;
    /**
     * Weitere Pfade, unter denen der Eintrag als aktiv gilt — etwa
     * /categories, das als Reiter unter "Produkte" liegt.
     */
    activePaths?: string[];
    /** Suchteil für den Link (ohne "?"), z. B. `tab=org-general`. Zählt nicht für die Hervorhebung. */
    search?: string;
    /** Externer Link (öffnet in neuem Tab); `href` bleibt dann leer. */
    externalHref?: (locale: string) => string;
    /** Eigener Anker für die Tour (`data-tour="nav-<tourId>"`), sonst aus `href` abgeleitet. */
    tourId?: string;
};

/** Was eine Gruppe braucht, um über ihre Sichtbarkeit zu entscheiden. */
export type NavSectionContext = {
    /** Betriebsart „Nur Bons“: keine Zahlungen in OpenEOS. */
    ordersOnly: boolean;
};

/**
 * Gruppe in der Seitenleiste: Überschrift plus Einträge.
 *
 * Ersetzt die früheren Trennlinien. Ohne Überschrift (`labelKey` und
 * `dynamicLabel` leer) stehen die Einträge einfach untereinander — so oben
 * Dashboard und Veranstaltungen.
 */
export type NavSectionType = {
    /** Stabiler Schlüssel (React-Key, gemerkter Auf-/Zuklapp-Zustand). */
    id: string;
    /** Übersetzungsschlüssel unter `navigation.groups.*`. */
    labelKey?: string;
    /**
     * Überschrift zur Laufzeit statt fester Übersetzung: `eventName` = Name
     * der gewählten Veranstaltung (Rückfall auf `labelKey`).
     */
    dynamicLabel?: "eventName";
    /** Ganze Gruppe nur, wenn das hier `true` liefert (z. B. nicht in „Nur Bons“). */
    isVisible?: (context: NavSectionContext) => boolean;
    items: NavItemType[];
};

export type NavItemDividerType = Omit<NavItemType, "icon" | "label" | "divider"> & {
    /** Label text for the divider. */
    label?: string;
    /** Whether this nav item is a divider. */
    divider: true;
};
