// Build version injected by the GitHub Action (NEXT_PUBLIC_APP_VERSION):
// on main the release date label ("2026.12.21", same day again
// "2026.12.21.2"), on dev the run number ("1.0.123"); 'dev' locally.
// See @/lib/release for how it is displayed.
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || 'dev';
