import { initials } from '@/lib/initials';

/**
 * Extracts the initials from a full name (letters and digits only, see
 * `@/lib/initials`).
 */
export const getInitials = (name: string) => initials(name);
