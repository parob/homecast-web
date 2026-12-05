import React from 'react';
import { PowerSegments } from '@/components/ui/power-segments';
import { getAccessoryIcon } from '@/components/AccessoryPicker';
import { accessoryRowControl } from '@/components/actions/catalog';
import { useRoomAccessories } from '@/contexts/HomeAccessoriesContext';
import { accessoryKey } from '@/lib/pending-writes';
import type { HomeKitAccessory } from '@/lib/graphql/types';
import { getIconColor } from './iconColors';
import { getAccessoryDisplayName, getCharacteristic, getPrimaryServiceType } from './types';
import { cn } from '@/lib/utils';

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

/**
 * Under a camera's picture, the things in the same room, each with its own
 * control: who is at the door, and the lock and the porch light to answer
 * with, without closing the picture (Rob, 2026-12-04, camera view A).
 *
 * Writes go through the widget's own writers — the dashboard's, so a row here
 * is the same write as the accessory's tile, optimistic and tracked alike.
 */
export function CameraRoomRows({ camera, onToggle, onSlider, disabled }: {
  camera: HomeKitAccessory;
  onToggle: (accessoryId: string, characteristicType: string, currentValue: boolean) => void;
  onSlider: (accessoryId: string, characteristicType: string, value: number) => void;
  disabled?: boolean;
}) {
  const rows = useRoomAccessories(camera, true);
  if (rows.length === 0) return null;
  return (
    <div data-camera-room className="flex flex-col gap-1.5 px-3 pb-3 pt-3">
      {camera.roomName && (
        <div className="tile-ink-secondary px-1 pb-1 text-[11px] font-bold uppercase tracking-wider">{camera.roomName}</div>
      )}
      {rows.map(accessory => {
        const control = accessoryRowControl(accessory)!;
        const type = getPrimaryServiceType(accessory);
        const colors = getIconColor(type);
        const Icon = getAccessoryIcon(accessory);
        const name = getAccessoryDisplayName(accessory);
        const state = stateOf(accessory);
        return (
          <div key={accessory.id} data-camera-room-row className="flex items-center justify-between gap-2.5 rounded-2xl bg-white/[0.07] px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', state.alert ? 'bg-amber-500 text-white' : cn(colors.bg, colors.text))}>
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="tile-ink truncate text-[14px] font-semibold">{name}</div>
                {state.text && (
                  <div className={cn('truncate text-[12px]', state.alert ? 'font-semibold text-[color:var(--tile-alert)]' : 'tile-ink-secondary')}>{state.text}</div>
                )}
              </div>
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
                className="h-8 shrink-0 rounded-full bg-white/15 px-3.5 text-[12px] font-semibold text-white transition-colors hover:bg-white/25 active:scale-95 disabled:opacity-50"
              >
                {control.label}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
