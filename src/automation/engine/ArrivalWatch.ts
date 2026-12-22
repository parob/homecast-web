import type { StateStore } from '../state/StateStore';
import { CHECKED_TARGETS, type Arrival } from '../arrival-types';
import { canonicalCharacteristic } from '../../lib/characteristic-aliases';

export interface ArrivalResult {
  arrival: Exclude<Arrival, 'waiting'>;
  accessoryId: string;
  targetType: string;
  value: number;
  /** What it says instead, when it did not get there. */
  still?: number;
}

export interface ArrivalCheck {
  /** Known at once: it was already there, or cannot be told. */
  now?: ArrivalResult;
  /** Undefined when the engine stopped first, so nobody is left to say. */
  done: Promise<ArrivalResult | undefined>;
}

type Read = (accessoryId: string, characteristicType: string) => Promise<unknown>;

const asNumber = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * An accessory that refuses a command drops it within moments. A target that
 * changes later than this was changed by somebody: in Apple Home, or at a
 * keypad during the exit delay.
 */
const REFUSED_WITHIN_MS = 5_000;

/** A reading taken at the deadline that never answers must not hold the check open. */
const READ_TIMEOUT_MS = 15_000;

/**
 * Watches an accessory for the state it was just told to reach.
 *
 * Holds no opinion about what to do when it does not get there; the engine
 * records it and tells someone.
 */
export class ArrivalWatch {
  /** The latest command to each accessory, whoever gave it. */
  private orders = new Map<string, number>();
  private open = new Set<() => void>();

  constructor(private store: StateStore, private read?: Read) {}

  private key(accessoryId: string, targetType: string): string {
    return `${accessoryId.toUpperCase()}:${targetType}`;
  }

  /** A command given outside the engine, which may countermand one being watched. */
  noteOrder(accessoryId: string, characteristicType: string, value: unknown): void {
    const targetType = canonicalCharacteristic(characteristicType);
    const wanted = asNumber(value);
    if (!CHECKED_TARGETS[targetType] || wanted === undefined) return;
    this.orders.set(this.key(accessoryId, targetType), wanted);
  }

  /** Undefined for a command that is not one of those checked. */
  watch(accessoryId: string, characteristicType: string, value: unknown): ArrivalCheck | undefined {
    const targetType = canonicalCharacteristic(characteristicType);
    const pair = CHECKED_TARGETS[targetType];
    const wanted = asNumber(value);
    if (!pair || wanted === undefined) return undefined;

    const key = this.key(accessoryId, targetType);
    this.orders.set(key, wanted);
    const result = (arrival: ArrivalResult['arrival'], still?: number): ArrivalResult =>
      ({ arrival, accessoryId, targetType, value: wanted, ...(still !== undefined && { still }) });
    const reading = () => asNumber(this.store.getState(accessoryId, pair.current));

    const first = reading();
    if (first !== undefined && pair.arrived(wanted, first)) {
      const now = result('arrived');
      return { now, done: Promise.resolve(now) };
    }

    const done = new Promise<ArrivalResult | undefined>((resolve) => {
      let settled = false;
      const finish = (outcome: ArrivalResult | undefined) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        stopListening();
        stopWatchingTarget();
        this.open.delete(abandon);
        resolve(outcome);
      };
      const abandon = () => finish(undefined);
      const stopListening = this.store.onStateChange(accessoryId, pair.current, (event) => {
        const now = asNumber(event.newValue);
        if (now !== undefined && pair.arrived(wanted, now)) finish(result('arrived'));
      });
      const givenAt = Date.now();
      const stopWatchingTarget = this.store.onStateChange(accessoryId, targetType, (event) => {
        const target = asNumber(event.newValue);
        if (target !== undefined && target !== wanted && Date.now() - givenAt > REFUSED_WITHIN_MS) {
          finish(result('superseded'));
        }
      });
      const timer = setTimeout(() => {
        void this.ask(accessoryId, pair.current).then((asked) => {
          const now = asked ?? reading();
          if (this.orders.get(key) !== wanted) return finish(result('superseded'));
          if (now === undefined) return finish(result('unknown'));
          finish(pair.arrived(wanted, now) ? result('arrived') : result('not_arrived', now));
        });
      }, pair.patienceMs(wanted));
      this.open.add(abandon);
    });
    return { done };
  }

  /**
   * Ask the accessory itself before saying it failed: a report can be missed,
   * and a false alarm about an alarm is worse than a late one.
   */
  private async ask(accessoryId: string, currentType: string): Promise<number | undefined> {
    if (!this.read) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return asNumber(await Promise.race([
        this.read(accessoryId, currentType),
        new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), READ_TIMEOUT_MS); }),
      ]));
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The engine is stopping. What was being watched is left unsaid. */
  clear(): void {
    for (const abandon of [...this.open]) abandon();
    this.orders.clear();
  }
}
