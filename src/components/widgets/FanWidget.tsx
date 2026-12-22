import React, { memo, useState } from 'react';
import { intensityFrom } from '@/lib/widget-tint';
import { Fan, RotateCcw, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WidgetCard } from './WidgetCard';
import { SliderControl, ColoredSwitch, VerticalSlider, levelReading } from './shared';
import { ModesOnCard } from './shared/AppleModeMenu';
import { WidgetProps, getCharacteristic } from './types';

export const FanWidget: React.FC<WidgetProps> = memo(({
  accessory,
  onToggle,
  onSlider,
  getEffectiveValue,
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
  const powerChar = getCharacteristic(accessory, 'on') || getCharacteristic(accessory, 'power_state') || getCharacteristic(accessory, 'active');
  const speedChar = getCharacteristic(accessory, 'rotation_speed');
  const directionChar = getCharacteristic(accessory, 'rotation_direction');

  const powerValue = powerChar ? getEffectiveValue(accessory.id, powerChar.type, powerChar.value) : false;
  const isOn = powerValue === true || powerValue === 1;
  const speed = speedChar ? getEffectiveValue(accessory.id, 'rotation_speed', speedChar.value) : null;
  // A single-speed fan has no rotation_speed, so this is null and the tile
  // paints at full strength when it is running.
  const intensity = intensityFrom(
    speed,
    speedChar?.characteristic?.minValue,
    speedChar?.characteristic?.maxValue,
  );
  const direction = directionChar ? getEffectiveValue(accessory.id, 'rotation_direction', directionChar.value) : 0;

  const hasControls = speedChar?.isWritable;

  // On or off: an off fan's bar is empty, and dragging it up starts the fan at
  // that speed — the chosen panel always has its one tall control.
  const showHero = expanded && !compact && !!speedChar?.isWritable;
  const [dragSpeed, setDragSpeed] = useState<number | null>(null);
  const setSpeed = (v: number) => {
    if (!isOn && v > 0 && powerChar) onToggle(accessory.id, powerChar.type, false);
    onSlider(accessory.id, 'rotation_speed', v);
  };

  return (
    <WidgetCard
      hero={showHero ? (
        <div className="h-[260px] w-[128px]">
          <VerticalSlider
            bare
            value={isOn ? (speed ?? 0) : 0}
            min={speedChar.characteristic?.minValue ?? 0}
            max={speedChar.characteristic?.maxValue ?? 100}
            step={speedChar.characteristic?.stepValue ?? 10}
            onCommit={setSpeed}
            onDragChange={setDragSpeed}
            disabled={!accessory.isReachable}
            icon={Fan}
            label="Fan Speed"
            fillClassName="bg-sky-400/80"
            trackClassName="bg-black/10"
            className="h-full text-slate-900"
          />
        </div>
      ) : undefined}
      title={accessory.name}
      subtitle={isOn ? (speed !== null ? `${Math.round(speed)}% speed` : 'On') : 'Off'}
      reading={levelReading(isOn, speed)}
      panel="tall"
      panelReading={dragSpeed !== null ? levelReading(dragSpeed > 0, dragSpeed) : undefined}
      icon={<Fan className={`h-4 w-4 ${isOn ? 'animate-spin' : ''}`} style={{ animationDuration: speed ? `${2000 / (speed / 50)}ms` : '2s' }} />}
      isOn={isOn}
      intensity={intensity}
      isReachable={accessory.isReachable}
      accessory={accessory}
      compact={compact}
      expanded={expanded}
      onExpandToggle={onExpandToggle}
      onDebug={onDebug}

      serviceType="fan"
      iconStyle={iconStyle}
      childrenVisible={isOn && hasControls && accessory.isReachable}
      
      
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
        powerChar && (
          <ColoredSwitch
            checked={isOn}
            onCheckedChange={() => onToggle(accessory.id, powerChar.type, isOn)}
            disabled={!accessory.isReachable}
          />
        )
      }
    >
      {hasControls && (
        <div className={compact ? "space-y-1.5" : "space-y-4"}>
          {/* The hero bar already is the speed control. */}
          {!showHero && (
            <SliderControl
              label="Fan Speed"
              value={speed ?? 0}
              min={speedChar.characteristic?.minValue ?? 0}
              max={speedChar.characteristic?.maxValue ?? 100}
              step={speedChar.characteristic?.stepValue ?? 10}
              unit="%"
              onCommit={(v) => onSlider(accessory.id, 'rotation_speed', v)}
              compact={compact}
            />
          )}

          {!compact && directionChar?.isWritable && (
            <ModesOnCard disabled={!accessory.isReachable} modes={([[0, 'Forward'], [1, 'Reverse']] as const).map(([mode, label]) => ({
              key: label, label, isSelected: direction === mode, onClick: () => onSlider(accessory.id, 'rotation_direction', mode),
            }))}>
            <div className="flex gap-2">
              <Button
                variant={direction === 0 ? 'default' : 'outline'}
                size={expanded ? 'lg' : 'sm'}
                className="flex-1"
                onClick={() => onSlider(accessory.id, 'rotation_direction', 0)}
                disabled={!accessory.isReachable}
              >
                <RotateCw className={expanded ? 'h-4 w-4 mr-1.5' : 'h-3 w-3 mr-1'} />
                Forward
              </Button>
              <Button
                variant={direction === 1 ? 'default' : 'outline'}
                size={expanded ? 'lg' : 'sm'}
                className="flex-1"
                onClick={() => onSlider(accessory.id, 'rotation_direction', 1)}
                disabled={!accessory.isReachable}
              >
                <RotateCcw className={expanded ? 'h-4 w-4 mr-1.5' : 'h-3 w-3 mr-1'} />
                Reverse
              </Button>
            </div>
            </ModesOnCard>
          )}
        </div>
      )}
    </WidgetCard>
  );
});
