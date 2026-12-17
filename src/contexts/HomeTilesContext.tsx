import { createContext, useContext } from 'react';
import type { TileDefinition } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';

/**
 * The home's tiles, for the cards that draw them in a room's grid.
 *
 * A tile's card is handed a stand-in accessory (lib/apple-home/tile-rooms.ts),
 * and the grid redraws a card only when the accessory it holds changes its
 * values, which a stand-in never does. So the tile as it is now, and the
 * accessories it is drawn from, reach the card through here: a changed tile or
 * a changed reading redraws exactly the cards that read this.
 *
 * The default is an empty home with no editor. A share link, a collection and
 * Community mount no provider, and no tile is ever in their grids.
 */
export interface HomeTiles {
  tiles: readonly TileDefinition[];
  /** The home's accessories with their values: what a tile is drawn from. */
  accessories: HomeKitAccessory[];
  /** The home's name and rooms, which a program tile is handed as well. */
  homeName?: string;
  rooms?: readonly { id: string; name: string }[];
  /** Open the editor on a tile. Absent for someone who may look and not change. */
  edit?: (tile: TileDefinition) => void;
}

const NONE: HomeTiles = { tiles: [], accessories: [] };

const HomeTilesContext = createContext<HomeTiles>(NONE);

export const HomeTilesContextProvider = HomeTilesContext.Provider;

export function useHomeTiles(): HomeTiles {
  return useContext(HomeTilesContext);
}
