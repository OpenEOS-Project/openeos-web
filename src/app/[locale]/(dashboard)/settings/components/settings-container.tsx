'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { ProfileSection } from './profile-section';
import { AccountSection } from './account-section';
import { SecuritySection } from './security-section';
import { PreferencesSection } from './preferences-section';
import { NotificationsSection } from './notifications-section';
import { OrganizationGeneralSection } from './organization-general-section';
import { OrganizationContactSection } from './organization-contact-section';
import { OrganizationTaxSection } from './organization-tax-section';
import { OrganizationLegalSection } from './organization-legal-section';
import { OperatingModeSection } from './operating-mode-section';
import { OrganizationAssistantSection } from './organization-assistant-section';
import { OrganizationAccessSection } from './organization-access-section';
import { OrganizationWebhooksSection } from './organization-webhooks-section';
import { PlatformNotificationsSection } from './platform-notifications-section';
import { AboutSection } from './about-section';
import { OrganizationDeleteCard } from '@/components/privacy/organization-delete-card';
import { useAuthStore } from '@/stores/auth-store';

/** Frühere Reiter-IDs und wo ihr Inhalt heute steht. */
const LEGACY_TABS: Record<string, string> = {
  'org-payments': 'org-mode',
  'org-notifications': 'notifications',
};

interface SettingsTab {
  id: string;
  label: string;
  children: React.ReactNode;
}

function TabBar({
  tabs,
  activeId,
  onSelect,
}: {
  tabs: { id: string; label: string }[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="tab-bar" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          aria-selected={activeId === tab.id}
          className={`tab-bar__tab${activeId === tab.id ? ' tab-bar__tab--active' : ''}`}
          onClick={() => onSelect(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function SettingsContainer() {
  const t = useTranslations('settings');
  const { currentOrganization, user } = useAuthStore();
  const isSuperAdmin = user?.isSuperAdmin ?? false;
  /* ?tab=org-legal (und die anderen Reiter-IDs) oeffnet direkt den Reiter —
     die Warnungen an Shop und Schichtplan verlinken so auf die rechtlichen
     Angaben. */
  // Alte Reiter: „Zahlungen“ (org-payments) steckt jetzt in „Betriebsart“,
  // „Organisation → Benachrichtigungen“ (org-notifications) in den
  // persönlichen Benachrichtigungen — ältere Mails verlinken noch dorthin.
  const rawTab = useSearchParams().get('tab');
  const requestedTab = rawTab ? (LEGACY_TABS[rawTab] ?? rawTab) : rawTab;
  const orgTabIds = ['org-general', 'org-contact', 'org-tax', 'org-mode', 'org-assistant', 'org-access', 'org-webhooks', 'org-legal'];
  const [activeMain, setActiveMain] = useState<'personal' | 'organization' | 'platform'>(
    requestedTab && orgTabIds.includes(requestedTab) ? 'organization' : 'personal',
  );
  // ?tab=notifications öffnet Benachrichtigungen (Erinnerungen, Newsletter) direkt.
  const personalTabIds = ['profile', 'account', 'security', 'notifications', 'preferences', 'about'];
  const [activePersonal, setActivePersonal] = useState(
    requestedTab && personalTabIds.includes(requestedTab) ? requestedTab : 'profile',
  );
  const [activeOrg, setActiveOrg] = useState(
    requestedTab && orgTabIds.includes(requestedTab) ? requestedTab : 'org-general',
  );
  /* Die Seitenleiste verlinkt /settings (persönlich, im Menü am Benutzer)
     und /settings?tab=org-general (Gruppe Organisation). Wechselt nur der
     Suchteil, bleibt die Seite eingehängt — die Reiter folgen dann hier. */
  const skipSync = useRef(false);
  useEffect(() => {
    if (skipSync.current) {
      skipSync.current = false;
      return;
    }
    if (requestedTab && orgTabIds.includes(requestedTab)) {
      setActiveMain('organization');
      setActiveOrg(requestedTab);
    } else if (!requestedTab || personalTabIds.includes(requestedTab)) {
      setActiveMain('personal');
      setActivePersonal(requestedTab ?? 'profile');
    }
    // orgTabIds/personalTabIds sind feste Listen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedTab]);

  /* Von Hand gewählter Reiter: ?tab= passt nicht mehr und entfällt, damit
     derselbe Link in der Seitenleiste danach wieder greift. */
  const dropTabParam = () => {
    if (!rawTab) return;
    skipSync.current = true;
    window.history.replaceState(null, '', window.location.pathname);
  };

  const personalTabs: SettingsTab[] = [
    { id: 'profile', label: t('profile.title'), children: <ProfileSection /> },
    { id: 'account', label: t('account.title'), children: <AccountSection /> },
    { id: 'security', label: t('security.title'), children: <SecuritySection /> },
    { id: 'notifications', label: t('notifications.tab'), children: <NotificationsSection /> },
    { id: 'preferences', label: t('preferences.title'), children: <PreferencesSection /> },
    { id: 'about', label: t('about.title'), children: <AboutSection /> },
  ];

  const organizationTabs: SettingsTab[] = [
    {
      id: 'org-general',
      label: t('organizationGeneral.title'),
      children: (
        <>
          <OrganizationGeneralSection />
          <OrganizationDeleteCard />
        </>
      ),
    },
    { id: 'org-contact', label: t('organizationContact.title'), children: <OrganizationContactSection /> },
    { id: 'org-tax', label: t('organizationTax.tab'), children: <OrganizationTaxSection /> },
    { id: 'org-mode', label: t('organizationMode.tab'), children: <OperatingModeSection /> },
    { id: 'org-assistant', label: t('organizationAssistant.tab'), children: <OrganizationAssistantSection /> },
    {
      id: 'org-access',
      label: t('organizationAccess.tab'),
      children: <OrganizationAccessSection onShowWebhooks={() => setActiveOrg('org-webhooks')} />,
    },
    { id: 'org-webhooks', label: t('organizationWebhooks.tab'), children: <OrganizationWebhooksSection /> },
    { id: 'org-legal', label: t('organizationLegal.tab'), children: <OrganizationLegalSection /> },
  ];

  /* Super-Admins bekamen frueher statt "Organisation" nur "Plattform". Auf
     einer eigenstaendigen Installation ist der Super-Admin aus der
     Ersteinrichtung aber zugleich der einzige Admin des Vereins — Name,
     Logo und Kontakt liessen sich dort von niemandem mehr aendern. Gehoert
     er einer Organisation an, sieht er deshalb beide Reiter. */
  const showOrganizationTab = !isSuperAdmin || !!currentOrganization;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      {/* Main tabs: Personal / Organization / Platform (super-admins only) */}
      <TabBar
        tabs={[
          { id: 'personal', label: t('tabs.personal') },
          ...(showOrganizationTab ? [{ id: 'organization', label: t('tabs.organization') }] : []),
          ...(isSuperAdmin ? [{ id: 'platform', label: t('tabs.platform') }] : []),
        ]}
        activeId={activeMain}
        onSelect={(id) => {
          dropTabParam();
          setActiveMain(id as 'personal' | 'organization' | 'platform');
        }}
      />

      {/* Personal settings */}
      {activeMain === 'personal' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
          {/* Personal sub-tabs */}
          <TabBar tabs={personalTabs} activeId={activePersonal} onSelect={(id) => { dropTabParam(); setActivePersonal(id); }} />
          {personalTabs.find((tab) => tab.id === activePersonal)?.children}
        </div>
      )}

      {/* Organization settings */}
      {activeMain === 'organization' && showOrganizationTab && (
        <>
          {currentOrganization ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
              <TabBar tabs={organizationTabs} activeId={activeOrg} onSelect={(id) => { dropTabParam(); setActiveOrg(id); }} />
              {organizationTabs.find((tab) => tab.id === activeOrg)?.children}
            </div>
          ) : (
            <div className="app-card" style={{ textAlign: 'center', padding: 24 }}>
              <p style={{ color: 'color-mix(in oklab, var(--ink) 55%, transparent)', fontSize: 14 }}>
                {t('noOrganization')}
              </p>
            </div>
          )}
        </>
      )}

      {/* Platform settings (super-admin only) */}
      {activeMain === 'platform' && isSuperAdmin && <PlatformNotificationsSection />}
    </div>
  );
}
