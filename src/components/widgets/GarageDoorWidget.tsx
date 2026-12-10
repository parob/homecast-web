import React, { memo } from 'react';
import { Warehouse, ChevronUp, ChevronDown } from 'lucide-react';
import { CircleControl } from './shared';
import { Button } from '@/components/ui/button';
import { WidgetCard } from './WidgetCard';
import { WidgetProps, getCharacteristic } from './types';
import { coveringState } from './shared/coveringStatus';
import { openingReading } from './shared/TileReading';
import { useTransit } from '@/hooks/useTransit';


export const GarageDoorWidget: React.FC<WidgetProps> = memo(({
  accessory,
  onSlider,
  expanded,
  getEffectiveValue,
  compact,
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
  const positionStateChar = getCharacteristic(accessory, 'position_state');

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
    positionState: positionStateChar?.value === null || positionStateChar?.value === undefined ? null : Number(positionStateChar.value),
    usesStandardLogic: true,
    transit,
  });
  const isMoving = motion.moving;
  const movingWord = motion.opening ? 'Opening' : 'Closing';
  const isOpen = currentPosition > 0;
  const isFullyOpen = currentPosition >= 100;
  const isFullyClosed = currentPosition <= 0;

  const showHero = !!expanded && !compact;

  return (
    <WidgetCard
      heroShape="block"
      expanded={expanded}
      hero={showHero ? (
        <CircleControl
          icon={Warehouse}
          isActive={isOpen}
          label={isMoving ? movingWord : isFullyOpen ? 'Open' : isFullyClosed ? 'Closed' : `${Math.round(currentPosition)}% open`}
          // One press does the opposite of where the door is, the way a remote
          // does — a door part-way open closes.
          onPress={() => onSlider(accessory.id, 'target_position', isOpen ? 0 : 100)}
          disabled={!accessory.isReachable}
          activeClassName="bg-amber-500 text-white"
        />
      ) : undefined}
      title={accessory.name}
      // The ring turns for as long as it is on its way, as a blind's does.
      busy={isMoving}
      // Open is amber: a garage left open is the thing you check this tile for.
      reading={isMoving ? openingReading(motion)
        : isFullyClosed ? { value: 'Closed' }
        : isFullyOpen ? { value: 'Open', alert: 'warn' }
        : { value: `${Math.round(currentPosition)}%`, detail: 'open', alert: 'warn' }}
      subtitle={
        <span className="flex items-center gap-1">
          <span>{isFullyOpen ? 'Open' : isFullyClosed ? 'Closed' : `${currentPosition}% open`}</span>
          {isMoving && (
            <>
              <span className="mx-0.5">·</span>
              <span className="text-primary animate-pulse">{movingWord}</span>
            </>
          )}
        </span>
      }
      icon={<Warehouse className="h-4 w-4" />}
      isOn={isOpen}
      isReachable={accessory.isReachable}
      accessory={accessory}
      compact={compact}
      onExpandToggle={onExpandToggle}
      onDebug={onDebug}
      
      serviceType="garage_door"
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
    >
      {targetPositionChar?.isWritable && (
        <div className="space-y-4">
          {/* Visual garage door indicator */}
          <div className="relative h-24 bg-muted rounded-lg overflow-hidden border-4 border-muted-foreground/20">
            {/* Door panels */}
            <div className="absolute inset-x-2 top-2 bottom-2 flex flex-col gap-1">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className={`flex-1 rounded-sm transition-all duration-500 ${
                    (100 - currentPosition) > (i * 25) ? 'bg-muted-foreground/30' : 'bg-transparent'
                  }`}
                />
              ))}
            </div>
            {/* Status overlay */}
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="text-lg font-bold bg-background/80 px-2 py-1 rounded">
                {isFullyOpen ? 'OPEN' : isFullyClosed ? 'CLOSED' : `${currentPosition}%`}
              </span>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex gap-2">
            <Button
              variant={isFullyClosed ? 'default' : 'outline'}
              size="sm"
              className="flex-1"
              onClick={() => onSlider(accessory.id, 'target_position', 0)}
              disabled={!accessory.isReachable || isFullyClosed}
            >
              <ChevronDown className="h-4 w-4 mr-1" />
              Close
            </Button>
            <Button
              variant={isFullyOpen ? 'default' : 'outline'}
              size="sm"
              className="flex-1"
              onClick={() => onSlider(accessory.id, 'target_position', 100)}
              disabled={!accessory.isReachable || isFullyOpen}
            >
              <ChevronUp className="h-4 w-4 mr-1" />
              Open
            </Button>
          </div>
        </div>
      )}
    </WidgetCard>
  );
});
