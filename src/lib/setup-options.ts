/**
 * The first screen a new account sees: "What do you have at home?"
 *
 * It used to be three numbered cards, each carrying a title, a description, a
 * price line and a "Requires…" line — twelve lines of reading before the first
 * tap, with "I have a Mac at home" on top even on an Android phone. Measured on
 * 2026-12-01, 78 of 125 people who signed in never chose one of them.
 *
 * So the screen asks one thing, in terms of what is in the house rather than
 * what Homecast calls it, and each answer is a noun and a sentence. Prices and
 * requirements are on the step the answer leads to, where they belong to a
 * decision already made instead of standing in front of it.
 *
 * Every answer leads somewhere. "Skip for now and explore" used to put the same
 * question back on an empty dashboard, which left someone with no Mac, no hub
 * and no invitation (typically on Android) nowhere to go. It is a fourth answer
 * now, "None of these yet", and it opens a demo home (see `demo/entry.ts`).
 *
 * Pure, so the wording and the order of every variant can be tested without
 * rendering the dialog.
 */

import { PAID_PLAN_NAME, isPaidPlan } from './plan';

export type SetupOptionId = 'mac' | 'hub' | 'invitation' | 'demo';

export interface SetupOption {
  id: SetupOptionId;
  /** The answer: what you have. */
  title: string;
  /** One sentence on what choosing it does. */
  detail: string;
  /** This answer is covered by the plan the account already has; said in green. */
  planNote?: string;
  /** Shown, but not choosable — the cloud relay is at capacity. */
  disabled?: boolean;
  /**
   * Leaves the wizard for Settings → Homes, which owns adding a home to an
   * account that already has a plan or a home.
   */
  opensSettings?: boolean;
  /**
   * Drawn as the way in for someone with none of the others: accent border,
   * tint and icon. Only the demo home has it.
   */
  highlight?: boolean;
}

export interface SetupOptionFlags {
  /** This device is a Mac — the Mac app, or a browser on macOS. */
  onMac: boolean;
  /** Inside the Mac app, where "a Mac" is the one in front of you. */
  isInMacApp: boolean;
  accountType?: string;
  /** The account already has at least one home. */
  hasHomes?: boolean;
  /** The caller can hand over to Settings → Homes. */
  canAddInSettings?: boolean;
  cloudSignupsAvailable?: boolean;
  /**
   * Offer the demo home as a fourth answer. The caller decides where it can
   * open (`canOfferDemoHome`); the Mac app is itself the relay and never does.
   */
  offerDemo?: boolean;
}

/**
 * The answers, in the order to offer them.
 *
 * On a Mac the Mac comes first: it is in front of you and it is the free route.
 * Everywhere else the hub does — most people opening the app on a phone have no
 * Mac at all, and leading with one told them Homecast was not for them.
 */
export function setupOptions({
  onMac,
  isInMacApp,
  accountType,
  hasHomes = false,
  canAddInSettings = false,
  cloudSignupsAvailable = true,
  offerDemo = false,
}: SetupOptionFlags): SetupOption[] {
  // The paid plan covers a relay on your own Mac and the cloud relay alike, so a
  // paying account has nothing left to buy on either answer.
  const paid = isPaidPlan(accountType);
  const planNote = paid ? `Included in your ${PAID_PLAN_NAME} plan` : undefined;
  // A relay account is Homecast's own: no plan, and nothing to sell it.
  const covered = paid || accountType === 'managed';
  // Nothing left to sell and nothing to decide: adding a further home is a
  // Settings task, so the answer goes straight there.
  const hubOpensSettings = canAddInSettings && (covered || hasHomes);
  // Paused means "not selling it right now". An account that already has the
  // plan is past that: Settings → Homes queues its home for the next free relay.
  const hubPaused = !cloudSignupsAvailable && !covered;

  const mac: SetupOption = {
    id: 'mac',
    title: isInMacApp ? 'This Mac' : 'A Mac',
    // "Free" is the reason to pick it, so it is said; to an account with
    // nothing left to buy it is noise.
    detail: isInMacApp
      ? 'Leave it switched on and it keeps your home connected.'
      : covered
        ? 'Leave it switched on.'
        : 'Free. Leave it switched on.',
    planNote,
  };

  const hub: SetupOption = {
    id: 'hub',
    title: 'An Apple TV or HomePod',
    detail: hubPaused
      ? 'Signups are paused while we are at capacity.'
      : hubOpensSettings
        ? (covered
          ? 'Opens Settings to register the home on your cloud relay.'
          : 'Opens Settings, alongside the homes you already have.')
        : isInMacApp
          ? 'We connect your home for you, so this Mac can be switched off.'
          : 'We connect your home for you.',
    planNote,
    disabled: hubPaused,
    opensSettings: hubOpensSettings && !hubPaused,
  };

  const invitation: SetupOption = {
    id: 'invitation',
    title: 'An invitation',
    detail: "Join someone's home.",
  };

  const demo: SetupOption = {
    id: 'demo',
    title: 'None of these yet',
    detail: 'Look around a demo home first.',
    highlight: true,
  };

  const answers = onMac ? [mac, hub, invitation] : [hub, mac, invitation];
  // Last, whatever the device: it is the answer for when none of the others fit.
  return offerDemo ? [...answers, demo] : answers;
}
