import { AppShell } from '@/components/app-shell/app-shell';
import { AuthGuard } from '@/components/providers/auth-guard';
import { TourHost } from '@/components/onboarding/tour-host';
import { ChangelogDialog } from '@/components/onboarding/changelog-dialog';
import { LegalReacceptanceDialog } from '@/components/legal/legal-reacceptance-dialog';
import { CountryRequiredDialog } from '@/components/shared/country-required-dialog';
import { DemoEventCreatedHost } from '@/components/demo-event/demo-event-created-host';

import '@/styles/landing.css';

interface DashboardLayoutProps {
  children: React.ReactNode;
}

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  return (
    <AuthGuard>
      <AppShell>
        {/* Innerhalb von AppShell, nicht daneben: dort sitzt die Klasse
            .landing, an der saemtliche Regeln des Designsystems haengen.
            Ausserhalb blieb die Tour zwar im DOM, aber ungestylt —
            position:static statt fixed, Sprechblase ueber die volle
            Breite, kein Schleier. Wo im Baum sie steht, ist sonst egal:
            sie liegt fest ueber der Seite. */}
        <TourHost />
        <ChangelogDialog />
        {/* PINs der Demo nach dem Anlegen — überlebt das Umbauen der Liste. */}
        <DemoEventCreatedHost />
        {/* Liegt ueber allem anderen, auch ueber den Neuerungen. */}
        <LegalReacceptanceDialog />
        {/* Organisation ohne Land: Admins legen es einmal fest (nach den AGB). */}
        <CountryRequiredDialog />
        {children}
      </AppShell>
    </AuthGuard>
  );
}
