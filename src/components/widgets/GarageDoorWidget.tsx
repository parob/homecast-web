import React, { memo } from 'react';
import { Warehouse, ChevronUp, ChevronDown } from 'lucide-react';
import { CircleControl } from './shared';
import { Button } from '@/components/ui/button';
import { useAppTheme } from '@/contexts/ThemeContext';
import { WidgetCard } from './WidgetCard';
import { WidgetProps } from './types';
import { GARAGE_WORDS, garageStateOf } from './shared/garageState';
import type { TileReading } from './shared/TileReading';
import { useTransit } from '@/hooks/useTransit';


export const GarageDoorWidget: React.FC<WidgetProps> = memo(({
  accessory,
  onSlider,
  expanded,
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
  // Subscribed for the re-render; garageStateOf reads the move itself.
  useTransit(accessory.id, 'target_door_state');
  useTransit(accessory.id, 'target_position');
  const { state, openness, control } = garageStateOf(accessory);

  const word = GARAGE_WORDS[state];
  const isMoving = state === 'opening' || state === 'closing';
  const isClosed = state === 'closed';
  const isUnknown = state === 'unknown';
  const partOpen = openness !== null && openness > 0 && openness < 100 ? `${Math.round(openness)}% open` : null;
  // Open, moving or stopped part-way: not shut, which is what this tile is for.
  const isOpen = !isClosed && !isUnknown;
  /** How much of the opening the door covers. Half, for one between the two that does not say. */
  const doorDown = openness !== null ? 100 - openness : isClosed ? 100 : state === 'open' ? 0 : 50;
  const canControl = !!control && accessory.isReachable;
  // Where it is going or has got to. Pressing that button again asks for nothing.
  const isOpenDone = state === 'opening' || (state === 'open' && !partOpen);
  const isCloseDone = state === 'closing' || isClosed;

  const move = (to: 'open' | 'close') => { if (control) onSlider(accessory.id, control.type, control[to]); };

  const reading: TileReading = isMoving ? { value: `${word}…`, detail: partOpen ?? undefined }
    : isUnknown || isClosed ? { value: word }
    : { value: partOpen ? `${Math.round(openness!)}%` : word, detail: partOpen ? 'open' : undefined, alert: 'warn' };

  const appleHome = useAppTheme() === 'apple-home';
  const showHero = !!expanded && !compact;

  return (
    <WidgetCard
      heroShape="block"
      expanded={expanded}
      hero={showHero ? (
        <CircleControl
          icon={Warehouse}
          isActive={isOpen}
          label={!isMoving && partOpen ? partOpen : word}
          // One press does the opposite of where the door is or is going, the
          // way a remote does: a door part-way open closes. Nothing is the
          // opposite of unknown; the two buttons below still say what they do.
          onPress={() => move(isClosed || state === 'closing' ? 'open' : 'close')}
          disabled={!canControl || isUnknown}
          activeClassName="bg-amber-500 text-white"
        />
      ) : undefined}
      title={accessory.name}
      // The ring turns for as long as it is on its way, as a blind's does.
      busy={isMoving}
      // Open is amber: a garage left open is the thing you check this tile for.
      reading={reading}
      subtitle={
        <span className="flex items-center gap-1">
          {(!isMoving || partOpen) && <span>{partOpen ?? word}</span>}
          {isMoving && partOpen && <span className="mx-0.5">·</span>}
          {isMoving && <span className="text-primary animate-pulse">{word}</span>}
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
      {!control && (
        <p className="text-xs text-muted-foreground" data-testid="garage-read-only">
          This door can be seen here but not controlled.
        </p>
      )}
      {/* The slab is the whole control there, unless one press can't say it. */}
      {control && !(appleHome && showHero && !isUnknown && !partOpen) && (
        <div className="space-y-4">
          {/* Visual garage door indicator */}
          <div className="relative h-24 bg-muted rounded-lg overflow-hidden border-4 border-muted-foreground/20">
            {/* Door panels */}
            <div className="absolute inset-x-2 top-2 bottom-2 flex flex-col gap-1">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className={`flex-1 rounded-sm transition-all duration-500 ${
                    !isUnknown && doorDown > i * 25 ? 'bg-muted-foreground/30' : 'bg-transparent'
                  }`}
                />
              ))}
            </div>
            {/* Status overlay */}
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="text-lg font-bold bg-background/80 px-2 py-1 rounded">
                {(partOpen ?? word).toUpperCase()}
              </span>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex gap-2">
            <Button
              variant={isClosed ? 'default' : 'outline'}
              size="sm"
              className="min-w-0 flex-1 gap-1 px-2"
              onClick={() => move('close')}
              disabled={!canControl || isCloseDone}
            >
              <ChevronDown className="h-4 w-4 shrink-0" />
              Close
            </Button>
            <Button
              variant={state === 'open' && !partOpen ? 'default' : 'outline'}
              size="sm"
              className="min-w-0 flex-1 gap-1 px-2"
              onClick={() => move('open')}
              disabled={!canControl || isOpenDone}
            >
              <ChevronUp className="h-4 w-4 shrink-0" />
              Open
            </Button>
          </div>
        </div>
      )}
    </WidgetCard>
  );
});
