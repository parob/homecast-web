/**
 * What an open app re-reads when a home's relay comes or goes.
 *
 * Every client with access to a home hears of it in the same instant, and a
 * relay that has just started is the slowest it will ever be. So each client
 * waits a moment of its own before asking, asks once however often the relay
 * flaps meanwhile, and a hidden one waits until it is looked at. A relay that
 * went away is not asked anything: what is on screen stays, and only the list
 * of homes, which says who is serving them, is read again.
 */
export const RELAY_RETURN_SPREAD_MS = 3_000;

export interface RelayReturnActions {
  /** Re-read one home, keeping what is on screen meanwhile. */
  refreshHome: (homeId: string) => void;
  /** Re-read the list of homes only. */
  refreshHomesList: () => void;
  isHidden?: () => boolean;
  random?: () => number;
}

export function createRelayReturn({
  refreshHome,
  refreshHomesList,
  isHidden = () => document.visibilityState === 'hidden',
  random = Math.random,
}: RelayReturnActions) {
  /** Homes to re-read, with the id as it was sent. Null: due, but hidden. */
  const waiting = new Map<string, { homeId: string; timer: ReturnType<typeof setTimeout> | null }>();

  const run = (key: string) => {
    const entry = waiting.get(key);
    if (!entry) return;
    if (isHidden()) {
      entry.timer = null;
      return;
    }
    waiting.delete(key);
    refreshHome(entry.homeId);
  };

  return {
    onStatus(homeId: string, connected: boolean): void {
      const key = homeId.toLowerCase();
      const entry = waiting.get(key);
      if (!connected) {
        if (entry?.timer) clearTimeout(entry.timer);
        waiting.delete(key);
        refreshHomesList();
        return;
      }
      if (entry) return;
      waiting.set(key, { homeId, timer: setTimeout(() => run(key), random() * RELAY_RETURN_SPREAD_MS) });
    },
    /** The app is being looked at again: do what came due while it was not. */
    onVisible(): void {
      for (const [key, entry] of [...waiting]) if (!entry.timer) run(key);
    },
    dispose(): void {
      for (const { timer } of waiting.values()) if (timer) clearTimeout(timer);
      waiting.clear();
    },
  };
}
