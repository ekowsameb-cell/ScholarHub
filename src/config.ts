/**
 * Runtime mode.
 *
 * DEMO mode (VITE_DEMO_MODE=true): seeded sample school, pick-a-profile sign-in, data stays in this
 * browser. Use it for sales demos only.
 *
 * Production (default): Firebase email/password sign-in, role + school come from the account's
 * custom claims, and Firestore is the shared source of truth for every device in the school.
 */
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';
