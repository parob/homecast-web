import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { BackgroundContext } from '@/contexts/BackgroundContext';
import { ExpandedOverlay } from '@/components/shared/ExpandedOverlay';
import { AccessoryWidget } from './AccessoryWidget';
import { WidgetCard, WidgetInteractionContext } from './WidgetCard';
import { PowerSegments } from '@/components/ui/power-segments';
import { getAccessoryIcon } from '@/components/AccessoryPicker';
import { accessoryRowControl } from '@/components/actions/catalog';
import { useRoomRows, type RoomRow } from '@/contexts/HomeAccessoriesContext';
import { groupKey } from '@/lib/pending-writes';
import { blindsOf, blindsWrites } from '@/lib/scene-kind';
import { getDisplayName, type HomeKitAccessory } from '@/lib/graphql/types';
import { getIconColor } from './iconColors';
import { getAccessoryDisplayName, getPrimaryServiceType, type WidgetProps } from './types';
import { powerCountDescription, triState } from './shared/powerState';
import { getLuminance } from '@/lib/colorUtils';
import { cn } from '@/lib/utils';

type CameraControls = Pick<WidgetProps, 'onToggle' | 'onSlider' | 'onSetValue' | 'getEffectiveValue' | 'disabled' | 'iconStyle'>;

const panelRgb = [34, 36, 40] as const;
const cameraBackground = { hasBackground: true, isDarkBackground: true, panelRgb, effectiveLuminance: getLuminance(...panelRgb) };
// The width of the camera panel, not the viewport, determines how many fit.
// At the 300px minimum, two 130px tiles still fit inside the panel padding.
const GRID = 'grid items-start gap-[10px] grid-cols-[repeat(auto-fill,minmax(min(100%,max(130px,calc(25%_-_8px))),1fr))]';

function NearbyAccessory({ accessory, controls }: { accessory: HomeKitAccessory; controls: CameraControls }) {
  const [expanded, setExpanded] = useState(false);
  const inactive = controls.disabled || !accessory.isReachable;
  // Fieldset also disables keyboard activation. Guard the writers because
  // an expanded widget is rendered in a portal outside the fieldset.
  const props: WidgetProps = {
    accessory, getEffectiveValue: controls.getEffectiveValue, disabled: inactive, iconStyle: controls.iconStyle,
    onToggle: (id, type, current) => {
      if (inactive) return;
      // Keep the camera's numeric lock target contract.
      if (type === 'lock_target_state') controls.onSlider(id, type, current ? 0 : 1);
      else controls.onToggle(id, type, current);
    },
    onSlider: (id, type, value) => { if (!inactive) controls.onSlider(id, type, value); },
    onSetValue: inactive ? undefined : controls.onSetValue,
  };
  return (
    <fieldset
      data-camera-room-row
      data-expandable-widget
      className="relative min-w-0"
      aria-label={getAccessoryDisplayName(accessory)}
      disabled={inactive}
    >
      <AccessoryWidget {...props} compact disableTooltip onExpandToggle={() => !inactive && setExpanded(true)} />
      <ExpandedOverlay isExpanded={expanded && !inactive} onClose={() => setExpanded(false)}>
        <AccessoryWidget {...props} expanded onFinishEditing={() => setExpanded(false)} />
      </ExpandedOverlay>
    </fieldset>
  );
}

/**
 * A group, as its tile is: its name, how many are on, and its own Off | On,
 * which switches the whole group in one request. Opening it lists its members
 * in this room, each with its own control — the porch light alone, without the
 * rest of the group.
 */
function GroupRow({ row, roomName, homeId, open, onOpen, controls, onGroupToggle }: {
  row: Extract<RoomRow, { kind: 'group' }>;
  roomName?: string | null;
  homeId?: string | null;
  open: boolean;
  onOpen: () => void;
  controls: CameraControls;
  onGroupToggle?: (groupId: string, next: boolean, homeId?: string) => void;
}) {
  const { group, members, everyMember } = row;
  const { disabled, onSlider, iconStyle } = controls;
  const name = getDisplayName(group.name, roomName ?? undefined);
  const reachable = everyMember.some(a => a.isReachable);

  const powered = everyMember
    .map(a => accessoryRowControl(a))
    .filter((c): c is Extract<NonNullable<ReturnType<typeof accessoryRowControl>>, { kind: 'power' }> => c?.kind === 'power');
  const on = powered.filter(c => c.on).length;
  const power = triState(on, powered.length);

  const blinds = everyMember.filter(a => getPrimaryServiceType(a) === 'window_covering');
  const blindsReading = blinds.length > 0 ? blindsOf(blinds, a => a.name) : null;
  const allClosed = !!blindsReading && blindsReading.closed === blindsReading.total;

  const state = powered.length > 0
    ? (power === 'mixed' ? powerCountDescription(on, powered.length) : power === 'on' ? 'On' : 'Off')
    : blindsReading
      ? (allClosed ? 'Closed' : blindsReading.closed === 0 ? 'Open' : `${blindsReading.closed} of ${blindsReading.total} closed`)
      : `${everyMember.length} ${everyMember.length === 1 ? 'accessory' : 'accessories'}`;

  const colors = getIconColor(getPrimaryServiceType(members[0]));
  const command = powered.length > 0 && onGroupToggle ? (
    <PowerSegments
      state={power}
      onCheckedChange={(next) => onGroupToggle(group.id, next, group.homeId ?? homeId ?? undefined)}
      pendingKey={groupKey(group.id)}
      disabled={disabled || !reachable}
      label={name}
      description={power === 'mixed' ? powerCountDescription(on, powered.length) : undefined}
      checkedColorClass={colors.switchBg}
    />
  ) : blindsReading ? (
    <button
      type="button"
      disabled={disabled || !reachable}
      // Each blind in its own direction: most hardware counts 0 as open.
      onClick={(e) => {
        e.stopPropagation();
        for (const w of blindsWrites(blinds, allClosed ? 100 : 0)) onSlider(w.accessoryId, w.characteristicType, Number(w.value));
      }}
      aria-label={`${allClosed ? 'Open' : 'Close'} ${name}`}
      className="tile-ink h-8 rounded-full bg-white/15 px-3 text-xs font-semibold disabled:opacity-50"
    >
      {allClosed ? 'Open' : 'Close'}
    </button>
  ) : null;
  const disclosure = {
    'aria-expanded': open,
    'aria-label': `${name}, ${state}`,
    onClick: (event: React.MouseEvent) => { event.stopPropagation(); onOpen(); },
  };
  const memberWidgets = open && (
    <div className={cn(GRID, 'col-span-full max-h-56 overflow-y-auto rounded-xl bg-white/5 p-2')}>
      {members.map(accessory => (
        <NearbyAccessory key={accessory.id} accessory={accessory} controls={controls} />
      ))}
    </div>
  );

  // A normal group overlay would include members from other rooms. Keep this
  // disclosure room-scoped while the group's command still covers every member.
  const Icon = getAccessoryIcon(members[0]);
  return (
    <div data-camera-room-group className="contents">
      <div data-camera-room-row className="min-w-0">
        <WidgetCard
          compact
          disableTooltip
          title={name}
          iconStyle={iconStyle}
          serviceType={getPrimaryServiceType(members[0])}
          isOn={power === 'on'}
          isReachable={reachable}
          reading={{ value: state }}
          onExpandToggle={onOpen}
          icon={(
            <button type="button" {...disclosure} className="flex h-8 w-8 items-center justify-center rounded-full focus-visible:ring-2">
              <Icon aria-hidden className="h-4 w-4" />
              <ChevronRight aria-hidden className={cn('h-3 w-3', open && 'rotate-90')} />
            </button>
          )}
          headerAction={command}
        />
      </div>
      {memberWidgets}
    </div>
  );
}

/**
 * Compact controls below an open camera, doorbell or Homecast tile.
 * Each group takes one place in the grid and reveals its room members.
 * All writes use the same handlers as the dashboard.
 */
export function CameraRoomRows({ camera, ...controls }: CameraControls & { camera: HomeKitAccessory }) {
  const interaction = React.useContext(WidgetInteractionContext);
  const { rows, onGroupToggle } = useRoomRows(camera, true);
  const shared = { ...controls, disabled: controls.disabled || interaction.disabled };
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  if (rows.length === 0) return null;
  const flip = (id: string) => setOpen(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const items = rows.map(row => row.kind === 'group' ? (
    <GroupRow
      key={`group-${row.group.id}`}
      row={row}
      roomName={camera.roomName}
      homeId={camera.homeId}
      open={open.has(row.group.id)}
      onOpen={() => flip(row.group.id)}
      controls={shared}
      onGroupToggle={onGroupToggle}
    />
  ) : (
    <NearbyAccessory key={row.accessory.id} accessory={row.accessory} controls={shared} />
  ));
  return (
    <div data-camera-room style={{ backgroundColor: `rgb(${panelRgb.join(',')})` }} className="flex flex-col gap-1.5 border-t border-white/10 p-3">
      {camera.roomName && (
        <div className="tile-ink-secondary px-1 pb-1 text-[11px] font-bold uppercase tracking-wider">{camera.roomName}</div>
      )}
      <BackgroundContext.Provider value={cameraBackground}>
        <div data-camera-room-grid className={cn(GRID, 'max-h-[min(48dvh,22rem)] overflow-y-auto overscroll-contain')}>{items}</div>
      </BackgroundContext.Provider>
    </div>
  );
}
