import { AppleToggle } from './shared/AppleToggle';
import { useAppTheme } from '@/contexts/ThemeContext';
import React, { memo } from 'react';
import { Lock, LockOpen, AlertTriangle } from 'lucide-react';
import { WidgetCard } from './WidgetCard';
import { TallSlide, withLowBattery, type TileReading } from './shared';
import { WidgetProps, getCharacteristic, hasServiceType } from './types';
import { getIconColor, type IconColor } from './iconColors';
import { useTileTone } from './useTileTone';
import { lockStateOf, lockText } from './shared/lockState';
import { useTransit } from '@/hooks/useTransit';
import { cn } from '@/lib/utils';

/**
 * A lock that is not locked: the circle goes amber, the one colour the
 * dashboard keeps for something that needs you. Everything but the circle's
 * resting colours stays the lock's own, so the tile under it does not change.
 */
const LOCK_NEEDS_YOU: IconColor = {
  ...getIconColor('lock'),
  bgOff: 'bg-amber-300',
  textOff: 'text-amber-900',
};

export const LockWidget: React.FC<WidgetProps> = memo(({
  accessory,
  onToggle,
  compact,
  expanded,
  onExpandToggle,
  onDebug,
  
  iconStyle,
  
  
  editMode,
  editModeType,
  isHiddenUi,
  homeName,
  disableTooltip,
  onRemove,
  removeLabel,
  onHide,
  hideLabel,
  isHidden,
  showHiddenItems,
  onShare,
  locationSubtitle,
}) => {
  const targetStateChar = getCharacteristic(accessory, 'lock_target_state');

  // Battery info
  const batteryLevelChar = getCharacteristic(accessory, 'battery_level');
  const lowBatteryChar = getCharacteristic(accessory, 'status_low_battery');
  const batteryLevel = batteryLevelChar?.value !== null && batteryLevelChar?.value !== undefined
    ? Number(batteryLevelChar.value) : null;
  const isLowBattery = lowBatteryChar?.value === true || lowBatteryChar?.value === 'true' ||
                       lowBatteryChar?.value === 1 || lowBatteryChar?.value === '1';
  const hasBattery = hasServiceType(accessory, 'battery') || batteryLevelChar !== null || lowBatteryChar !== null;

  // The change this lock is making, if any — one account shared by every
  // surface that shows it (lib/transit). Subscribed here so the tile and its
  // open panel, which are two of this component, turn together.
  useTransit(accessory.id, 'lock_target_state');
  const lock = lockStateOf(accessory);
  const isLocked = lock.locked;
  const isJammed = lock.jammed;
  const isPending = lock.changing !== null;
  const hasControls = targetStateChar?.isWritable;

  // The same tone the tile is painted with, so the amber words take the ink
  // that reads on it — see useTileTone for why widgets must not re-derive it.
  const { onDark } = useTileTone({ colors: getIconColor('lock'), iconStyle, isOn: false });

  const handleToggle = () => {
    onToggle(accessory.id, 'lock_target_state', isLocked);
  };

  // Anything but locked needs you, and says so in amber. `data-status-badge`
  // is what keeps the tile's ink from repainting these spans its grey.
  const needsYou = !isLocked;
  const amber = onDark ? 'text-amber-300' : 'text-amber-700';
  const lowBattery = isLowBattery || (batteryLevel !== null && batteryLevel < 20);
  const stateText = lockText({ ...lock, jammed: false });
  const subtitle = (
    <span className="flex items-center gap-1">
      {isJammed ? (
        <span data-status-badge className={cn('flex items-center gap-1', amber)}>
          <AlertTriangle className="h-3 w-3" />
          Jammed
        </span>
      ) : (
        <span data-status-badge={needsYou && !isPending ? '' : undefined} className={needsYou && !isPending ? amber : undefined}>{stateText}</span>
      )}
      {/* The battery used to sit beside the switch at every level. Only a low
          one is news; the level itself is in the expanded panel. */}
      {hasBattery && lowBattery && (
        <span data-status-badge className={amber}>· Battery low</span>
      )}
    </span>
  );

  // The same words, as the tile's reading. Pending is not amber: the change is
  // on its way, and amber would say it had been left that way.
  const reading: TileReading = withLowBattery(
    isJammed ? { value: 'Jammed', alert: 'warn' }
      : { value: stateText, alert: needsYou && !isPending ? 'warn' : undefined },
    hasBattery && lowBattery,
  );

  // Jammed is a real state, not a spinner — offering the button anyway would
  // pretend the lock is fine.
  const showHero = !!expanded && !compact && !!hasControls;
  const appleHome = useAppTheme() === 'apple-home';

  return (
    <WidgetCard
      heroShape="block"
      hero={showHero && appleHome ? (
        // At the foot when locked, at the top when it is not.
        <AppleToggle state={isLocked ? 'off' : 'on'} onChange={handleToggle} disabled={!accessory.isReachable || isPending} busy={isPending}
          label={`${accessory.name} unlocked`} type={isLocked ? 'lock' : 'lock_open'} />
      ) : showHero ? (
        // Slid, not tapped: the panel's one tall control, and a lock is the
        // one thing in a home you should not change by brushing it. The thumb
        // shows what the slide will do — an open shackle to unlock.
        <TallSlide
          label={`${isLocked ? 'Unlock' : 'Lock'} ${accessory.name}`}
          hint={<>Slide up to<br />{isLocked ? 'unlock' : 'lock'}</>}
          workingLabel={isLocked ? 'Unlocking…' : 'Locking…'}
          working={isPending}
          onAct={handleToggle}
          disabled={!accessory.isReachable}
          Icon={isLocked ? LockOpen : Lock}
        />
      ) : undefined}
      expanded={expanded}
      title={accessory.name}
      reading={reading}
      panel="tall"
      subtitle={subtitle}
      icon={isLocked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
      // Never lit. Lit means something is on, and a locked door is not "on" —
      // it is the state that needs nothing. Unlocked is told by the amber
      // circle and words instead.
      isOn={false}
      colorOverride={needsYou ? LOCK_NEEDS_YOU : undefined}
      iconNeedsYou={needsYou && accessory.isReachable}
      isReachable={accessory.isReachable}
      accessory={accessory}
      compact={compact}
      onExpandToggle={onExpandToggle}
      onDebug={onDebug}
      
      serviceType="lock"
      iconStyle={iconStyle}
      
      
      editMode={editMode}
      editModeType={editModeType}
      isHiddenUi={isHiddenUi}
      homeName={homeName}
      disableTooltip={disableTooltip}
      onRemove={onRemove}
      removeLabel={removeLabel}
      onHide={onHide}
      hideLabel={hideLabel}
      isHidden={isHidden}
      showHiddenItems={showHiddenItems}
      onShare={onShare}
      locationSubtitle={locationSubtitle}
      headerAction={
        hasControls && !showHero && (
          // Not a switch: a switch on a lock asks you to work out which end
          // is locked. The button says what pressing it will do.
          <button
            type="button"
            // The tile's own press opens it; this press only locks.
            onClick={(e) => { e.stopPropagation(); handleToggle(); }}
            disabled={!accessory.isReachable || isPending}
            aria-label={`${isLocked ? 'Unlock' : 'Lock'} ${accessory.name}`}
            className={cn(
              'h-7 rounded-full px-3 text-xs font-semibold transition-colors disabled:opacity-50',
              onDark ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-black/[0.07] text-foreground hover:bg-black/[0.12]',
            )}
          >
            {isLocked ? 'Unlock' : 'Lock'}
          </button>
        )
      }
    >
      {/* The battery's level, under the slide: a lock is the accessory whose
          battery running out matters most, and the tile only says so once it
          is low. A <p>, so the tile's ink reaches it (homecast-cloud#167). */}
      {showHero && hasBattery && batteryLevel !== null && (
        <p className="text-center text-[13px]">Battery {Math.round(batteryLevel)}%</p>
      )}
    </WidgetCard>
  );
});
