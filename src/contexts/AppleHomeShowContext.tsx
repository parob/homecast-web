import { createContext, useContext } from 'react';
import type { HomeKitAccessory } from '@/lib/graphql/types';

/**
 * "Show in Apple Home" on an accessory, wherever the accessory has a menu.
 *
 * Reaches the tile's menus through context for the reason Analytics does (see
 * HistoryContext): 28 widget components forward WidgetProps, and a switch
 * threaded through them ends up wired in one place.
 *
 * The default is "not offered". A share link, a collection and Community mount
 * no provider, so the switch is absent there by construction, not by a check
 * someone has to remember.
 */
export interface AppleHomeShow {
  /** Whether the switch is offered at all here, so a tile can skip working out the rest. */
  offered: boolean;
  /** What the switch says for this accessory, or null where it has none. */
  stateOf: (accessory: HomeKitAccessory) => { shown: boolean } | null;
  flip: (accessory: HomeKitAccessory) => void;
}

const NONE: AppleHomeShow = { offered: false, stateOf: () => null, flip: () => undefined };

const AppleHomeShowContext = createContext<AppleHomeShow>(NONE);

export const AppleHomeShowContextProvider = AppleHomeShowContext.Provider;

export function useAppleHomeShow(): AppleHomeShow {
  return useContext(AppleHomeShowContext);
}
