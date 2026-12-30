import { useEffect } from 'react';
import { HomeKit } from '@/native/homekit-bridge';
import { recordSetupEvent } from '@/lib/setup-events';

/** Apple Home can take a while to load after launch, so look after a minute, then keep looking. */
const FIRST_LOOK_MS = 60_000;
const NEXT_LOOK_MS = 5 * 60_000;

/**
 * On a Mac that is the relay: did it find anything to connect?
 *
 * Half the Macs that ever connected showed a home with no accessories, and the
 * server cannot tell an Apple Home with nothing in it from one that was still
 * loading, or that this Mac was not allowed to read.
 */
export function useHomeSetupEvents(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    let gone = false;
    const look = async () => {
      const status = await HomeKit.getStatus();
      if (status?.determined && !status.authorized) {
        recordSetupEvent('homekit_denied');
      } else {
        const homes = await HomeKit.listHomes().catch(() => null);
        if (homes?.some(home => home.accessoryCount > 0)) {
          recordSetupEvent('home_ready');
          return;
        }
        if (homes) recordSetupEvent('home_empty');
      }
      if (!gone) timer = setTimeout(look, NEXT_LOOK_MS);
    };
    timer = setTimeout(look, FIRST_LOOK_MS);
    return () => { gone = true; clearTimeout(timer); };
  }, [enabled]);
}
