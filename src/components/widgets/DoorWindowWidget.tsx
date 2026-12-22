import React, { memo } from 'react';
import { DoorOpen, DoorClosed } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppTheme } from '@/contexts/ThemeContext';
import { WidgetCard } from './WidgetCard';
import { SliderControl, ValueReadout, VerticalSlider } from './shared';
import { WidgetProps, getCharacteristic } from './types';
import { coveringState } from './shared/coveringStatus';
import { openingReading } from './shared/TileReading';
import { useTransit } from '@/hooks/useTransit';

interface DoorWindowWidgetProps extends WidgetProps {
  deviceType: 'door' | 'window';
}


export const DoorWindowWidget: React.FC<DoorWindowWidgetProps> = memo(({
  accessory,
  onSlider,
  getEffectiveValue,
  deviceType,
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
  const currentPositionChar = getCharacteristic(accessory, 'current_position');
  const targetPositionChar = getCharacteristic(accessory, 'target_position');

  const currentPosition = currentPositionChar?.value ?? 0;
  const targetPosition = targetPositionChar ? getEffectiveValue(accessory.id, 'target_position', targetPositionChar.value) : currentPosition;
  // Where it is, where it has been told to go and whether it is on its way —
  // worked out as a blind's is, from the one shared account of the move in
  // flight (lib/transit), so the tile and its open panel answer a press at
  // once and say the same thing.
  const transit = useTransit(accessory.id, 'target_position');
  const motion = coveringState({
    openness: Number(currentPosition) || 0,
    target: Number(targetPosition) || 0,
    usesStandardLogic: true,
    transit,
  });
  const isMoving = motion.moving;
  const movingWord = motion.opening ? 'Opening' : 'Closing';
  const isOpen = currentPosition > 0;
  const isFullyOpen = currentPosition >= 100;

  const Icon = isOpen ? DoorOpen : DoorClosed;
  // One that can be moved is a bar in the Home app, as a blind is.
  const appleHome = useAppTheme() === 'apple-home';
  const appleBar = appleHome && !!expanded && !compact && !!targetPositionChar?.isWritable;

  return (
    <WidgetCard
      heroShape="block"
      expanded={expanded}
      hero={appleBar ? (
        <div className="h-[260px] w-[128px]">
          <VerticalSlider
            value={Number(targetPosition) || 0}
            min={targetPositionChar.characteristic?.minValue ?? 0}
            max={targetPositionChar.characteristic?.maxValue ?? 100}
            step={targetPositionChar.characteristic?.stepValue ?? 5}
            onCommit={(v) => onSlider(accessory.id, 'target_position', v)}
            disabled={!accessory.isReachable}
            icon={Icon}
            label="Position"
            className="h-full"
          />
        </div>
      ) : expanded && !compact ? (
        <ValueReadout
          value={isFullyOpen ? 'Open' : isOpen ? `${Math.round(currentPosition)}` : 'Closed'}
          unit={!isFullyOpen && isOpen ? '%' : undefined}
          label={isMoving ? movingWord : deviceType === 'window' ? 'Window' : 'Door'}
          icon={<Icon />}
          tone={isOpen ? 'warning' : 'normal'}
        />
      ) : undefined}
      title={accessory.name}
      // The ring turns for as long as it is on its way, as a blind's does.
      busy={isMoving}
      reading={isMoving ? openingReading(motion)
        : isFullyOpen ? { value: 'Open' }
        : isOpen ? { value: `${Math.round(currentPosition)}%`, detail: 'open' }
        : { value: 'Closed' }}
      subtitle={
        <span className="flex items-center gap-1">
          <span>{isFullyOpen ? 'Open' : currentPosition === 0 ? 'Closed' : `${currentPosition}% open`}</span>
          {isMoving && (
            <>
              <span className="mx-0.5">·</span>
              <span className="text-primary">{movingWord}</span>
            </>
          )}
        </span>
      }
      icon={<Icon className="h-4 w-4" />}
      serviceType={deviceType}
      iconStyle={iconStyle}
      isOn={isOpen}
      isReachable={accessory.isReachable}
      accessory={accessory}
      compact={compact}
      onExpandToggle={onExpandToggle}
      onDebug={onDebug}
      
      
      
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
    >
      {targetPositionChar?.isWritable && !appleBar && (
        <div className="space-y-4">
          <SliderControl
            label="Position"
            value={targetPosition}
            min={targetPositionChar.characteristic?.minValue ?? 0}
            max={targetPositionChar.characteristic?.maxValue ?? 100}
            step={targetPositionChar.characteristic?.stepValue ?? 5}
            unit="%"
            onCommit={(v) => onSlider(accessory.id, 'target_position', v)}
          />

          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={() => onSlider(accessory.id, 'target_position', 0)}
              disabled={!accessory.isReachable}
            >
              <DoorClosed className="h-3 w-3 mr-1" />
              Close
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={() => onSlider(accessory.id, 'target_position', 100)}
              disabled={!accessory.isReachable}
            >
              <DoorOpen className="h-3 w-3 mr-1" />
              Open
            </Button>
          </div>
        </div>
      )}
    </WidgetCard>
  );
});
