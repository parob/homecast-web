/**
 * Cloud-relay copy that renders from more than one screen.
 *
 * The "signups paused" sentence renders from three places in SetupState (the
 * GetStarted inset, the cloud option card, and RelayOfflineState) and once in
 * Settings → Homes. It has already drifted once: homecast-web#31 rewrote it in
 * OnboardingOverlay and the other four copies kept the old wording, so the same
 * state read two different ways depending on which screen you arrived from.
 *
 * Same rule as the RELAY_OFFLINE_* constants in SetupState.tsx — one copy only.
 */

/** Standalone, where the surrounding UI already says this is about the cloud relay. */
export const CLOUD_SIGNUPS_PAUSED = 'Signups paused while we are at capacity';

/** Prefixed, for the one-line summaries that have to name the relay themselves. */
export const CLOUD_RELAY_SIGNUPS_PAUSED = `Cloud relay · signups paused while we are at capacity`;

/**
 * The cloud relay's home allowance, as customers are told it. Deliberately says
 * neither the number (the server's CLOUD_MANAGED_MAX_HOMES_PER_USER, and an
 * admin can change it per customer) nor why relay space is scarce.
 */
export const CLOUD_PLAN_HOMES = 'The number of homes on our cloud relays is limited and subject to fair use.';

/** For one-line price summaries. */
export const CLOUD_PLAN_HOMES_SHORT = 'cloud relay homes subject to fair use';
