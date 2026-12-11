import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LayoutDashboard } from 'lucide-react';
import { WidgetCard } from './WidgetCard';
import type { WidgetProps } from './types';
import { CameraTileFrame } from './CameraTileFrame';
import { CameraCloseButton } from './CameraWidget';
import { CameraRoomRows } from './CameraRoomRows';
import { TilePicture } from '@/components/apple-home/TilePicture';
import { useExpandedOverlayWidth } from '@/components/shared/ExpandedOverlay';
import { useHomeTiles } from '@/contexts/HomeTilesContext';
import { useCameraFrameHeight } from '@/hooks/useCameraFrameHeight';
import { useCameraTileExpansion } from '@/hooks/useCameraTileExpansion';
import { useOverlayViewport } from '@/hooks/useOverlayViewport';
import { changeTileWithAgent } from '@/lib/apple-home/tile-agent';
import { tileOf } from '@/lib/apple-home/tile-rooms';
import { TILE_HEIGHT, TILE_WIDTH, type CardInset } from '@/lib/apple-home/tile-render';
import type { TileDefinition } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { prefersImmersiveCamera } from '@/lib/camera-viewer';
import type { WidgetSizeCapability } from '@/lib/widget-sizes';

/** A tile is drawn for any shape, so it can take any size the grid has. */
const ANY_SIZE: WidgetSizeCapability = { large: true, tall: true };
const ASPECT = TILE_WIDTH / TILE_HEIGHT;
/** The widest an opened tile is drawn. */
const OPEN_WIDTH = 960;
/** The name and ⋯ and ✕ sit above the drawing on the open panel, on its own dark. */
const OPEN_BAND = 64;
/** Until the card has been measured: a Regular card's own edges and words. */
const UNMEASURED: CardInset = { top: 16, right: 16, bottom: 64, left: 16 };

/**
 * What the drawing keeps clear of on a card: the card's own edges, and at the
 * foot the name and the line under it, which the card writes over the picture
 * as it does over a camera's.
 *
 * Measured, not assumed: where the words sit differs between a compact card, a
 * full-size one, a Large and a Tall, and all of it grows with the reader's
 * text size. Guessed, the figure ran under the name.
 */
function useCardInset(picture: React.RefObject<HTMLDivElement>): CardInset {
  const [inset, setInset] = useState<CardInset>(UNMEASURED);
  useLayoutEffect(() => {
    // The picture fills the card's header, which is what positions it.
    const header = picture.current?.offsetParent as HTMLElement | null;
    if (!header) return;
    const measure = () => {
      const box = header.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) return;
      const style = getComputedStyle(header);
      const side = Math.round(parseFloat(style.paddingLeft) || UNMEASURED.left!);
      const top = Math.round(parseFloat(style.paddingTop) || UNMEASURED.top!);
      const name = header.querySelector('h3');
      // A little air between the drawing and the name.
      const bottom = name ? Math.round(box.bottom - name.getBoundingClientRect().top + 6) : top;
      setInset((was) => (was.top === top && was.left === side && was.bottom === bottom ? was : { top, right: side, bottom, left: side }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [picture]);
  return inset;
}

/** What a drawing is made from: the tile as it is now and the home's accessories. */
interface Drawn {
  tile: TileDefinition;
  accessories: HomeKitAccessory[];
}

/** The drawing as the whole card: what a camera's still is to a camera's card. */
function TileCardPicture({ tile, accessories }: Drawn) {
  const picture = useRef<HTMLDivElement>(null);
  const inset = useCardInset(picture);
  return (
    <div ref={picture} data-tile-card-picture className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl bg-[#0f1217]">
      <TilePicture tile={tile} accessories={accessories} view="card" inset={inset} />
    </div>
  );
}

/**
 * The drawing, opened: as wide as the panel, under the band the name sits on.
 * Sized like a camera's picture, so a phone held sideways gives it the screen.
 */
function TileOpened({ tile, accessories, expanded }: Drawn & { expanded: boolean }) {
  const { frameRef, maxHeight } = useCameraFrameHeight(expanded);
  const frameWidth = maxHeight === undefined ? undefined : maxHeight * ASPECT;
  useExpandedOverlayWidth(expanded ? Math.round(Math.max(300, Math.min(OPEN_WIDTH, frameWidth ?? OPEN_WIDTH))) : undefined);
  return (
    <div data-tile-opened className="flex w-full flex-col items-center bg-[#0f1217]" style={{ paddingTop: OPEN_BAND }}>
      <div
        ref={frameRef}
        className="relative max-w-full shrink-0 overflow-hidden"
        style={{
          width: `min(100%, calc(${maxHeight === undefined ? `max(0px, 100dvh - ${180 + OPEN_BAND}px)` : `${maxHeight}px`} * ${ASPECT}))`,
          aspectRatio: ASPECT,
        }}
      >
        <TilePicture tile={tile} accessories={accessories} view="card" middle inset={{ top: 12, right: 28, bottom: 28, left: 28 }} />
      </div>
    </div>
  );
}

/**
 * A Homecast tile in a room's grid, drawn the way a camera is: the picture is
 * the card, its name at the foot, and opening it gives the picture the panel
 * with the room's accessories under it.
 *
 * It is the same drawing the relay hands to Apple Home, laid out again for the
 * card's own shape, so a tile reads at Regular, Large and Tall alike.
 */
export const TileWidget: React.FC<WidgetProps> = memo(({
  accessory,
  onToggle,
  onSlider,
  disabled,
  compact,
  expanded,
  onExpandToggle,
  iconStyle,
  editMode,
  editModeType,
  isHiddenUi,
  homeName,
  disableTooltip,
  onHide,
  isHidden,
  showHiddenItems,
  locationSubtitle,
  size,
  sizeOptions,
  onSizeChange,
  onSizeCapability,
}) => {
  const home = useHomeTiles();
  // The tile as it is now: the stand-in carries the one it was made from.
  const tile = home.tiles.find((entry) => entry.id === accessory.id) ?? tileOf(accessory);

  // Said once: the answer never changes, and the callback is new every render.
  const report = useRef(onSizeCapability);
  report.current = onSizeCapability;
  useEffect(() => { report.current?.(ANY_SIZE); }, []);

  const showHero = !compact;
  const preview = useCameraTileExpansion({ previewAvailable: showHero, compact, expanded, onExpandToggle });
  const viewport = useOverlayViewport(preview.expanded);
  const shortScreen = preview.expanded && prefersImmersiveCamera(viewport);
  const edit = home.edit;

  return (
    <CameraTileFrame preview={preview} fill={!!size && size !== 'regular'}>
      <WidgetCard
        title={tile?.name ?? accessory.name}
        // The card says where else it is; the open view says where it is.
        subtitle={preview.expanded ? accessory.roomName : tile?.appleHome ? 'In Apple Home' : undefined}
        icon={<LayoutDashboard className="h-4 w-4" />}
        serviceType="camera"
        iconStyle={iconStyle}
        isOn={false}
        isReachable
        accessory={accessory}
        collapsedPreview={tile ? <TileCardPicture tile={tile} accessories={home.accessories} /> : undefined}
        size={size}
        sizeOptions={sizeOptions}
        onSizeChange={onSizeChange}
        compact={compact}
        expanded={preview.expanded}
        headerAction={showHero && preview.expanded ? <CameraCloseButton onImage /> : undefined}
        onExpandToggle={preview.onExpandToggle}
        heroShape="block"
        heroStack
        heroImmersive={preview.expanded}
        hero={showHero && tile ? <TileOpened tile={tile} accessories={home.accessories} expanded={preview.expanded} /> : undefined}
        childrenVisible={preview.expanded && !shortScreen}
        onEdit={tile && edit ? () => edit(tile) : undefined}
        editLabel="Edit Tile"
        // Offered to whoever may change the tile; the card shows it only where there is an Agent.
        agentAction={tile && edit ? { label: 'Change with Agent', launch: changeTileWithAgent(tile) } : undefined}
        editMode={editMode}
        editModeType={editModeType}
        isHiddenUi={isHiddenUi}
        homeName={homeName}
        disableTooltip={disableTooltip}
        onHide={onHide}
        hideLabel={isHidden ? 'Unhide Tile' : 'Hide Tile'}
        isHidden={isHidden}
        showHiddenItems={showHiddenItems}
        locationSubtitle={locationSubtitle}
      >
        {showHero && preview.expanded && !shortScreen && accessory.roomId && (
          <CameraRoomRows camera={accessory} onToggle={onToggle} onSlider={onSlider} disabled={disabled} />
        )}
      </WidgetCard>
    </CameraTileFrame>
  );
});
