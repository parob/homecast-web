import React, { memo } from 'react';
import { intensityFrom } from '@/lib/widget-tint';
import { Wind, Gauge, Filter } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useAppTheme } from '@/contexts/ThemeContext';
import { WidgetCard } from './WidgetCard';
import { SliderControl, ColoredSwitch, VerticalSlider } from './shared';
import { ModesOnCard } from './shared/AppleModeMenu';
import { WidgetProps, getCharacteristic } from './types';

const TARGET_STATES = ['Manual', 'Auto'];
const AIR_QUALITY = ['Unknown', 'Excellent', 'Good', 'Fair', 'Inferior', 'Poor'];

export const AirPurifierWidget: React.FC<WidgetProps> = memo(({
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
  const activeChar = getCharacteristic(accessory, 'active');
  const targetStateChar = getCharacteristic(accessory, 'target_air_purifier_state');
  const speedChar = getCharacteristic(accessory, 'rotation_speed');
  const airQualityChar = getCharacteristic(accessory, 'air_quality');
  const filterLifeChar = getCharacteristic(accessory, 'filter_life_level');
  const filterChangeChar = getCharacteristic(accessory, 'filter_change_indication');

  const isActive = activeChar ? getEffectiveValue(accessory.id, 'active', activeChar.value) === true : false;
  const targetState = targetStateChar ? getEffectiveValue(accessory.id, 'target_air_purifier_state', targetStateChar.value) : 0;
  const speed = speedChar ? getEffectiveValue(accessory.id, 'rotation_speed', speedChar.value) : null;
  // Only meaningful on manual (targetState 0) — on auto the speed is the
  // machine's business, not a setting the tile should be reporting as a level.
  const intensity = targetState === 0
    ? intensityFrom(speed, speedChar?.characteristic?.minValue, speedChar?.characteristic?.maxValue)
    : null;
  const airQuality = airQualityChar?.value ?? 0;
  const filterLife = filterLifeChar?.value;
  const needsFilterChange = filterChangeChar?.value === 1;

  const airQualityName = AIR_QUALITY[airQuality] || 'Unknown';
  const airQualityColor = airQuality <= 2 ? 'text-green-500' : airQuality <= 3 ? 'text-yellow-500' : 'text-red-500';
  const hasControls = targetStateChar?.isWritable || speedChar?.isWritable;

  // The Home app keeps the bar when the unit is off, empty.
  const appleHome = useAppTheme() === 'apple-home';
  const showHero = !!expanded && !compact && !!speedChar?.isWritable && (isActive || appleHome) && targetState === 0;

  return (
    <WidgetCard
      heroShape="block"
      hero={showHero ? (
        <div className={appleHome ? 'h-[260px] w-[128px]' : 'h-[240px] w-[132px]'}>
          <VerticalSlider
            value={isActive ? speed ?? 0 : 0}
            min={speedChar.characteristic?.minValue ?? 0}
            max={speedChar.characteristic?.maxValue ?? 100}
            step={speedChar.characteristic?.stepValue ?? 10}
            onCommit={(v) => {
              if (!isActive && v > 0) onToggle(accessory.id, 'active', false);
              onSlider(accessory.id, 'rotation_speed', v);
            }}
            disabled={!accessory.isReachable}
            icon={Wind}
            label="Fan Speed"
            fillClassName="bg-teal-400/80"
            trackClassName="bg-black/10"
            className="h-full text-slate-900"
          />
        </div>
      ) : undefined}
      title={accessory.name}
      reading={{
        value: isActive ? (speed !== null && speed !== undefined ? `${Math.round(Number(speed))}%` : 'On') : 'Off',
        detail: airQuality > 0 ? `${airQualityName} air` : undefined,
      }}
      subtitle={
        <span className="flex items-center gap-2">
          {isActive && (
            <Badge variant={targetState === 1 ? 'default' : 'secondary'} className="text-[10px] px-1.5 py-0">
              {TARGET_STATES[targetState]}
            </Badge>
          )}
          {airQuality > 0 && (
            <span className={`text-xs font-medium ${airQualityColor}`}>
              {airQualityName}
            </span>
          )}
          {filterLife !== null && filterLife !== undefined && (
            <span className={`text-xs flex items-center gap-1 ${needsFilterChange ? 'text-amber-500' : 'text-muted-foreground'}`}>
              <Filter className="h-3 w-3" />
              {Math.round(filterLife)}%
            </span>
          )}
        </span>
      }
      icon={<Wind className={`h-4 w-4 ${isActive ? 'animate-pulse' : ''}`} />}
      serviceType="air_purifier"
      iconStyle={iconStyle}
      isOn={isActive}
      intensity={intensity}
      isReachable={accessory.isReachable}
      accessory={accessory}
      compact={compact}
      expanded={expanded}
      onExpandToggle={onExpandToggle}
      onDebug={onDebug}

      childrenVisible={isActive && hasControls && accessory.isReachable}
      
      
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
        activeChar?.isWritable && (
          <ColoredSwitch
            checked={isActive}
            onCheckedChange={() => onToggle(accessory.id, 'active', isActive)}
            disabled={!accessory.isReachable}
          />
        )
      }
    >
      {hasControls && (
        <div className="space-y-4">
          {targetStateChar?.isWritable && (
            <ModesOnCard disabled={!accessory.isReachable} modes={([[1, 'Auto'], [0, 'Manual']] as const).map(([mode, label]) => ({
              key: label, label, isSelected: targetState === mode, onClick: () => onSlider(accessory.id, 'target_air_purifier_state', mode),
            }))}>
            <div className="flex gap-2">
              {TARGET_STATES.map((mode, index) => (
                <button
                  key={mode}
                  onClick={() => onSlider(accessory.id, 'target_air_purifier_state', index)}
                  className={`flex-1 ${expanded ? 'py-3 text-sm' : 'py-2 text-xs'} px-3 rounded-lg font-medium transition-all ${
                    targetState === index
                      ? 'bg-primary text-primary-foreground cursor-default'
                      : 'bg-muted hover:bg-muted/80'
                  }`}
                  // Already in this mode: shown, not offered.
                  disabled={!accessory.isReachable || targetState === index}
                >
                  {mode}
                </button>
              ))}
            </div>
            </ModesOnCard>
          )}

          {speedChar?.isWritable && targetState === 0 && !showHero && (
            <SliderControl
              label="Fan Speed"
              icon={Gauge}
              value={speed ?? 0}
              min={speedChar.characteristic?.minValue ?? 0}
              max={speedChar.characteristic?.maxValue ?? 100}
              step={speedChar.characteristic?.stepValue ?? 10}
              unit="%"
              onCommit={(v) => onSlider(accessory.id, 'rotation_speed', v)}
            />
          )}
        </div>
      )}
    </WidgetCard>
  );
});
