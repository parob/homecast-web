import React, { memo, useEffect, useMemo, useRef } from 'react';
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
import { tileOf } from '@/lib/apple-home/tile-rooms';
import { tileContent, TILE_HEIGHT, TILE_WIDTH, type TileContent } from '@/lib/apple-home/tile-render';
import { prefersImmersiveCamera } from '@/lib/camera-viewer';
import type { WidgetSizeCapability } from '@/lib/widget-sizes';

/** A tile is drawn for any shape, so it can take any size the grid has. */
const ANY_SIZE: WidgetSizeCapability = { large: true, tall: true };
const ASPECT = TILE_WIDTH / TILE_HEIGHT;
/** The widest an opened tile is drawn. */
const OPEN_WIDTH = 960;
/** The name and ⋯ and ✕ sit above the drawing on the open panel, on its own dark. */
const OPEN_BAND = 64;
/**
 * What the card's own words cover at its foot: the name and one line. The
 * drawing keeps clear of it, so nothing is drawn under them.
 */
const CARD_FOOT = 48;
const CARD_EDGE = 12;

/** The drawing as the whole card: what a camera's still is to a camera's card. */
function TileCardPicture({ content }: { content: TileContent }) {
  return (
    <div data-tile-card-picture className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl bg-[#0f1217]">
      <TilePicture
        content={content}
        view="card"
        inset={{ top: CARD_EDGE, right: CARD_EDGE, bottom: CARD_FOOT, left: CARD_EDGE }}
      />
    </div>
  );
}

/**
 * The drawing, opened: as wide as the panel, under the band the name sits on.
 * Sized like a camera's picture, so a phone held sideways gives it the screen.
 */
function TileOpened({ content, expanded }: { content: TileContent; expanded: boolean }) {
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
        <TilePicture content={content} view="card" inset={{ top: 8, right: 28, bottom: 28, left: 28 }} />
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
  const content = useMemo(
    () => (tile ? tileContent(tile, home.accessories) : { title: accessory.name, empty: 'No tile' }),
    [tile, home.accessories, accessory.name],
  );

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
        collapsedPreview={<TileCardPicture content={content} />}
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
        hero={showHero ? <TileOpened content={content} expanded={preview.expanded} /> : undefined}
        childrenVisible={preview.expanded && !shortScreen}
        onEdit={tile && edit ? () => edit(tile) : undefined}
        editLabel="Edit Tile"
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
