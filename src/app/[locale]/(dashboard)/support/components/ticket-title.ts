/**
 * Ticket titles carry the organization for the support team
 * ("Musikverein: Drucker …"); inside the organization that prefix is noise.
 */
export function displayTicketTitle(title: string, organizationName: string | undefined): string {
  if (!organizationName) return title;
  const prefix = `${organizationName}: `;
  return title.startsWith(prefix) && title.length > prefix.length
    ? title.slice(prefix.length)
    : title;
}

/** Joins class names (template strings lose their spaces to the Prettier class sorter). */
export function classes(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}
