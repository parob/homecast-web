/**
 * The Actions catalog — preprogrammed, zero-configuration shortcuts derived
 * from what a home actually contains.
 *
 * Pure: no React, no Apollo, no network. Everything here is a function of the
 * accessory list, which is what makes the pill instant (it never fetches) and
 * the whole thing unit-testable.
 */

import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { getCharacteristic, getPrimaryServiceType, hasServiceType, getAccessoryDisplayName } from '@/components/widgets/types';
import { coveringStateOf, fromOpenness, standardLogicOf, type CoveringState } from '@/components/widgets/shared/coveringStatus';
import { lockStateOf, lockText, type LockState } from '@/components/widgets/shared/lockState';
import { SECURITY_STATE, securityStateOf, securityText, type SecurityReading } from '@/components/widgets/shared/securityState';
import { canonicalCharacteristic } from '@/lib/characteristic-aliases';
import { isOn, triState, type TriState } from '@/components/widgets/shared/powerState';
import { isAccessoryExcluded, type HomeActionId, type HomeActionExclusions } from '@/lib/summary-sections';

export type { HomeActionId, HomeActionExclusions };
export { isOn };

/** Key into the icon map in ActionCard — keeps this module free of lucide imports. */
export type HomeActionIcon =
  | 'lightbulb' | 'blinds' | 'lock' | 'fan' | 'outlet' | 'thermostat' | 'shield' | 'power';

export interface HomeActionWrite {
  accessoryId: string;
  /** Canonical name — what goes on the wire. */
  characteristicType: string;
  /** The name this accessory actually reports ('on' | 'active' | …), when it differs. */
  reportedCharacteristicType: string;
  value: boolean | number;
  /** Current value, so a failed write can be reverted in the cache. */
  previousValue: unknown;
  /**
   * Whether the accessory could answer at all, and what to call it.
   *
   * Carried on the write so the executor can tell a bulb that is off at the
   * wall from one that genuinely refused, without going back to the accessory
   * list it no longer has. Optional because only the power actions populate
   * it; absent reads as reachable, which reports a failure rather than
   * excusing one.
   */
  reachable?: boolean;
  name?: string;
}

/**
 * An ordered stage of an action. Every action in this catalog has exactly one.
 *
 * The shape exists so composite shortcuts ("Good night" = lights off, pause,
 * lock up, close blinds) become a data-only addition later without touching
 * the executor.
 */
export interface HomeActionStep {
  writes: HomeActionWrite[];
  delayAfterMs?: number;
}

/**
 * What a two-way action needs to be driven by a switch rather than a button.
 *
 * `steps` alone cannot do it: it holds the writes for the *next press*, one
 * direction, chosen by the catalog. A toggle hands that choice to the user, so
 * both directions have to exist before either is asked for. Each list is
 * pre-filtered to the members that actually need changing, so "turn them all
 * on" when seven of eight already are writes to one accessory.
 *
 * Present only on the pure power actions — lights, fans, switches. Lock up,
 * heating & cooling off and everything off are one-way by decision, not by
 * omission; see the comments on each.
 */
export interface HomeActionToggle {
  state: TriState;
  onCount: number;
  total: number;
  onSteps: HomeActionStep[];
  offSteps: HomeActionStep[];
  /**
   * The same, over every member rather than only the ones that look wrong.
   *
   * For taking over a run that is still going. The minimal sets are filtered on
   * the cached reading, and mid-run that reading is stale in the worst possible
   * way: an interruptible run moves an accessory only once its write lands, so
   * a light with "on" in flight still reads as off — and a reversal to off
   * filters out exactly the lights that are about to come on, writes to none of
   * them, and then watches them turn on. Asserting the wanted value on every
   * member is the only set that cannot have that hole in it. A write to a
   * device already in the wanted state is a no-op; missing one is not.
   */
  onStepsEvery: HomeActionStep[];
  offStepsEvery: HomeActionStep[];
  /**
   * In progress, per direction. `runningLabel` cannot serve here: it follows
   * the catalog's chosen direction, so dragging a mixed group *on* would have
   * announced "Turning off" — the one thing the user had just said they did
   * not want.
   */
  onRunning: string;
  offRunning: string;
}

export interface HomeAction {
  id: HomeActionId;
  /**
   * What the card is called. A one-way action names the direction its press
   * goes — "Lock up", "Turn everything off". A two-way one names only the set,
   * "All lights", because the direction is now the user's to pick and a label
   * that flipped under a toggle would be describing the wrong half of it.
   */
  label: string;
  /**
   * What is being done, and only that: "Turning off", not "Turning the lights
   * off". The title stays put while a card runs and already names the thing, so
   * a subject here would appear twice in two stacked lines.
   */
  runningLabel: string;
  /** What the label elides: "8 of 12 on", "All locked". */
  subtitle: string;
  /**
   * The same reading, spelled out, for a hover.
   *
   * The subtitle is one short line on a small card, so it says the conclusion —
   * "All on". The arithmetic behind it belongs where someone has gone looking
   * for it, not in the space reserved for the answer.
   */
  detail?: string;
  icon: HomeActionIcon;
  /** Feeds getIconColor() so the chip matches the matching accessory widget. */
  serviceType: string;
  /** How many accessories this press would write to. */
  targetCount: number;
  /**
   * Every accessory this action covers, whatever state it is in.
   *
   * Not derivable from `steps`: those hold only the accessories the *next
   * press* would write to, which is a filtered subset and empty at either end
   * of a toggle. The expanded panel needs the whole membership — it shows the
   * set, not a press — so it is carried separately.
   *
   * Present only on the power actions, which are the ones whose members form a
   * coherent set to expand. See `expandableAction`.
   */
  memberIds?: string[];
  /** True when the next press turns things on / opens / arms. */
  turningOn: boolean;
  /** Nothing left to do — render dimmed; the subtitle says why. */
  disabled: boolean;
  /** Present ⇒ confirm before running, using this as the dialog question. */
  confirm?: string;
  steps: HomeActionStep[];
  /** Present ⇒ render a tri-state toggle instead of a play button. */
  toggle?: HomeActionToggle;
}

/** Fixed display order, and the order the settings checklist uses. */
export const HOME_ACTION_ORDER: HomeActionId[] = [
  'lights', 'blinds', 'locks', 'fans', 'switches', 'climate-off', 'security', 'everything-off',
];

/**
 * Stable names, for anywhere the action is being talked *about* rather than
 * pressed. A one-way action's `label` names the direction its press would go
 * and so flips with live device state — which is right on a card and wrong in a
 * settings list, where a row that renames itself when someone turns a lamp on
 * is just confusing. (A two-way action's label no longer flips, but it still
 * differs: "All lights" on the card, "Lights" in a list of settings.)
 */
export const HOME_ACTION_NAMES: Record<HomeActionId, string> = {
  lights: 'Lights',
  blinds: 'Blinds & shades',
  locks: 'Lock up',
  fans: 'Fans',
  switches: 'Switches & outlets',
  'climate-off': 'Heating & cooling off',
  security: 'Security',
  'everything-off': 'Everything off',
};

/** The power characteristic an accessory actually reports, or null. */
export function powerChar(accessory: HomeKitAccessory) {
  return getCharacteristic(accessory, 'on')
    ?? getCharacteristic(accessory, 'power_state')
    ?? getCharacteristic(accessory, 'active');
}

export function isWritable(char: { isWritable?: boolean } | null): boolean {
  return !!char && char.isWritable !== false;
}

/**
 * Both ends get a word rather than a sum. "All off" was already here; "4 of 4
 * on" was the same statement done as arithmetic, next to a control that had
 * already made it plain. A count is worth printing only when it is telling you
 * something the control cannot — which is exactly when it is neither.
 */
function countLabel(active: number, total: number, word: 'on' | 'open'): string {
  if (active === 0) return word === 'on' ? 'All off' : 'All closed';
  if (active >= total) return word === 'on' ? 'All on' : 'All open';
  return `${active} of ${total} ${word}`;
}

/**
 * Power-bearing accessories of the given primary types, paired with their
 * current on/off reading. Used by lights, fans, switches and everything-off.
 */
function powerTargets(accessories: HomeKitAccessory[], types: string[]) {
  const out: Array<{ accessory: HomeKitAccessory; reported: string; value: unknown; on: boolean; reachable: boolean; known: boolean }> = [];
  for (const accessory of accessories) {
    const primary = getPrimaryServiceType(accessory);
    if (!primary || !types.includes(primary)) continue;
    const char = powerChar(accessory);
    if (!isWritable(char)) continue;
    out.push({
      accessory, reported: char!.type, value: char!.value, on: isOn(char!.value),
      // Absent reads as reachable: an accessory that has not said otherwise is
      // not evidence of a problem, and treating unknown as unreachable would
      // let a missing field quietly excuse a light that really did fail.
      reachable: accessory.isReachable !== false,
      // Whether it said ANYTHING about its power. HomeKit strips `value` from a
      // characteristic it cannot currently read, and `isOn` collapses that to
      // false — so without this an unreadable light is indistinguishable from
      // one that is genuinely off.
      known: char!.value !== undefined && char!.value !== null,
    });
  }
  return out;
}

/**
 * How many lights are on, counted as the Lights scene counts them. A camera
 * with a light of its own is one of them, though its tile is a camera's.
 */
export function lightsOnCount(accessories: HomeKitAccessory[]): number {
  return accessories.filter(a => {
    const primary = getPrimaryServiceType(a);
    return !!primary && POWER_ACTION_TYPES.lights!.includes(primary) && isOn(powerChar(a)?.value);
  }).length;
}

/**
 * The share of a set that must be on before the ones that cannot answer are
 * allowed to stop counting.
 *
 * Without a floor, twenty lights on and two hundred unreachable would read as
 * "All on", which is a lie with a straight face. With it, the rule only fires
 * when the home has plainly done what was asked and a handful of bulbs simply
 * are not there to confirm it.
 */
const SETTLED_ON_SHARE = 0.75;

/**
 * Is this set effectively all on?
 *
 * A Hue bulb switched off at the wall is unreachable, not disobedient — it can
 * never report on, so a strict count leaves the toggle stuck at "mixed" for
 * ever. Worse, the next press writes only what "needs changing", which is
 * exactly the bulbs that cannot answer: the action nags, fails, and nags again.
 *
 * So once the reachable set is fully on and enough of the whole set is on to
 * mean it, the unreachable remainder stops holding the toggle open. Same shape
 * as the automation engine's group aggregate, which has always left unreachable
 * members out.
 */
function settledOn(targets: ReturnType<typeof powerTargets>): boolean {
  if (targets.length === 0) return false;
  const onCount = targets.filter(t => t.on).length;
  if (onCount === 0 || onCount >= targets.length) return false;
  // Every one that is not on must be one that could not have said so — either
  // HomeKit calls it unreachable, or it has no readable power value at all.
  //
  // The second test is the load-bearing one, and the first alone was not
  // enough: a Hue lamp switched off at the wall sits behind a bridge that
  // still answers for it, so `isReachable` derives TRUE from some other
  // characteristic still holding a value, while the power value itself is
  // stripped. That lamp then reads as "reachable and off" — a light that
  // deliberately refused — and held the toggle at mixed for ever.
  if (targets.some(t => !t.on && t.reachable && t.known)) return false;
  return onCount / targets.length >= SETTLED_ON_SHARE;
}

function powerWrites(
  targets: ReturnType<typeof powerTargets>,
  turnOn: boolean,
  every = false,
): HomeActionWrite[] {
  // Only touch what needs to change: keeps targetCount honest, and keeps the
  // fan-out (and the partial-failure toast) proportional to the real work.
  //
  // `every` drops that filter, for the one case where the current reading
  // cannot be trusted — see `onStepsEvery` on HomeActionToggle.
  return targets
    .filter(t => every || t.on !== turnOn)
    .map(t => ({
      accessoryId: t.accessory.id,
      characteristicType: canonicalCharacteristic(t.reported),
      reportedCharacteristicType: t.reported,
      // Every widget that writes a power characteristic — including the
      // `active`-reporting ones (air purifier, camera, irrigation) — sends a
      // boolean, so the bridge coerces. Match that rather than inventing 1/0.
      value: turnOn,
      previousValue: t.value,
      // Same test the settled rule uses: a light that cannot say what it is
      // doing cannot be blamed for not doing it, whichever way the reachability
      // flag happens to have derived.
      reachable: t.reachable && t.known,
      name: getAccessoryDisplayName(t.accessory),
    }));
}

function oneStep(writes: HomeActionWrite[]): HomeActionStep[] {
  return [{ writes }];
}

function buildPowerAction(
  id: HomeActionId,
  accessories: HomeKitAccessory[],
  types: string[],
  opts: {
    icon: HomeActionIcon; serviceType: string;
    /** Names the set, not a direction — the toggle owns the direction. */
    label: string;
    onRunning: string; offRunning: string;
  },
): HomeAction | null {
  const targets = powerTargets(accessories, types);
  if (targets.length === 0) return null;

  const onCount = targets.filter(t => t.on).length;
  // Settled counts as on: the next press should turn the house OFF, not try
  // the unreachable few again.
  const settled = settledOn(targets);
  const turningOn = onCount === 0;
  const writes = powerWrites(targets, turningOn);
  const unreachableCount = targets.filter(t => !t.reachable || !t.known).length;

  return {
    id,
    label: opts.label,
    runningLabel: turningOn ? opts.onRunning : opts.offRunning,
    // The card says the conclusion; the hover says how it got there. A settled
    // set is "All on", because that is what the house is doing — the five that
    // cannot answer are a footnote, not a qualifier, and putting them on the
    // card made a house that had done exactly what was asked look half broken.
    subtitle: settled ? 'All on' : countLabel(onCount, targets.length, 'on'),
    detail: unreachableCount > 0
      ? `${onCount} of ${targets.length} on · ${unreachableCount} not responding`
      : `${onCount} of ${targets.length} on`,
    icon: opts.icon,
    serviceType: opts.serviceType,
    targetCount: writes.length,
    // Every member, not `writes`: see the note on the field. Order follows the
    // accessory list, so the panel's member grid reads the same way twice.
    memberIds: targets.map(t => t.accessory.id),
    turningOn,
    // Always false, and now says so. A power action is never spent — one
    // direction or the other always has work — and a toggle must not dim at the
    // "all on" end, which is precisely the end the user may want to leave.
    disabled: false,
    // `steps` stays the single next-press direction: the tab-bar pin runs an
    // action by id and has no switch to read a direction from.
    steps: oneStep(writes),
    toggle: {
      state: settled ? 'on' : triState(onCount, targets.length),
      onCount,
      total: targets.length,
      onSteps: oneStep(powerWrites(targets, true)),
      offSteps: oneStep(powerWrites(targets, false)),
      onStepsEvery: oneStep(powerWrites(targets, true, true)),
      offStepsEvery: oneStep(powerWrites(targets, false, true)),
      onRunning: opts.onRunning,
      offRunning: opts.offRunning,
    },
  };
}

/** A blind that reports no position at all: taken as closed and still, as it always was. */
const UNREAD_BLIND: CoveringState = { openness: 0, target: 0, moving: false, opening: false, started: true, headingKnown: false };

/**
 * Where a blind will be once it has finished what it is doing: its target while
 * it is on its way, where it stands otherwise.
 *
 * A scene decides its next press from this rather than from where the blind
 * is. Reading the position meant that half a minute after "Close all blinds"
 * the card still counted every blind as open and offered to close them again —
 * a press that re-sent the order they were already obeying.
 */
function restingOpenness(state: CoveringState): number {
  if (!state.moving) return state.openness;
  // Moving the other way from the target we hold: only the direction is known.
  return state.headingKnown ? state.target : (state.opening ? 100 : 0);
}

function blindTargets(accessories: HomeKitAccessory[]) {
  const targets: Array<{ accessory: HomeKitAccessory; state: CoveringState; raw: unknown; standard: boolean }> = [];
  for (const accessory of accessories) {
    if (getPrimaryServiceType(accessory) !== 'window_covering') continue;
    const target = getCharacteristic(accessory, 'target_position');
    if (!isWritable(target)) continue;
    const current = getCharacteristic(accessory, 'current_position');
    targets.push({
      accessory,
      // The same reading its tile shows — see coveringStateOf.
      state: coveringStateOf(accessory) ?? UNREAD_BLIND,
      raw: current?.value ?? target!.value,
      standard: standardLogicOf(accessory),
    });
  }
  return targets;
}

function buildBlindsAction(accessories: HomeKitAccessory[]): HomeAction | null {
  const targets = blindTargets(accessories);
  if (targets.length === 0) return null;

  // Anything off the stop counts as open — a blind at 3% is not "closed".
  const openCount = targets.filter(t => t.state.openness > 1).length;
  // The press is decided by where they are heading, not where they are.
  const turningOn = targets.every(t => restingOpenness(t.state) <= 1);
  const wantedOpenness = turningOn ? 100 : 0;

  const writes: HomeActionWrite[] = targets
    .filter(t => restingOpenness(t.state) !== wantedOpenness)
    .map(t => ({
      accessoryId: t.accessory.id,
      characteristicType: 'target_position',
      reportedCharacteristicType: 'target_position',
      // Per accessory, never once for the set: most hardware counts 0 as open,
      // so a mixed-vendor home driven off a single shared value goes half
      // backwards. ServiceGroupWidget guards the same thing.
      value: fromOpenness(wantedOpenness, t.standard),
      previousValue: t.raw,
    }));

  const moving = targets.filter(t => t.state.moving);
  const opening = moving.filter(t => t.state.opening).length;

  return {
    id: 'blinds',
    label: turningOn ? 'Open all blinds' : 'Close all blinds',
    runningLabel: turningOn ? 'Opening' : 'Closing',
    // On their way is the news while any are: the count of open ones does not
    // change until each blind lands, so for the length of the journey it read
    // as though nothing had been asked.
    subtitle: moving.length === 0 ? countLabel(openCount, targets.length, 'open')
      : opening === moving.length ? `${moving.length} opening`
      : opening === 0 ? `${moving.length} closing`
      : `${moving.length} moving`,
    icon: 'blinds',
    serviceType: 'window_covering',
    targetCount: writes.length,
    turningOn,
    disabled: writes.length === 0,
    steps: oneStep(writes),
  };
}

function lockTargets(accessories: HomeKitAccessory[]) {
  const targets: Array<{ accessory: HomeKitAccessory; locked: boolean; state: LockState; raw: unknown }> = [];
  for (const accessory of accessories) {
    if (getPrimaryServiceType(accessory) !== 'lock') continue;
    const target = getCharacteristic(accessory, 'lock_target_state');
    if (!isWritable(target)) continue;
    // The same reading its tile shows — see lockStateOf.
    const state = lockStateOf(accessory);
    targets.push({ accessory, locked: state.locked, state, raw: target!.value });
  }
  return targets;
}

function buildLocksAction(accessories: HomeKitAccessory[]): HomeAction | null {
  const targets = lockTargets(accessories);
  if (targets.length === 0) return null;

  const unlocked = targets.filter(t => !t.locked);
  // Already told to lock and getting there: not told again.
  const locking = unlocked.filter(t => t.state.changing === 'locking');
  const writes: HomeActionWrite[] = unlocked.filter(t => t.state.changing !== 'locking').map(t => ({
    accessoryId: t.accessory.id,
    characteristicType: 'lock_target_state',
    reportedCharacteristicType: 'lock_target_state',
    value: true,
    previousValue: t.raw,
  }));

  return {
    id: 'locks',
    // Deliberately one-way. A home-screen chip that unlocks every door on a
    // mis-tap is not something a confirmation dialog makes acceptable; the
    // per-accessory LockWidget already covers unlocking.
    label: 'Lock up',
    runningLabel: 'Locking',
    subtitle: unlocked.length === 0 ? 'All locked'
      : locking.length === unlocked.length ? `${locking.length} locking`
      : `${unlocked.length} of ${targets.length} unlocked`,
    icon: 'lock',
    serviceType: 'lock',
    targetCount: writes.length,
    turningOn: false,
    disabled: writes.length === 0,
    steps: oneStep(writes),
  };
}

function climateTargets(accessories: HomeKitAccessory[]) {
  const targets: Array<{ accessory: HomeKitAccessory; write: HomeActionWrite | null; active: boolean }> = [];
  for (const accessory of accessories) {
    const primary = getPrimaryServiceType(accessory);
    if (primary !== 'thermostat' && primary !== 'heater_cooler') continue;

    // The two service kinds turn off through different characteristics —
    // ThermostatWidget branches the same way.
    if (hasServiceType(accessory, 'heater_cooler')) {
      const active = getCharacteristic(accessory, 'active');
      if (!isWritable(active)) continue;
      const on = isOn(active!.value);
      targets.push({
        accessory,
        active: on,
        write: on ? {
          accessoryId: accessory.id,
          characteristicType: 'active',
          reportedCharacteristicType: 'active',
          value: false,
          previousValue: active!.value,
        } : null,
      });
    } else {
      const mode = getCharacteristic(accessory, 'heating_cooling_target');
      if (!isWritable(mode)) continue;
      const on = Number(mode!.value) !== 0; // 0 = Off
      targets.push({
        accessory,
        active: on,
        write: on ? {
          accessoryId: accessory.id,
          characteristicType: 'heating_cooling_target',
          reportedCharacteristicType: 'heating_cooling_target',
          value: 0,
          previousValue: mode!.value,
        } : null,
      });
    }
  }
  return targets;
}

function buildClimateOffAction(accessories: HomeKitAccessory[]): HomeAction | null {
  const targets = climateTargets(accessories);
  if (targets.length === 0) return null;

  const writes = targets.map(t => t.write).filter((w): w is HomeActionWrite => w !== null);
  const activeCount = targets.filter(t => t.active).length;

  return {
    id: 'climate-off',
    label: 'Heating & cooling off',
    runningLabel: 'Turning off',
    subtitle: countLabel(activeCount, targets.length, 'on'),
    icon: 'thermostat',
    serviceType: 'thermostat',
    targetCount: writes.length,
    turningOn: false,
    disabled: writes.length === 0,
    steps: oneStep(writes),
  };
}

function securityTargets(accessories: HomeKitAccessory[]) {
  const targets: Array<{ accessory: HomeKitAccessory; reading: SecurityReading; raw: unknown }> = [];
  for (const accessory of accessories) {
    if (getPrimaryServiceType(accessory) !== 'security_system') continue;
    const target = getCharacteristic(accessory, 'security_system_target_state');
    if (!isWritable(target)) continue;
    // The same reading its tile shows — see securityStateOf.
    targets.push({ accessory, reading: securityStateOf(accessory), raw: target!.value });
  }
  return targets;
}

/**
 * Whether an alarm will be armed once it has finished what it is doing: where
 * it is heading while an order is in flight, what it is otherwise.
 *
 * Never its target alone. An alarm that was told to arm and did not goes on
 * holding Away as its target, and a scene that believed that had nothing to
 * write: "Already armed", over an alarm that was not, with no way to arm it.
 */
const restingArmed = (reading: SecurityReading) =>
  reading.changing ? reading.changing === 'arming' : reading.armed;

function buildSecurityAction(accessories: HomeKitAccessory[]): HomeAction | null {
  const targets = securityTargets(accessories);
  if (targets.length === 0) return null;

  const armed = targets.filter(t => t.reading.armed);
  // The press is decided by where they are heading, as a blind's is: an alarm
  // counting down to armed offers Disarm, which is how you call it off.
  const turningOn = !targets.some(t => restingArmed(t.reading));
  const wanted = turningOn ? SECURITY_STATE.AWAY_ARM : SECURITY_STATE.DISARMED;

  // Arming, every alarm is told: none is armed or on its way to being.
  // Disarming, only the ones that are — the rest are already there.
  const writes: HomeActionWrite[] = targets
    .filter(t => restingArmed(t.reading) !== turningOn)
    .map(t => ({
      accessoryId: t.accessory.id,
      characteristicType: 'security_system_target_state',
      reportedCharacteristicType: 'security_system_target_state',
      value: wanted,
      previousValue: t.raw,
    }));

  const arming = targets.filter(t => t.reading.changing === 'arming').length;
  const disarming = targets.filter(t => t.reading.changing === 'disarming').length;
  const onItsWay = (count: number, word: string) => (targets.length === 1 ? word : `${count} ${word.toLowerCase()}`);
  const triggered = targets.some(t => t.reading.triggered);
  const subtitle = triggered
    ? 'Triggered'
    : arming > 0 && disarming === 0
      ? onItsWay(arming, 'Arming')
    : disarming > 0 && arming === 0
      ? onItsWay(disarming, 'Disarming')
    : armed.length === 0
      ? 'Disarmed'
      : armed.length === targets.length
        ? 'Armed'
        : `${armed.length} of ${targets.length} armed`;

  return {
    id: 'security',
    label: turningOn ? 'Arm security' : 'Disarm security',
    runningLabel: turningOn ? 'Arming' : 'Disarming',
    subtitle,
    icon: 'shield',
    serviceType: 'security_system',
    targetCount: writes.length,
    turningOn,
    disabled: writes.length === 0,
    // The only action that asks. Disarming is the security-sensitive
    // direction; arming is confirmed too because setting Away while someone is
    // home is disruptive enough to be worth a beat.
    confirm: turningOn
      ? 'This sets every security system in the home to Away.'
      : 'This disarms every security system in the home.',
    steps: oneStep(writes),
  };
}

const EVERYTHING_TYPES = ['lightbulb', 'fan', 'switch', 'outlet'];

function buildEverythingOffAction(accessories: HomeKitAccessory[]): HomeAction | null {
  const targets = powerTargets(accessories, EVERYTHING_TYPES);
  if (targets.length === 0) return null;

  const onCount = targets.filter(t => t.on).length;
  const writes = powerWrites(targets, false);

  return {
    id: 'everything-off',
    // Blinds, locks and security are deliberately out of scope: "off" means
    // nothing for a blind, and folding the locks or the alarm into the
    // biggest, easiest-to-hit button would make its label a lie.
    // Named for the state it leaves the home in rather than as an order: the
    // tile is lit once there is nothing left on, and "Turn everything off"
    // over "All off" read as a button still asking for something.
    label: 'Everything off',
    runningLabel: 'Turning off',
    subtitle: onCount === 0 ? 'All off' : `${onCount} of ${targets.length} on`,
    icon: 'power',
    serviceType: 'switch',
    targetCount: writes.length,
    turningOn: false,
    disabled: writes.length === 0,
    steps: oneStep(writes),
  };
}

/**
 * Can this shortcut be opened into a panel of controls?
 *
 * The power actions, and only those. Their members are a set of devices that
 * share a characteristic vocabulary, which is exactly what a group panel is for
 * — "set the brightness of Lock up" is not a question, and `everything-off`
 * spans four device kinds whose shared vocabulary is a single on/off it already
 * has a control for.
 *
 * Keyed off `memberIds` rather than a list of ids so the two cannot drift: an
 * action that grows a membership becomes expandable in the same edit.
 */
export function isExpandableAction(action: HomeAction): boolean {
  return !!action.toggle && (action.memberIds?.length ?? 0) > 0;
}

/**
 * Writes that set one characteristic to one value across an action's members.
 *
 * What the expanded panel's sliders produce. Three decisions are baked in here
 * rather than left to the caller, because all three are things the user asked
 * for by name:
 *
 * - **Absolute, not relative.** Every member is written the same value. A
 *   group slider that shifted each light by a delta would drift apart on every
 *   drag and could never be brought back into line.
 * - **Every member, not only the ones that are on.** A light that is off still
 *   takes a brightness, and setting it is how the next press comes up at the
 *   level that was asked for.
 * - **Silence, not failure, for a member that cannot.** An accessory with no
 *   writable characteristic of this type produces no write at all. It must not
 *   produce a *failed* write: that is what would put "62 accessories did not
 *   respond" under a colour change in a home where most bulbs are white.
 *
 * `previousValue` is captured per accessory so a failed write reverts to what
 * that light was actually at, not to the group average.
 */
export function memberWrites(
  accessories: HomeKitAccessory[],
  memberIds: string[],
  characteristicType: string,
  value: boolean | number,
): HomeActionWrite[] {
  const wanted = new Set(memberIds);
  const writes: HomeActionWrite[] = [];
  for (const accessory of accessories) {
    if (!wanted.has(accessory.id)) continue;
    const char = getCharacteristic(accessory, characteristicType);
    if (!isWritable(char)) continue;
    writes.push({
      accessoryId: accessory.id,
      characteristicType: canonicalCharacteristic(char!.type),
      reportedCharacteristicType: char!.type,
      value,
      previousValue: char!.value,
      // Reachability is the client's stale cache; the relay overwrites it from
      // the write itself. Same reasoning as `powerWrites` — a member that
      // cannot say what it is doing is not blamed for not doing it.
      reachable: accessory.isReachable !== false
        && char!.value !== undefined && char!.value !== null,
      name: getAccessoryDisplayName(accessory),
    });
  }
  return writes;
}

/** The power-bearing types each power scene covers. One table, read by the builder and the member list. */
const POWER_ACTION_TYPES: Partial<Record<HomeActionId, string[]>> = {
  lights: ['lightbulb'],
  fans: ['fan'],
  switches: ['switch', 'outlet'],
  'everything-off': EVERYTHING_TYPES,
};

/** Drop the accessories this home has left out of one scene. */
function withoutExcluded(
  accessories: HomeKitAccessory[],
  exclusions: HomeActionExclusions | undefined,
  id: HomeActionId,
): HomeKitAccessory[] {
  if (!exclusions?.[id]?.length) return accessories;
  return accessories.filter(a => !isAccessoryExcluded(exclusions, id, a.id));
}

/**
 * What a tap on one accessory's own row in a scene's sheet does.
 *
 * A scene's sheet lists the accessories it covers, and each one can be
 * worked from there without leaving it (Rob, 2026-12-04): a switch for
 * anything with power, a word for a lock or a blind, whose two directions
 * have names a switch would hide.
 */
export type RowControl =
  /** Its own power switch. `characteristicType` as the accessory reports it. */
  | { kind: 'power'; characteristicType: string; on: boolean }
  /** One press that writes `value` — "Lock", "Open" — named for what it does. */
  | { kind: 'set'; label: string; characteristicType: string; value: unknown };

/**
 * The control a scene sheet gives one accessory, or null when a single tap
 * has nothing sensible to do (a thermostat wants a mode, an alarm a choice).
 *
 * Kinds are by primary service, as the scenes themselves are, so a light that
 * also exposes a switch is a light here too.
 */
export function accessoryRowControl(
  // Either accessory type: the GraphQL one differs from the relay's only in
  // `category` being optional, which nothing here reads.
  source: (Omit<HomeKitAccessory, 'category'> & { category?: string }) | null | undefined,
): RowControl | null {
  if (!source) return null;
  const accessory = source as HomeKitAccessory;
  const primary = getPrimaryServiceType(accessory);
  if (primary === 'lock') {
    const target = getCharacteristic(accessory, 'lock_target_state');
    if (!isWritable(target)) return null;
    const locked = lockStateOf(accessory).locked;
    return { kind: 'set', label: locked ? 'Unlock' : 'Lock', characteristicType: target!.type, value: locked ? 0 : 1 };
  }
  if (primary === 'window_covering') {
    const target = getCharacteristic(accessory, 'target_position');
    if (!isWritable(target)) return null;
    const standard = standardLogicOf(accessory);
    // As the Blinds scene counts it: anything off the stop is open — and by
    // where it is heading, so a blind on its way down offers Open, as its tile does.
    const open = restingOpenness(coveringStateOf(accessory) ?? UNREAD_BLIND) > 1;
    return {
      kind: 'set',
      label: open ? 'Close' : 'Open',
      characteristicType: target!.type,
      // Per accessory: most hardware counts 0 as open. See buildBlindsAction.
      value: fromOpenness(open ? 0 : 100, standard),
    };
  }
  if (primary === 'security_system' || primary === 'thermostat') return null;
  const power = powerChar(accessory);
  if (!isWritable(power)) return null;
  return { kind: 'power', characteristicType: power!.type, on: isOn(power!.value) };
}

/** One accessory a Homecast scene could cover, and where it stands. */
export interface HomeActionMember {
  accessoryId: string;
  name: string;
  roomName?: string;
  /** "On", "Unlocked", "Open" — its state in the scene's own terms. */
  state: string;
  /** Already where the scene would put it. */
  settled: boolean;
  /** False when this home has left it out of the scene. */
  included: boolean;
  /** Its primary service type — what kind of thing it is, for the words about it. */
  serviceType: string | null;
  /**
   * For the power scenes (lights, fans, switches, Everything off): whether it
   * is on. Read from the accessory, so a sheet can group a two-way scene's
   * members without parsing `state`.
   */
  on?: boolean;
  /** What a tap on its own row does, from the accessory itself. */
  control: RowControl | null;
  /**
   * For a blind: how open it is, 0 (closed) to 100, in openness terms (the
   * hardware's own direction already undone). The scene's window draws their
   * average.
   */
  openness?: number;
  /**
   * For a blind: where it is, where it is heading and whether it is on its
   * way — the reading its own tile shows, so its row says the same words.
   */
  covering?: CoveringState;
}

/**
 * Everything a Homecast scene could cover in this home, left out or not.
 *
 * `deriveHomeActions` answers "what would a press do"; this answers "what is
 * this scene made of", which is the question the details sheet is asked. It
 * includes the accessories the home has excluded — a list that dropped them
 * would have no row to switch one back on from.
 *
 * Eligibility is the builders' own, through the same target functions, so the
 * list and the press cannot disagree about what counts as a light.
 */
export function homeActionMembers(
  id: HomeActionId,
  accessories: HomeKitAccessory[],
  exclusions?: HomeActionExclusions,
): HomeActionMember[] {
  const list = accessories ?? [];
  const member = (accessory: HomeKitAccessory, state: string, settled: boolean, on?: boolean, covering?: CoveringState): HomeActionMember => ({
    accessoryId: accessory.id,
    name: getAccessoryDisplayName(accessory),
    roomName: accessory.roomName,
    state,
    settled,
    included: !isAccessoryExcluded(exclusions, id, accessory.id),
    serviceType: getPrimaryServiceType(accessory) ?? null,
    ...(on === undefined ? {} : { on }),
    ...(covering === undefined ? {} : { openness: covering.openness, covering }),
    control: accessoryRowControl(accessory),
  });
  const powerTypes = POWER_ACTION_TYPES[id];
  if (powerTypes) {
    // "Settled" follows the direction of the press: Everything off is done
    // with an accessory once it is off; a two-way switch has no done.
    return powerTargets(list, powerTypes)
      .map(t => member(t.accessory, t.on ? 'On' : 'Off', id === 'everything-off' ? !t.on : false, t.on));
  }
  switch (id) {
    case 'blinds':
      return blindTargets(list).map(t => member(t.accessory, t.state.openness > 1 ? 'Open' : 'Closed', false, undefined, t.state));
    case 'locks':
      return lockTargets(list).map(t => member(t.accessory, lockText(t.state), t.locked));
    case 'climate-off':
      return climateTargets(list).map(t => member(t.accessory, t.active ? 'On' : 'Off', !t.active));
    case 'security':
      return securityTargets(list).map(t => member(t.accessory, securityText(t.reading), false));
    default:
      return [];
  }
}

/**
 * Derive every action this home qualifies for, in display order.
 *
 * Callers pass the home's WHOLE accessory list, not the filtered view — "all
 * lights off" means every light, including ones sitting in a hidden room or
 * hidden from the dashboard for tidiness. The counts in each subtitle are
 * therefore home-wide too, and may exceed what is on screen.
 *
 * The one thing that narrows it is `exclusions`: accessories this home has
 * left out of a particular scene, on purpose, from that scene's details. Each
 * scene is narrowed separately — leaving the fish tank out of All lights says
 * nothing about Everything off.
 *
 * An action is omitted when the home has no accessories of its kind at all,
 * and returned `disabled` when it has them but there is nothing left to do —
 * so pressing "Turn everything off" settles the card rather than making it
 * vanish under the cursor.
 *
 * Bucketing is by `getPrimaryServiceType`, never by raw services: that
 * priority table is what stops a light which also exposes a `switch` service
 * from landing in both Lights and Switches and being written to twice.
 */
export function deriveHomeActions(
  accessories: HomeKitAccessory[],
  exclusions?: HomeActionExclusions,
): HomeAction[] {
  const all = accessories ?? [];
  const of = (id: HomeActionId) => withoutExcluded(all, exclusions, id);
  const built: Array<HomeAction | null> = [
    buildPowerAction('lights', of('lights'), POWER_ACTION_TYPES.lights!, {
      icon: 'lightbulb', serviceType: 'lightbulb',
      label: 'All lights',
      onRunning: 'Turning on', offRunning: 'Turning off',
    }),
    buildBlindsAction(of('blinds')),
    buildLocksAction(of('locks')),
    buildPowerAction('fans', of('fans'), POWER_ACTION_TYPES.fans!, {
      icon: 'fan', serviceType: 'fan',
      label: 'All fans',
      onRunning: 'Turning on', offRunning: 'Turning off',
    }),
    buildPowerAction('switches', of('switches'), POWER_ACTION_TYPES.switches!, {
      icon: 'outlet', serviceType: 'outlet',
      label: 'All switches & outlets',
      onRunning: 'Turning on', offRunning: 'Turning off',
    }),
    buildClimateOffAction(of('climate-off')),
    buildSecurityAction(of('security')),
    buildEverythingOffAction(of('everything-off')),
  ];

  const byId = new Map(built.filter((a): a is HomeAction => a !== null).map(a => [a.id, a]));
  return HOME_ACTION_ORDER.map(id => byId.get(id)).filter((a): a is HomeAction => a !== undefined);
}
