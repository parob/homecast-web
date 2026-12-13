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
import { accessoryKey, groupKey } from '@/lib/pending-writes';
import { blindsOf, blindsWrites } from '@/lib/scene-kind';
import { getDisplayName, type HomeKitAccessory } from '@/lib/graphql/types';
import { getIconColor } from './iconColors';
import { getAccessoryDisplayName, getCharacteristic, getPrimaryServiceType, type WidgetProps } from './types';
import { powerCountDescription, triState } from './shared/powerState';
import { cn } from '@/lib/utils';

type Toggle = (accessoryId: string, characteristicType: string, currentValue: boolean) => void;
type Slider = (accessoryId: string, characteristicType: string, value: number) => void;

type CameraControls = Pick<WidgetProps, 'onToggle' | 'onSlider' | 'onSetValue' | 'disabled' | 'iconStyle'> & {
  getEffectiveValue?: WidgetProps['getEffectiveValue'];
  compact?: boolean;
};

const cameraBackground = { hasBackground: true, isDarkBackground: true, effectiveLuminance: 0.005 };
// The width of the camera panel, not the viewport, determines how many fit.
// At the 300px minimum, two 130px tiles still fit inside the panel padding.
const GRID = 'grid items-start gap-[10px] grid-cols-[repeat(auto-fill,minmax(min(100%,max(130px,calc(25%_-_8px))),1fr))]';
const currentValue: WidgetProps['getEffectiveValue'] = (_id, _type, value) => value;

function NearbyAccessory({ accessory, controls }: { accessory: HomeKitAccessory; controls: CameraControls }) {
  const [expanded, setExpanded] = useState(false);
  const { compact, getEffectiveValue = currentValue, ...actions } = controls;
  if (!compact) return <AccessoryRow accessory={accessory} {...actions} />;

  const inactive = controls.disabled || !accessory.isReachable;
  // Fieldset also disables keyboard activation. Guard the writers because
  // an expanded widget is rendered in a portal outside the fieldset.
  const props: WidgetProps = {
    accessory, getEffectiveValue, disabled: inactive, iconStyle: actions.iconStyle,
    onToggle: (id, type, current) => {
      if (inactive) return;
      // Keep the camera's numeric lock target contract.
      if (type === 'lock_target_state') actions.onSlider(id, type, current ? 0 : 1);
      else actions.onToggle(id, type, current);
    },
    onSlider: (id, type, value) => { if (!inactive) actions.onSlider(id, type, value); },
    onSetValue: inactive ? undefined : actions.onSetValue,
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

/** "Locked", "80%", "Open": the row's state, in the words its tile uses. */
function stateOf(accessory: HomeKitAccessory): { text: string; alert?: boolean } {
  const type = getPrimaryServiceType(accessory);
  if (type === 'lock') {
    const locked = Number(getCharacteristic(accessory, 'lock_current_state')?.value) === 1;
    return locked ? { text: 'Locked' } : { text: 'Unlocked', alert: true };
  }
  const control = accessoryRowControl(accessory);
  if (type === 'window_covering') return { text: control?.kind === 'set' && control.label === 'Open' ? 'Closed' : 'Open' };
  if (control?.kind === 'power') {
    if (!control.on) return { text: 'Off' };
    const level = Number(getCharacteristic(accessory, 'brightness')?.value ?? getCharacteristic(accessory, 'rotation_speed')?.value);
    return { text: Number.isFinite(level) && level > 0 ? `${Math.round(level)}%` : 'On' };
  }
  return { text: '' };
}

const ROW = 'flex items-center justify-between gap-2.5 rounded-2xl bg-white/[0.07] px-2.5 py-2';
const SET_BUTTON = 'h-8 shrink-0 rounded-full bg-white/15 px-3.5 text-[12px] font-semibold text-white transition-colors hover:bg-white/25 active:scale-95 disabled:opacity-50';

function Glyph({ accessory, alert }: { accessory: HomeKitAccessory; alert?: boolean }) {
  const colors = getIconColor(getPrimaryServiceType(accessory));
  const Icon = getAccessoryIcon(accessory);
  return (
    <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', alert ? 'bg-amber-500 text-white' : cn(colors.bg, colors.text))}>
      <Icon className="h-4 w-4" aria-hidden="true" />
    </div>
  );
}

function Words({ name, state, alert, after }: { name: string; state?: string; alert?: boolean; after?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-1">
        <span className="tile-ink truncate text-[14px] font-semibold">{name}</span>
        {after}
      </div>
      {state && (
        <div className={cn('truncate text-[12px]', alert ? 'font-semibold text-[color:var(--tile-alert)]' : 'tile-ink-secondary')}>{state}</div>
      )}
    </div>
  );
}

function AccessoryRow({ accessory, onToggle, onSlider, disabled }: {
  accessory: HomeKitAccessory; onToggle: Toggle; onSlider: Slider; disabled?: boolean;
}) {
  const control = accessoryRowControl(accessory)!;
  const colors = getIconColor(getPrimaryServiceType(accessory));
  const name = getAccessoryDisplayName(accessory);
  const state = stateOf(accessory);
  return (
    <div data-camera-room-row className={ROW}>
      <div className="flex min-w-0 items-center gap-2.5">
        <Glyph accessory={accessory} alert={state.alert} />
        <Words name={name} state={state.text} alert={state.alert} />
      </div>
      {control.kind === 'power' ? (
        <PowerSegments
          state={control.on ? 'on' : 'off'}
          onCheckedChange={() => onToggle(accessory.id, control.characteristicType, control.on)}
          pendingKey={accessoryKey(accessory.id)}
          disabled={disabled || !accessory.isReachable}
          label={name}
          checkedColorClass={colors.switchBg}
        />
      ) : (
        <button
          type="button"
          disabled={disabled || !accessory.isReachable}
          onClick={(e) => { e.stopPropagation(); onSlider(accessory.id, control.characteristicType, Number(control.value)); }}
          aria-label={`${control.label} ${name}`}
          className={SET_BUTTON}
        >
          {control.label}
        </button>
      )}
    </div>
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
  const { compact, disabled, onSlider, iconStyle } = controls;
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
      className={compact ? 'tile-ink h-8 rounded-full bg-white/15 px-3 text-xs font-semibold disabled:opacity-50' : SET_BUTTON}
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
    <div className={compact ? cn(GRID, 'col-span-full max-h-56 overflow-y-auto rounded-xl bg-white/5 p-2') : 'ml-6 flex flex-col gap-1.5 border-l border-white/15 pl-2.5'}>
      {members.map(accessory => (
        <NearbyAccessory key={accessory.id} accessory={accessory} controls={controls} />
      ))}
    </div>
  );

  // A normal group overlay would include members from other rooms. Keep this
  // disclosure room-scoped while the group's command still covers every member.
  if (compact) {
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

  return (
    <div data-camera-room-group className="flex flex-col gap-1.5">
      <div data-camera-room-row className={ROW}>
        <button type="button" {...disclosure} className="-my-1 flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-white/60">
          <Glyph accessory={members[0]} />
          <Words name={name} state={state}
            after={<ChevronRight aria-hidden className={cn('tile-ink-secondary h-3.5 w-3.5 shrink-0 transition-transform duration-fast', open && 'rotate-90')} />}
          />
        </button>
        {command}
      </div>
      {memberWidgets}
    </div>
  );
}

/**
 * Under a camera's picture, the things in the same room, each with its own
 * control: who is at the door, and the lock and the porch light to answer
 * with, without closing the picture (Rob, 2026-12-04, camera view A).
 *
 * In the room's own shape: a group is one row, as it is one tile on the
 * dashboard, with its members inside it (Rob, 2026-12-06).
 *
 * Writes go through the widget's own writers — the dashboard's, so a row here
 * is the same write as the accessory's tile, optimistic and tracked alike; a
 * group's Off | On is the same request as the group's tile.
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
    <div data-camera-room className="flex flex-col gap-1.5 px-3 pb-3 pt-3">
      {camera.roomName && (
        <div className="tile-ink-secondary px-1 pb-1 text-[11px] font-bold uppercase tracking-wider">{camera.roomName}</div>
      )}
      {controls.compact ? (
        <BackgroundContext.Provider value={cameraBackground}>
          <div data-camera-room-grid className={cn(GRID, 'max-h-[min(48dvh,22rem)] overflow-y-auto overscroll-contain')}>{items}</div>
        </BackgroundContext.Provider>
      ) : items}
    </div>
  );
}
