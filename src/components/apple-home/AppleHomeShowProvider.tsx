import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { AppleHomeShowContextProvider, type AppleHomeShow } from '@/contexts/AppleHomeShowContext';
import { tileContent } from '@/lib/apple-home/tile-render';
import { findReadingTile, mainReading, readingDraft, type TileDraft } from '@/lib/apple-home/tiles';
import type { AppleHomeInfo } from '@/lib/apple-home/types';
import type { HomeKitAccessory as ShownAccessory } from '@/lib/graphql/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { localIdentity } from '@/server/local-identity';
import { AppleHomeConnectDialog } from './AppleHomeConnectDialog';
import { TilePicture } from './TilePicture';
import { useAppleHomeThings } from './useAppleHome';

interface Props {
  homeId: string | null;
  homeName: string;
  info: AppleHomeInfo;
  begin: () => Promise<string | null>;
  /** The home's accessories, with their values. */
  accessories: HomeKitAccessory[];
  /** False for someone who may look and not change, and on a share link. */
  canEdit: boolean;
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
export function AppleHomeShowProvider({ homeId, homeName, info, begin, accessories, canEdit, children }: Props) {
  const offered = !!homeId && canEdit && info.available && info.canManage;
  const things = useAppleHomeThings(homeId ?? undefined, { skip: !offered });
  const [firstShown, setFirstShown] = useState<{ name: string; tile?: TileDraft } | null>(null);
  const notAdded = info.state === 'not_added' || info.state === 'adding';

  const stateOf = useCallback((accessory: ShownAccessory): { shown: boolean } | null => {
    if (!offered) return null;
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
        if (!shown) toast.success('No longer in Apple Home');
        else if (!notAdded) toast.success('Shown in Apple Home');
      };
      try {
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

  return (
    <AppleHomeShowContextProvider value={value}>
      {children}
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
