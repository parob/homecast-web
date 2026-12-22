import { useAppTheme } from '@/contexts/ThemeContext';
import React, { memo } from 'react';
import { intensityFrom } from '@/lib/widget-tint';
import { Speaker, Volume2, VolumeX, Volume1 } from 'lucide-react';
import { WidgetCard } from './WidgetCard';
import { SliderControl, ColoredSwitch, VerticalSlider } from './shared';
import { WidgetProps, getCharacteristic } from './types';

export const SpeakerWidget: React.FC<WidgetProps> = memo(({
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
  const muteChar = getCharacteristic(accessory, 'mute');
  const volumeChar = getCharacteristic(accessory, 'volume');

  const isMuted = muteChar ? getEffectiveValue(accessory.id, 'mute', muteChar.value) === true : false;
  const volume = volumeChar ? getEffectiveValue(accessory.id, 'volume', volumeChar.value) : 50;
  const intensity = intensityFrom(
    volume,
    volumeChar?.characteristic?.minValue,
    volumeChar?.characteristic?.maxValue,
  );

  const VolumeIcon = isMuted ? VolumeX : volume > 50 ? Volume2 : Volume1;
  const hasControls = volumeChar?.isWritable;

  const appleHome = useAppTheme() === 'apple-home';
  const showHero = expanded && !compact && !!volumeChar?.isWritable && (!isMuted || appleHome);

  return (
    <WidgetCard
      hero={showHero ? (
        <VerticalSlider
          value={isMuted ? 0 : volume}
          min={volumeChar.characteristic?.minValue ?? 0}
          max={volumeChar.characteristic?.maxValue ?? 100}
          step={volumeChar.characteristic?.stepValue ?? 5}
          onCommit={(v) => onSlider(accessory.id, 'volume', v)}
          disabled={!accessory.isReachable}
          icon={VolumeIcon}
          label="Volume"
          fillClassName="bg-violet-400/80"
          trackClassName="bg-black/10"
          className="h-full text-slate-900"
        />
      ) : undefined}
      title={accessory.name}
      subtitle={isMuted ? 'Muted' : `${Math.round(volume)}% volume`}
      // The number alone, like a light's: the icon and the name already say what
      // it is the level of.
      reading={{ value: isMuted ? 'Muted' : `${Math.round(volume)}%` }}
      icon={<Speaker className="h-4 w-4" />}
      isOn={!isMuted && volume > 0}
      intensity={intensity}
      isReachable={accessory.isReachable}
      accessory={accessory}
      compact={compact}
      expanded={expanded}
      onExpandToggle={onExpandToggle}
      onDebug={onDebug}

      serviceType="speaker"
      iconStyle={iconStyle}
      childrenVisible={!isMuted && hasControls && accessory.isReachable}
      
      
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
        muteChar && (
          <ColoredSwitch
            checked={!isMuted}
            onCheckedChange={() => onToggle(accessory.id, 'mute', !isMuted)}
            disabled={!accessory.isReachable}
          />
        )
      }
    >
      {hasControls && !showHero && (
        <SliderControl
          label="Volume"
          icon={VolumeIcon}
          value={volume}
          min={volumeChar.characteristic?.minValue ?? 0}
          max={volumeChar.characteristic?.maxValue ?? 100}
          step={volumeChar.characteristic?.stepValue ?? 5}
          unit="%"
          onCommit={(v) => onSlider(accessory.id, 'volume', v)}
          compact={compact}
        />
      )}
    </WidgetCard>
  );
});
