import { useCallback, useMemo, useState, type MutableRefObject, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { AppleHomeShowContextProvider, type AppleHomeShow } from '@/contexts/AppleHomeShowContext';
import { HomeTilesContextProvider, type HomeTiles } from '@/contexts/HomeTilesContext';
import { tileContent } from '@/lib/apple-home/tile-render';
import { tileOf, type TileRoom } from '@/lib/apple-home/tile-rooms';
import { findReadingTile, mainReading, readingDraft, type TileDraft } from '@/lib/apple-home/tiles';
import type { AppleHomeInfo, TileDefinition } from '@/lib/apple-home/types';
import type { HomeKitAccessory as ShownAccessory } from '@/lib/graphql/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { localIdentity } from '@/server/local-identity';
import { AppleHomeConnectDialog } from './AppleHomeConnectDialog';
import { TileDialog } from './TileDialog';
import { TilePicture } from './TilePicture';
import { useAppleHomeThings } from './useAppleHome';

/** What the dashboard's own menus can ask of the home's tiles. */
export interface HomeTilesHandle {
  /** Open the editor on a new tile, in this room if one is named. */
  create: (roomId?: string) => void;
}

interface Props {
  homeId: string | null;
  homeName: string;
  info: AppleHomeInfo;
  begin: () => Promise<string | null>;
  /** The home's accessories, with their values. */
  accessories: HomeKitAccessory[];
  /** The home's rooms: where a tile can be. */
  rooms: TileRoom[];
  /** False for someone who may look and not change, and on a share link. */
  canEdit: boolean;
  /** Developer Mode is on: the tile editor offers a tile's program. */
  developer?: boolean;
  /** Filled in while tiles can be made here, and emptied when they cannot. */
  handle?: MutableRefObject<HomeTilesHandle | null>;
  children: ReactNode;
}

const sameId = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();

/**
 * The switch on each thing: "Show in Apple Home" in an accessory's own menu.
 *
 * One switch, and what it does follows what the thing is. A virtual accessory
 * is Homecast's own, so it is shown as itself. A real accessory is in Apple
 * Home already, so the switch makes a tile of the reading it is mostly for,
 * and switching it off leaves the tile on the home for next time.
 *
 * Switched on for a home that is not in Apple Home yet, it offers to add the
 * home there and then: that is where people meet the feature, not in Settings.
 */
export function AppleHomeShowProvider({ homeId, homeName, info, begin, accessories, rooms, canEdit, developer, handle, children }: Props) {
  const offered = !!homeId && canEdit && info.available && info.canManage;
  // Tiles are read wherever the home has them, and changed only where offered.
  const things = useAppleHomeThings(homeId ?? undefined, { skip: !homeId || !info.available });
  const [firstShown, setFirstShown] = useState<{ name: string; tile?: TileDraft } | null>(null);
  const [editor, setEditor] = useState<{ tile: TileDefinition | null; roomId?: string } | null>(null);
  const [deleting, setDeleting] = useState<TileDefinition | null>(null);
  const notAdded = info.state === 'not_added' || info.state === 'adding';

  const stateOf = useCallback((accessory: ShownAccessory): { shown: boolean } | null => {
    if (!offered) return null;
    const stood = tileOf(accessory);
    if (stood) {
      // The tile as it is now, not as it was when its card was laid out.
      const tile = things.tiles.find((entry) => entry.id === stood.id) ?? stood;
      return { shown: tile.appleHome === true };
    }
    if ((accessory as { isVirtual?: boolean }).isVirtual) {
      // Only the kinds Apple Home has an accessory for are in this list.
      const definition = things.accessories.find((entry) => sameId(entry.id, accessory.id));
      return definition ? { shown: definition.appleHome === true } : null;
    }
    const reading = mainReading(accessory as HomeKitAccessory);
    if (!reading) return null;
    return { shown: findReadingTile(things.tiles, accessory.id, reading.characteristicType)?.appleHome === true };
  }, [offered, things.accessories, things.tiles]);

  const flip = useCallback((accessory: ShownAccessory) => {
    if (!offered || !homeId) return;
    void (async () => {
      const said = (shown: boolean) => {
        if (!shown) toast.success('Saved. Removing from Apple Home…');
        else if (!notAdded) toast.success('Saved for Apple Home');
      };
      try {
        const stood = tileOf(accessory);
        if (stood) {
          const tile = things.tiles.find((entry) => entry.id === stood.id) ?? stood;
          const shown = tile.appleHome !== true;
          const whyNot = await things.saveTile({ ...tile, appleHome: shown });
          if (whyNot) {
            toast.error(whyNot);
            return;
          }
          said(shown);
          if (shown && notAdded) setFirstShown({ name: tile.name, tile });
          return;
        }
        if ((accessory as { isVirtual?: boolean }).isVirtual) {
          const definition = things.accessories.find((entry) => sameId(entry.id, accessory.id));
          if (!definition) return;
          const shown = definition.appleHome !== true;
          await things.setAccessoryShown(definition, shown);
          said(shown);
          if (shown && notAdded) setFirstShown({ name: definition.name });
          return;
        }
        const reading = mainReading(accessory as HomeKitAccessory);
        if (!reading) return;
        const existing = findReadingTile(things.tiles, accessory.id, reading.characteristicType);
        const shown = existing?.appleHome !== true;
        const tile: TileDraft = existing ? { ...existing, appleHome: shown } : { ...readingDraft(homeId, reading), appleHome: true };
        const whyNot = await things.saveTile(tile);
        if (whyNot) {
          toast.error(whyNot);
          return;
        }
        said(shown);
        if (shown && notAdded) setFirstShown({ name: tile.name, tile });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Could not change it');
      }
    })();
  }, [offered, homeId, notAdded, things]);

  const value = useMemo<AppleHomeShow>(() => ({ offered, stateOf, flip }), [offered, stateOf, flip]);
  const picture = firstShown?.tile
    ? <TilePicture content={tileContent({ ...firstShown.tile, id: firstShown.tile.id ?? 'draft' }, accessories)} />
    : undefined;

  const edit = useCallback((tile: TileDefinition) => setEditor({ tile }), []);
  const homeTiles = useMemo<HomeTiles>(
    () => ({ tiles: things.tiles, accessories, homeName, rooms, edit: offered ? edit : undefined }),
    [things.tiles, accessories, homeName, rooms, offered, edit],
  );
  // The dashboard's Create menu is drawn above this, so it asks through a handle.
  if (handle) handle.current = offered ? { create: (roomId) => setEditor({ tile: null, roomId }) } : null;

  const save = async (draft: TileDraft): Promise<string | null> => {
    const whyNot = await things.saveTile(draft);
    if (whyNot) return whyNot;
    // Switched on for a home that is not in Apple Home yet: this is where
    // adding it is met. The tile is saved either way.
    if (draft.appleHome && notAdded) setFirstShown({ name: draft.name, tile: draft });
    return null;
  };

  const remove = async () => {
    if (!deleting) return;
    const tile = deleting;
    setDeleting(null);
    setEditor(null);
    const whyNot = await things.deleteTile(tile.id, tile.updatedAt);
    if (whyNot) toast.error(whyNot);
  };

  return (
    <AppleHomeShowContextProvider value={value}>
      <HomeTilesContextProvider value={homeTiles}>
        {children}
      </HomeTilesContextProvider>
      {homeId && offered && (
        <TileDialog
          open={!!editor}
          onOpenChange={(open) => { if (!open) setEditor(null); }}
          homeId={homeId}
          accessories={accessories}
          rooms={rooms}
          tile={editor?.tile ?? null}
          defaultRoomId={editor?.roomId}
          appleHomeOffered={offered}
          developer={developer}
          onSave={save}
          onDelete={setDeleting}
        />
      )}
      <AlertDialog open={!!deleting} onOpenChange={(open) => { if (!open) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.appleHome
                ? 'It leaves Apple Home as well, and Apple Home automations that use it stop working.'
                : 'The tile is removed from this home.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {homeId && (
        <AppleHomeConnectDialog
          open={!!firstShown}
          onOpenChange={(open) => { if (!open) setFirstShown(null); }}
          info={info}
          begin={begin}
          homeKitHomeId={localIdentity.toLive(homeId)}
          homeName={homeName}
          thing={firstShown ? { name: firstShown.name, picture } : undefined}
        />
      )}
    </AppleHomeShowContextProvider>
  );
}
