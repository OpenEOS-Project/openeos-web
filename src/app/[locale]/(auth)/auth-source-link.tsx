'use client';

import { SourceCodeLink } from '@/components/shared/source-code-link';
import { usePathname } from '@/i18n/routing';
import { hasCustomSource } from '@/lib/runtime-config';

/** Quellcode-Link im Fuß; auf der öffentlichen Aktionsseite nur bei eigener SOURCE_URL. */
export function AuthSourceLink() {
  const pathname = usePathname();
  if (pathname.startsWith('/aktion/') && !hasCustomSource()) return null;
  return (
    <p className="auth-classic__foot mt-2 text-center">
      <SourceCodeLink className="inline-flex items-center gap-1.5 hover:underline" iconSize={12} />
    </p>
  );
}
