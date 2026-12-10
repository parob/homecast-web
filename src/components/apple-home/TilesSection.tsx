import { useMemo, useState } from 'react';
import {
  DndContext, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { tileContent } from '@/lib/apple-home/tile-render';
import { isTileHidden, orderTiles, withTileHidden, type TileDraft } from '@/lib/apple-home/tiles';
import type { AppleHomeInfo, TileDefinition } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { localIdentity } from '@/server/local-identity';
import { AppleHomeConnectDialog } from './AppleHomeConnectDialog';
import { TileDialog } from './TileDialog';
import { TilePicture } from './TilePicture';
import { useAppleHomeThings } from './useAppleHome';

/** The part of the home's layout the row reads and writes. */
interface TileLayout {
  tileOrder?: string[];
  visibility?: { hiddenTiles?: string[] };
}

interface Props {
  homeId: string;
  homeName: string;
  /** The home's accessories, with their values. */
  accessories: HomeKitAccessory[];
  /** The home's Apple Home connection, as the dashboard already holds it. */
  info: AppleHomeInfo;
  begin: () => Promise<string | null>;
  layout: TileLayout | null | undefined;
  /** Change the home's layout. Absent for someone who may not. */
  updateLayout?: (change: (previous: TileLayout) => TileLayout) => Promise<unknown>;
  /** Whether this person may make and change tiles. */
  canEdit: boolean;
  isDarkBackground: boolean;
  compact?: boolean;
}

const BADGE = 'rounded-full bg-emerald-500/15 px-2 py-0.5 text-[0.6875rem] font-semibold text-emerald-700 dark:text-emerald-300';

function Tile({ tile, accessories, hidden, arranging, onDark, onOpen, onHide }: {
  tile: TileDefinition;
  accessories: HomeKitAccessory[];
  hidden: boolean;
  arranging: boolean;
  onDark: boolean;
  onOpen: () => void;
  onHide: (hide: boolean) => void;
}) {
  const sortable = useSortable({ id: tile.id, disabled: !arranging });
  const content = useMemo(() => tileContent(tile, accessories), [tile, accessories]);
  return (
    <div
      ref={sortable.setNodeRef}
      style={{ transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }}
      className={`relative flex min-w-0 flex-col gap-1.5 ${sortable.isDragging ? 'z-10 opacity-80' : ''}`}
      data-testid="home-tile"
      data-tile-id={tile.id}
    >
      <button
        type="button"
        onClick={arranging ? undefined : onOpen}
        aria-label={arranging ? `Move ${tile.name}` : `Edit ${tile.name}`}
        className={`rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${arranging ? 'cursor-grab touch-none' : ''} ${hidden ? 'opacity-50 outline-dashed outline-2 outline-offset-2 outline-current' : ''}`}
        {...(arranging ? { ...sortable.attributes, ...sortable.listeners } : {})}
      >
        <TilePicture content={content} />
      </button>
      <div className="flex min-w-0 flex-col items-start gap-1">
        <span className={`max-w-full truncate text-sm font-semibold ${onDark ? 'text-white' : 'text-foreground'}`}>{tile.name}</span>
        {tile.appleHome && !arranging && <span className={`${BADGE} ${onDark ? '!bg-emerald-400/25 !text-emerald-100' : ''}`}>In Apple Home</span>}
        {arranging && (
          <button
            type="button"
            onClick={() => onHide(!hidden)}
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${onDark ? 'bg-white/20 text-white' : 'bg-black/10 text-foreground'}`}
          >
            {hidden ? 'Unhide' : 'Hide'}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * The home's tiles, drawn, on the home.
 *
 * A tile used to exist only as a row of settings under Apple Home: it could
 * not be seen in Homecast, and nothing offered to make one. Here each is the
 * picture itself, the badge says which are in Apple Home as well, and making
 * one starts from the card at the end.
 *
 * It keeps to itself until there is something to show: a home with no tiles
 * shows the row only once Apple Home is offered for it and the person can make
 * one. Edit arranges and hides, as it does for scenes; a hidden tile is left
 * off this row and can still be in Apple Home.
 */
export function TilesSection({
  homeId, homeName, accessories, info, begin, layout, updateLayout, canEdit, isDarkBackground, compact,
}: Props) {
  // Asked for only where Apple Home is offered: tiles are made nowhere else yet.
  const things = useAppleHomeThings(homeId, { skip: !info.available });
  const [arranging, setArranging] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<TileDefinition | null>(null);
  const [deleting, setDeleting] = useState<TileDefinition | null>(null);
  // The thing whose switch found the home not yet in Apple Home.
  const [firstShown, setFirstShown] = useState<TileDraft | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
  );

  const hiddenIds = layout?.visibility?.hiddenTiles;
  const ordered = useMemo(() => orderTiles(things.tiles, layout?.tileOrder), [things.tiles, layout?.tileOrder]);
  const shown = arranging ? ordered : ordered.filter((tile) => !isTileHidden(hiddenIds, tile.id));
  const canMake = canEdit && info.available && info.canManage;
  const appleHomeOffered = info.available && info.canManage;

  if (!things.loaded) return null;
  // Nothing to show and nobody here who could make one: the row is not there.
  if (things.tiles.length === 0 && !canMake) return null;
  if (shown.length === 0 && !canMake && !arranging) return null;

  const save = async (draft: TileDraft): Promise<string | null> => {
    const whyNot = await things.saveTile(draft);
    if (whyNot) return whyNot;
    // Switched on for a home that is not in Apple Home yet: this is where
    // adding it is met. The tile is saved either way.
    const firstTime = draft.appleHome && (info.state === 'not_added' || info.state === 'adding');
    if (firstTime && appleHomeOffered) setFirstShown(draft);
    return null;
  };

  const remove = async () => {
    if (!deleting) return;
    const tile = deleting;
    setDeleting(null);
    const whyNot = await things.deleteTile(tile.id);
    if (whyNot) toast.error(whyNot);
  };

  const dropped = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id || !updateLayout) return;
    const ids = ordered.map((tile) => tile.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const next = arrayMove(ids, from, to);
    void updateLayout((previous) => ({ ...previous, tileOrder: next }))
      .catch(() => toast.error('Could not save that arrangement'));
  };

  const hide = (tile: TileDefinition, hideIt: boolean) => {
    if (!updateLayout) return;
    void updateLayout((previous) => ({
      ...previous,
      visibility: { ...previous?.visibility, hiddenTiles: withTileHidden(previous?.visibility?.hiddenTiles, tile.id, hideIt) },
    })).catch(() => toast.error('Could not change that'));
  };

  const heading = isDarkBackground ? 'text-white/70' : 'text-muted-foreground/70';
  const firstContent = firstShown ? tileContent({ ...firstShown, id: firstShown.id ?? 'draft' }, accessories) : null;

  return (
    <section data-testid="tiles-section" className={compact ? 'mb-3' : 'mb-8'}>
      <div className={`flex items-center gap-2 ${compact ? 'mb-1.5 mt-1' : 'mb-3 mt-2'}`}>
        <h3 className={`text-sm font-semibold ${heading}`}>Tiles</h3>
        {canEdit && updateLayout && things.tiles.length > 0 && (
          <button
            type="button"
            onClick={() => setArranging((on) => !on)}
            className={`ml-auto text-sm font-semibold ${isDarkBackground ? 'text-white/90' : 'text-primary'} hover:underline`}
          >
            {arranging ? 'Done' : 'Edit'}
          </button>
        )}
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={dropped}>
        <SortableContext items={shown.map((tile) => tile.id)} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {shown.map((tile) => (
              <Tile
                key={tile.id}
                tile={tile}
                accessories={accessories}
                hidden={isTileHidden(hiddenIds, tile.id)}
                arranging={arranging}
                onDark={isDarkBackground}
                onOpen={() => { if (canEdit) { setEditing(tile); setDialogOpen(true); } }}
                onHide={(hideIt) => hide(tile, hideIt)}
              />
            ))}
            {canMake && !arranging && (
              <button
                type="button"
                data-testid="new-tile"
                onClick={() => { setEditing(null); setDialogOpen(true); }}
                className={`flex aspect-video flex-col items-center justify-center gap-0.5 rounded-xl border-[1.5px] border-dashed text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  isDarkBackground ? 'border-white/50 text-white/80 hover:bg-white/10' : 'border-muted-foreground/50 text-muted-foreground hover:bg-black/5'
                }`}
              >
                <Plus className="h-6 w-6" aria-hidden="true" />
                New tile
              </button>
            )}
          </div>
        </SortableContext>
      </DndContext>

      <TileDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        homeId={homeId}
        accessories={accessories}
        tile={editing}
        appleHomeOffered={appleHomeOffered}
        onSave={save}
        onDelete={canEdit ? setDeleting : undefined}
      />
      <AppleHomeConnectDialog
        open={!!firstShown}
        onOpenChange={(open) => { if (!open) setFirstShown(null); }}
        info={info}
        begin={begin}
        homeKitHomeId={localIdentity.toLive(homeId)}
        homeName={homeName}
        thing={firstShown ? { name: firstShown.name, picture: firstContent ? <TilePicture content={firstContent} /> : undefined } : undefined}
      />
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
    </section>
  );
}
