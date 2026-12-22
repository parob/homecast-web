import React, { memo } from 'react';
import { Bell, Video, Battery, BatteryLow, BatteryWarning } from 'lucide-react';
import { WidgetCard } from './WidgetCard';
import { WidgetProps, getCharacteristic, hasServiceType } from './types';
import { CameraCloseButton, CameraSnapshotHero } from './CameraWidget';
import { useHomeCamerasEnabled } from '@/hooks/useHomeCamerasEnabled';
import { useCameraTileExpansion } from '@/hooks/useCameraTileExpansion';
import { CameraTileFrame } from './CameraTileFrame';
import { CameraTilePreview } from './CameraTilePreview';
import { useCameraSizeCapability } from '@/hooks/useCameraSizeCapability';
import { isCommunity } from '@/lib/config';
import { useOverlayViewport } from '@/hooks/useOverlayViewport';
import { prefersImmersiveCamera } from '@/lib/camera-viewer';
import { AppleCameraView } from './AppleCameraView';
import { CameraRoomRows } from './CameraRoomRows';

export const DoorbellWidget: React.FC<WidgetProps> = memo(({
  accessory,
  onToggle,
  onSlider,
  getEffectiveValue,
  onSetValue,
  disabled,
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
  size,
  sizeOptions,
  onSizeChange,
  onSizeCapability,
}) => {
  const hasCamera = accessory.camera?.snapshot === true || accessory.camera?.stream === true;
  const camerasEnabled = useHomeCamerasEnabled(accessory.homeId);
  const cameraAvailable = !isCommunity && camerasEnabled && hasCamera;
  // Large as soon as there is a picture; Tall only for a portrait one.
  // Derived from the snapshot rather than configured, so a camera added
  // later is covered with nothing to set up. See lib/widget-sizes.ts.
  useCameraSizeCapability(accessory, cameraAvailable, onSizeCapability);
  const showHero = !compact && cameraAvailable;
  const preview = useCameraTileExpansion({ previewAvailable: showHero, compact, expanded, onExpandToggle });
  // Picture first, as a camera's view (Rob, 2026-12-04, camera view A); the
  // door's lock and light under it unless the phone is held sideways.
  const viewport = useOverlayViewport(preview.expanded && cameraAvailable);
  const shortScreen = preview.expanded && prefersImmersiveCamera(viewport);
  const immersive = preview.expanded && cameraAvailable;
  // Battery info
  const batteryLevelChar = getCharacteristic(accessory, 'battery_level');
  const lowBatteryChar = getCharacteristic(accessory, 'status_low_battery');
  const batteryLevel = typeof batteryLevelChar?.value === 'number' ? batteryLevelChar.value :
                       (batteryLevelChar?.value ? Number(batteryLevelChar.value) : null);
  const isLowBattery = lowBatteryChar?.value === true || lowBatteryChar?.value === 'true' || lowBatteryChar?.value === 1;
  const hasBattery = hasServiceType(accessory, 'battery') || batteryLevelChar !== null || lowBatteryChar !== null;

  // Motion sensor (many doorbells have built-in motion)
  const motionChar = getCharacteristic(accessory, 'motion_detected');
  const hasMotion = motionChar?.value === true || motionChar?.value === 'true';

  // Get battery icon
  const BatteryIcon = isLowBattery ? BatteryLow : (batteryLevel !== null && batteryLevel < 30 ? BatteryWarning : Battery);

  return (
    <CameraTileFrame preview={preview} fill={!!size && size !== 'regular'}>
    <WidgetCard
      title={accessory.name}
      subtitle={cameraAvailable ? (
        // Open: where it is, and the battery in words. On the tile: only what
        // it noticed, or a battery running low.
        preview.expanded
          ? [accessory.roomName, 'Doorbell', hasBattery && batteryLevel !== null ? `Battery ${Math.round(batteryLevel)}%` : null].filter(Boolean).join(' · ')
          : hasMotion ? 'Motion' : hasBattery && (isLowBattery || (batteryLevel !== null && batteryLevel < 20)) ? 'Battery low' : undefined
      ) :
        <span className={`flex items-center gap-x-2 gap-y-0.5 ${cameraAvailable && !preview.expanded ? 'min-w-0 overflow-hidden' : 'flex-wrap'}`}>
          <span className={`text-muted-foreground ${cameraAvailable && !preview.expanded ? 'min-w-0 truncate' : ''}`}>{hasCamera ? 'Doorbell camera' : 'Doorbell'}</span>
          {hasBattery && (
            <span className={`flex shrink-0 items-center gap-0.5 ${isLowBattery ? 'text-amber-500' : 'text-muted-foreground'}`}>
              <BatteryIcon className="h-3 w-3" />
              {batteryLevel !== null && <span>{Math.round(batteryLevel)}%</span>}
            </span>
          )}
        </span>
      }
      icon={hasCamera ? <Video className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
      serviceType="doorbell"
      iconStyle={iconStyle}
      isOn={hasMotion}
      isReachable={accessory.isReachable}
      accessory={accessory}
      collapsedPreview={cameraAvailable ? <CameraTilePreview accessory={accessory} paused={preview.expanded || editMode || !!editModeType || isHidden || isHiddenUi} /> : undefined}
      size={size}
      sizeOptions={sizeOptions}
      onSizeChange={onSizeChange}
      compact={compact}
      expanded={preview.expanded}
      headerAction={showHero && preview.expanded ? <CameraCloseButton onImage /> : undefined}
      heroShape="block"
      heroStack
      heroImmersive={immersive}
      appleView={showHero ? (actions) => (
        <AppleCameraView accessory={accessory} actions={actions}
          note={hasBattery && batteryLevel !== null ? `Battery ${Math.round(batteryLevel)}%` : undefined}
          room={(camera) => (
            <CameraRoomRows key={camera.id}
              camera={camera} iconStyle={iconStyle} disabled={disabled}
              onToggle={onToggle} onSlider={onSlider} onSetValue={onSetValue} getEffectiveValue={getEffectiveValue}
            />
          )} />
      ) : undefined}
      childrenVisible={immersive && !shortScreen}
      hero={showHero ? <CameraSnapshotHero accessory={accessory} expanded={preview.expanded} immersive={immersive} /> : undefined}
      onExpandToggle={preview.onExpandToggle}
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
      {immersive && !shortScreen && (
        <CameraRoomRows
          camera={accessory} iconStyle={iconStyle} disabled={disabled}
          onToggle={onToggle} onSlider={onSlider} onSetValue={onSetValue} getEffectiveValue={getEffectiveValue}
        />
      )}
    </WidgetCard>
    </CameraTileFrame>
  );
});
