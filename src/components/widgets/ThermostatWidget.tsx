import { useAppTheme } from '@/contexts/ThemeContext';
import React, { memo, useState, useRef, useEffect } from 'react';
import { Thermometer, Flame, Snowflake, Power, Fan, AirVent, CheckCircle2, ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { WidgetCard, useWidgetColors } from './WidgetCard';
import { useTileTone } from './useTileTone';
import { UNSELECTED_CHIP } from './VirtualAccessoryWidget';
import { SliderControl, ColoredSwitch, type TileReading } from './shared';
import { AppleModeMenu } from './shared/AppleModeMenu';
import { AppleDial } from './shared/AppleDial';
import { APPLE_COOL, APPLE_HEAT } from '@/lib/app-theme';
import { PanelDial } from './shared/PanelDial';
import { WordSegments, type WordSegment } from '@/components/ui/power-segments';
import { accessoryKey } from '@/lib/pending-writes';
import { WidgetProps, getCharacteristic, hasServiceType, ServiceType } from './types';
import { getIconColor } from './iconColors';
import CircularSlider from 'react-circular-slider-svg';

/** The order the Home app lists them in. */
const APPLE_MODE_ORDER = ['Off', 'Auto', 'Cool', 'Heat'];

// Mode buttons component - always shows text labels, with smaller font when narrow
const ModeButtons: React.FC<{
  buttons: Array<{ key: string; icon: React.ComponentType<{ className?: string }>; label: string; isSelected: boolean; onClick: () => void }>;
  getButtonClasses: (isSelected: boolean) => string;
  disabled?: boolean;
  viewOnly?: boolean;
  /** Larger buttons for the expanded overlay */
  large?: boolean;
}> = ({ buttons, getButtonClasses, disabled, viewOnly, large }) => {
  const { applePanel } = useWidgetColors();
  if (applePanel) return <AppleModeMenu modes={APPLE_MODE_ORDER.flatMap(l => buttons.filter(b => b.label === l))} disabled={disabled || viewOnly} />;
  if (large) return <ModeWords buttons={buttons} disabled={disabled} viewOnly={viewOnly} />;
  return <ModeButtonRow buttons={buttons} getButtonClasses={getButtonClasses} disabled={disabled} viewOnly={viewOnly} />;
};

/** The colour a mode's word fills with when picked. Off is white, as everywhere. */
const MODE_FILL: Record<string, string> = { Heat: 'bg-orange-500', Cool: 'bg-sky-500', Auto: 'bg-emerald-500' };

/**
 * The open panel's mode row: the words in one control, the picked one filled,
 * as the tile's corner says them (Rob, 2026-12-04, design A).
 */
const ModeWords: React.FC<{
  buttons: Array<{ key: string; label: string; isSelected: boolean; onClick: () => void }>;
  disabled?: boolean;
  viewOnly?: boolean;
}> = ({ buttons, disabled, viewOnly }) => (
  <WordSegments<string>
    options={buttons.map(b => ({ value: b.key, label: b.label, pickedClassName: MODE_FILL[b.label] }))}
    value={buttons.find(b => b.isSelected)?.key ?? null}
    onSelect={(key) => { if (!viewOnly) buttons.find(b => b.key === key)?.onClick(); }}
    disabled={disabled}
    label="Mode"
    size="large"
    className={`w-full ${viewOnly ? 'cursor-not-allowed' : ''}`}
  />
);

const ModeButtonRow: React.FC<{
  buttons: Array<{ key: string; icon: React.ComponentType<{ className?: string }>; label: string; isSelected: boolean; onClick: () => void }>;
  getButtonClasses: (isSelected: boolean) => string;
  disabled?: boolean;
  viewOnly?: boolean;
}> = ({ buttons, getButtonClasses, disabled, viewOnly }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [useSmallFont, setUseSmallFont] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const checkWidth = () => {
      const containerWidth = container.offsetWidth;
      if (containerWidth < 50) return;

      const gap = 4;
      const totalGaps = (buttons.length - 1) * gap;
      const buttonWidth = (containerWidth - totalGaps) / buttons.length;
      // Use smaller font when buttons are narrow (less than 45px each)
      setUseSmallFont(buttonWidth < 45);
    };

    const timeout = setTimeout(checkWidth, 50);
    const observer = new ResizeObserver(checkWidth);
    observer.observe(container);
    return () => {
      clearTimeout(timeout);
      observer.disconnect();
    };
  }, [buttons.length]);

  return (
    <div ref={containerRef} className="flex flex-nowrap overflow-hidden gap-1">
      {buttons.map((btn) => (
        <Button
          key={btn.key}
          variant="outline"
          size="sm"
          onClick={() => { if (!viewOnly) btn.onClick(); }}
          // The mode it is already in is not a thing to press — Off stayed
          // pressable on a unit that was already off. Disabled, but holding its
          // full colour: the selected mode is the one piece of state this row
          // carries, and the usual disabled fade would erase it. It reads as
          // "this is the current mode", not "this mode is unavailable".
          className={`flex-1 min-w-0 ${useSmallFont ? 'rounded-md text-[10px] h-6 px-0.5' : 'rounded-md text-xs h-7 px-1'} ${getButtonClasses(btn.isSelected)} ${btn.isSelected ? 'disabled:opacity-100 cursor-default' : ''} ${viewOnly ? 'cursor-not-allowed' : ''}`}
          disabled={disabled || btn.isSelected}
        >
          <span className="truncate">{btn.label}</span>
        </Button>
      ))}
    </div>
  );
};

// Circular temperature dial component - full height overlay version
const TemperatureDial: React.FC<{
  value: number;
  currentTemp?: number | null;
  min: number;
  max: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  status?: string | null;
  strokeColor: string;
  trackColor?: string;
  /** Dial diameter in px — larger in the expanded overlay */
  size?: number;
  /**
   * Inline (hero) rather than floating off the card's right edge. The floating
   * placement exists to overhang a short inline tile; as the expanded panel's
   * primary control it should simply sit in the layout.
   */
  inline?: boolean;
  /** Fades the dial when the unit is off, without removing it. */
  dimmed?: boolean;
}> = ({ value, currentTemp, min, max, onChange, disabled, status, strokeColor, trackColor, size = 150, inline = false, dimmed = false }) => {
  const [dragging, setDragging] = useState<number | null>(null);
  const displayValue = dragging !== null ? dragging : value;

  /**
   * The floating dial is sized to the tile it hangs off, not to a constant.
   *
   * At a flat 150px it stood half again taller than a collapsed thermostat
   * tile, so the arc broke out through the rounded top and bottom edges and
   * read as a graphic pasted over the card rather than part of it. Overhanging
   * the *right* edge is the intended look; overflowing vertically is not.
   *
   * Measured rather than derived, because a tile's height depends on what it
   * is showing — a mode row, a status line, neither. `offsetParent` is the
   * card itself, which the dial is positioned against; it cannot feed back
   * into the measurement because an absolutely positioned element contributes
   * nothing to its parent's height.
   */
  const floatRef = useRef<HTMLDivElement>(null);
  const [fitted, setFitted] = useState<number | null>(null);

  useEffect(() => {
    if (inline) return;
    const el = floatRef.current;
    const card = el?.offsetParent as HTMLElement | null;
    if (!card) return;
    const measure = () => {
      const height = card.clientHeight;
      if (!height) return;
      // Never larger than asked for, and never so small the reading inside it
      // stops being legible — below that the tile is better off without it.
      setFitted(Math.min(size, Math.max(104, height - 8)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, [inline, size]);

  const effectiveSize = inline ? size : (fitted ?? size);

  return (
    <div
      ref={floatRef}
      className={`${inline
      ? "flex flex-col items-center justify-center"
      : "absolute -right-[7px] top-1/2 -translate-y-1/2 flex flex-col items-center justify-center z-20"} ${
      dimmed ? 'opacity-60 transition-opacity duration-base ease-standard' : 'transition-opacity duration-base ease-standard'}`}>
      <div
        className="relative [&_svg]:cursor-pointer [&_svg_path]:cursor-pointer"
        // The arc stops short of both ends of its own SVG box. Inline, pull the
        // dial up into the band above it and leave more of the band below, so it
        // sits closer to the title and further from the mode row rather than
        // floating midway between them.
        style={{
          width: effectiveSize,
          height: effectiveSize,
          marginTop: inline ? -effectiveSize * 0.07 : 0,
          marginBottom: inline ? -effectiveSize * 0.07 : 0,
        }}
      >
        <CircularSlider
          size={effectiveSize}
          // Proportional at every size. A fixed 14px ring was both thin to look
          // at and thin to grab on the inline dial, where it is the only way to
          // set a temperature.
          // Thinner on the floating dial: it is small enough that a ring at
          // the inline proportion crowds the reading it surrounds, and nobody
          // drags this one — the mode row is the control on a collapsed tile.
          trackWidth={Math.round(effectiveSize * (inline ? 0.125 : 0.1))}
          handleSize={0}
          minValue={min}
          maxValue={max}
          startAngle={50}
          endAngle={310}
          angleType={{ direction: 'cw', axis: '-y' }}
          handle1={{
            value: displayValue,
            onChange: (v) => {
              const rounded = Math.round(v * 2) / 2;
              setDragging(rounded);
            },
          }}
          onControlFinished={() => {
            if (dragging !== null) {
              onChange(dragging);
              setDragging(null);
            }
          }}
          arcColor={strokeColor}
          arcBackgroundColor={trackColor || "hsl(var(--muted))"}
          disabled={disabled}
        />
        {/* Center temperature display - current and target.

            On the floating dial the readout is sized from the dial, because
            the dial is now sized from its tile: a constant 20px "21.0°" hung
            out over both sides of a ring that had shrunk to fit. The expanded
            panel keeps its original fixed sizes — its dial never changes
            size, so scaling there would only have nudged the numbers. */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none" style={{ cursor: 'default' }}>
          {currentTemp !== null && currentTemp !== undefined && (
            <>
              <span
                className="font-bold text-muted-foreground leading-none"
                style={{ fontSize: inline ? 16 : Math.round(effectiveSize * 0.075) }}
              >
                {Number(currentTemp).toFixed(1)}°
              </span>
              <ChevronDown
                className="text-muted-foreground"
                style={{ width: inline ? 12 : effectiveSize * 0.075, height: inline ? 12 : effectiveSize * 0.075 }}
              />
            </>
          )}
          <span className="font-bold leading-none" style={{ fontSize: inline ? 26 : Math.round(effectiveSize * 0.115) }}>
            {displayValue.toFixed(1)}°
          </span>
          {status && (
            <span
              className="font-medium text-muted-foreground leading-none mt-0.5"
              style={{ fontSize: inline ? 11 : Math.round(effectiveSize * 0.055) }}
            >
              {status}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
// Thermostat modes (heating_cooling_target)
const THERMOSTAT_MODES = ['Off', 'Heat', 'Cool', 'Auto'];
const THERMOSTAT_ICONS = [Power, Flame, Snowflake, Thermometer];

// Heater/Cooler modes (target_heater_cooler_state) - different order!
// Full list: 0=Auto, 1=Heat, 2=Cool
const HEATER_COOLER_MODES = ['Auto', 'Heat', 'Cool'];
const HEATER_COOLER_ICONS = [AirVent, Flame, Snowflake];

// Get available heater/cooler modes based on device capabilities
// validValues from HomeKit tells us exactly which modes are supported (0=Auto, 1=Heat, 2=Cool)
const getAvailableHCModes = (
  hasHeating: boolean,
  hasCooling: boolean,
  validValues?: number[]
): { index: number; name: string; icon: typeof AirVent }[] => {
  const modes: { index: number; name: string; icon: typeof AirVent }[] = [];

  // If we have validValues from HomeKit, use them exclusively
  if (validValues && validValues.length > 0) {
    if (validValues.includes(0)) {
      modes.push({ index: 0, name: 'Auto', icon: AirVent });
    }
    if (validValues.includes(1)) {
      modes.push({ index: 1, name: 'Heat', icon: Flame });
    }
    if (validValues.includes(2)) {
      modes.push({ index: 2, name: 'Cool', icon: Snowflake });
    }
    return modes;
  }

  // Fallback: infer from capabilities
  // If device has BOTH heating and cooling capabilities, it likely supports Auto mode
  if (hasHeating && hasCooling) {
    modes.push({ index: 0, name: 'Auto', icon: AirVent });
  }

  if (hasHeating) {
    modes.push({ index: 1, name: 'Heat', icon: Flame });
  }

  if (hasCooling) {
    modes.push({ index: 2, name: 'Cool', icon: Snowflake });
  }

  return modes;
};

// Heater/Cooler current state values
const HEATER_COOLER_STATES = ['Inactive', 'Idle', 'Heating', 'Cooling'];

export const ThermostatWidget: React.FC<WidgetProps> = memo(({
  accessory,
  onToggle,
  onSlider,
  getEffectiveValue,
  compact,
  expanded,
  onExpandToggle,
  onDebug,

  iconStyle,
  disabled,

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
  // View-only mode: disabled prop indicates view-only (show cursor-not-allowed)
  // Reachability: device offline (show regular disabled state)
  const isViewOnly = disabled && accessory.isReachable;
  const noResponse = !accessory.isReachable;
  // Determine if this is a heater_cooler or thermostat
  const isHeaterCooler = hasServiceType(accessory, 'heater_cooler');

  // Common characteristics
  const activeChar = getCharacteristic(accessory, 'active');
  const currentTempChar = getCharacteristic(accessory, 'current_temperature');
  const humidityChar = getCharacteristic(accessory, 'relative_humidity');
  const fanSpeedChar = getCharacteristic(accessory, 'rotation_speed');

  // Thermostat-specific
  const targetTempChar = getCharacteristic(accessory, 'target_temperature');
  const currentModeChar = getCharacteristic(accessory, 'heating_cooling_current');
  const targetModeChar = getCharacteristic(accessory, 'heating_cooling_target');

  // Heater/Cooler-specific (check both readable name and UUID)
  const heatingThresholdChar = getCharacteristic(accessory, 'heating_threshold');
  const coolingThresholdChar = getCharacteristic(accessory, 'cooling_threshold');
  const targetHCStateChar = getCharacteristic(accessory, 'target_heater_cooler_state') ||
                            getCharacteristic(accessory, '000000B2-0000-1000-8000-0026BB765291');
  const currentHCStateChar = getCharacteristic(accessory, 'current_heater_cooler_state') ||
                             getCharacteristic(accessory, '000000B1-0000-1000-8000-0026BB765291');

  // Active state
  const activeValue = activeChar ? getEffectiveValue(accessory.id, 'active', activeChar.value) : null;
  const isActive = activeValue === true || activeValue === 1 || activeValue === 'true' || activeValue === '1' || activeChar === null;

  // Current temperature
  const currentTemp = currentTempChar?.value;
  const humidity = humidityChar?.value;

  // Fan speed
  const fanSpeed = fanSpeedChar ? getEffectiveValue(accessory.id, 'rotation_speed', fanSpeedChar.value) : null;

  // Determine device capabilities from validValues on target_heater_cooler_state
  // HomeKit target_heater_cooler_state: 0=Auto, 1=Heat, 2=Cool
  // validValues tells us which modes are supported (e.g., [1] = heat-only, [2] = cool-only, [0,1,2] = all)
  // As numbers, whichever form they arrive in — see thermostatOffers below.
  const targetHCValidValues = targetHCStateChar?.characteristic?.validValues?.map(Number);

  // Check if characteristic exists AND has a non-null value (fallback detection)
  const heatingHasValue = heatingThresholdChar?.value !== null && heatingThresholdChar?.value !== undefined;
  const coolingHasValue = coolingThresholdChar?.value !== null && coolingThresholdChar?.value !== undefined;

  // Determine capabilities:
  // 1. If validValues is available, use it (most reliable - straight from HomeKit)
  // 2. If characteristic has an actual value, device has that capability
  // 3. If no clear indicator, fall back to writable status
  let hasHeatingCapability: boolean;
  let hasCoolingCapability: boolean;

  if (targetHCValidValues && targetHCValidValues.length > 0) {
    // Use validValues from HomeKit - most reliable source
    hasHeatingCapability = targetHCValidValues.includes(1);
    hasCoolingCapability = targetHCValidValues.includes(2);
  } else if (heatingHasValue || coolingHasValue) {
    // At least one threshold has a value - use values to determine capabilities
    hasHeatingCapability = heatingHasValue;
    hasCoolingCapability = coolingHasValue;
  } else {
    // No clear indicator - fall back to writable status
    hasHeatingCapability = heatingThresholdChar?.isWritable ?? false;
    hasCoolingCapability = coolingThresholdChar?.isWritable ?? false;
  }

  // Get available modes for heater_cooler devices
  const availableHCModes = isHeaterCooler ? getAvailableHCModes(hasHeatingCapability, hasCoolingCapability, targetHCValidValues) : [];

  // Mode handling - different for heater_cooler vs thermostat
  let currentMode = 0;
  let targetMode = 0;
  let modeNames: string[];
  let modeIcons: typeof THERMOSTAT_ICONS;

  if (isHeaterCooler) {
    // Heater/Cooler mode: 0=Auto, 1=Heat, 2=Cool
    modeNames = HEATER_COOLER_MODES;
    modeIcons = HEATER_COOLER_ICONS;

    // Helper to parse mode value - some devices return boolean instead of 0/1/2
    // Also clamps to available modes based on device capabilities
    const parseHCMode = (value: any): number => {
      let mode = 0;
      if (typeof value === 'number' && value >= 0 && value <= 2) {
        mode = value;
      } else {
        const parsed = parseInt(String(value));
        if (!isNaN(parsed) && parsed >= 0 && parsed <= 2) {
          mode = parsed;
        } else if (value === true || value === 'true' || value === 1 || value === '1') {
          // Boolean values - determine mode based on device category or defaults
          const category = (accessory.category || '').toLowerCase();
          if (category.includes('heater') || category.includes('heat')) {
            mode = 1; // Heat mode for heater devices
          } else if (heatingThresholdChar?.value !== null && currentTempChar?.value !== null &&
                     Number(currentTempChar.value) < Number(heatingThresholdChar.value)) {
            mode = 1; // Heat mode - below target
          }
        }
      }

      // Clamp mode to available capabilities
      // If device reports Cool (2) but can't cool, treat as Heat (1) or Auto (0)
      if (mode === 2 && !hasCoolingCapability) {
        mode = hasHeatingCapability ? 1 : 0;
      }
      // If device reports Heat (1) but can't heat, treat as Cool (2) or Auto (0)
      if (mode === 1 && !hasHeatingCapability) {
        mode = hasCoolingCapability ? 2 : 0;
      }
      // If device reports Auto (0) but only has one capability, use that
      if (mode === 0 && !(hasHeatingCapability && hasCoolingCapability)) {
        if (hasHeatingCapability) mode = 1;
        else if (hasCoolingCapability) mode = 2;
      }

      return mode;
    };

    const currentHCState = currentHCStateChar?.value;
    currentMode = parseHCMode(currentHCState);
    const targetHCState = targetHCStateChar
      ? getEffectiveValue(accessory.id, targetHCStateChar.type, targetHCStateChar.value)
      : 0;
    targetMode = parseHCMode(targetHCState);
  } else {
    // Thermostat mode: 0=Off, 1=Heat, 2=Cool, 3=Auto
    modeNames = THERMOSTAT_MODES;
    modeIcons = THERMOSTAT_ICONS;
    currentMode = currentModeChar?.value ?? (isActive ? 1 : 0);
    targetMode = targetModeChar
      ? getEffectiveValue(accessory.id, 'heating_cooling_target', targetModeChar.value)
      : currentMode;
  }

  // The modes a plain thermostat really offers, from HomeKit's validValues
  // (0 Off, 1 Heat, 2 Cool, 3 Auto). A heat-only boiler — most UK thermostats —
  // has no Cool, and the panel used to offer it anyway: a button that sent a
  // write the unit could not take. Nothing listed means nothing is ruled out.
  // Compared as numbers: the Mac reports them as numbers, but they also arrive
  // as strings ("0", "1"…), as the demo home's do.
  const thermostatModeValues = targetModeChar?.characteristic?.validValues?.map(Number);
  const thermostatOffers = (index: number) =>
    !thermostatModeValues || thermostatModeValues.length === 0 || thermostatModeValues.includes(index);

  // Determine target temperature based on mode
  let targetTemp: number | null = null;
  let targetTempType: string = 'target_temperature';

  if (isHeaterCooler) {
    // For heater_cooler:
    // - Heat mode (1): use heating_threshold
    // - Cool mode (2): use cooling_threshold
    // - Auto mode (0): use cooling_threshold as primary (or heating if cooling not available)
    if (targetMode === 1 && heatingThresholdChar) {
      targetTemp = getEffectiveValue(accessory.id, 'heating_threshold', heatingThresholdChar.value);
      targetTempType = 'heating_threshold';
    } else if ((targetMode === 2 || targetMode === 0) && coolingThresholdChar) {
      targetTemp = getEffectiveValue(accessory.id, 'cooling_threshold', coolingThresholdChar.value);
      targetTempType = 'cooling_threshold';
    } else if (heatingThresholdChar) {
      targetTemp = getEffectiveValue(accessory.id, 'heating_threshold', heatingThresholdChar.value);
      targetTempType = 'heating_threshold';
    }
  } else {
    // For thermostat: use target_temperature, or fall back to heating_threshold
    if (targetTempChar) {
      targetTemp = getEffectiveValue(accessory.id, 'target_temperature', targetTempChar.value);
      targetTempType = 'target_temperature';
    } else if (heatingThresholdChar) {
      targetTemp = getEffectiveValue(accessory.id, 'heating_threshold', heatingThresholdChar.value);
      targetTempType = 'heating_threshold';
    }
  }

  // Get mode icon and name
  const ModeIcon = modeIcons[targetMode] || (isHeaterCooler ? AirVent : Thermometer);
  const modeName = modeNames[targetMode] || (isActive ? 'Active' : 'Off');

  // Get current state description for heater_cooler
  const getCurrentStateDesc = () => {
    if (!isHeaterCooler) return null;
    // If device is not active, don't show state
    if (!isActive) return null;

    // Get device's reported state
    const reportedState = currentHCStateChar
      ? (typeof currentHCStateChar.value === 'number' ? currentHCStateChar.value : parseInt(String(currentHCStateChar.value)) || 0)
      : 1; // Default to Idle if no state char

    // 0=Inactive, 1=Idle, 2=Heating, 3=Cooling
    // Only show Heating/Cooling if it matches the target mode to avoid confusion
    // Target mode: 1=Heat, 2=Cool
    if (reportedState === 2 && targetMode !== 1) return 'Idle'; // Device says Heating but not in Heat mode
    if (reportedState === 3 && targetMode !== 2) return 'Idle'; // Device says Cooling but not in Cool mode
    if (reportedState === 0 && isActive) return 'Idle'; // Device says Inactive but it's on

    return HEATER_COOLER_STATES[reportedState] || null;
  };
  const currentStateDesc = getCurrentStateDesc();

  // Determine if we have controls to show
  // For heater_cooler, show mode controls if writable AND there's at least one mode (Off button provides the other option)
  const hasModeControls = isHeaterCooler
    ? (targetHCStateChar?.isWritable && availableHCModes.length >= 1)
    : (targetModeChar?.isWritable);
  const hasTempControls = isHeaterCooler
    ? (heatingThresholdChar?.isWritable || coolingThresholdChar?.isWritable)
    : (targetTempChar?.isWritable || heatingThresholdChar?.isWritable);
  const hasFanControls = fanSpeedChar?.isWritable;
  const hasControls = hasModeControls || hasTempControls || hasFanControls;

  // Calculate button count for layout purposes (Off + available modes)
  const modeButtonCount = isHeaterCooler ? (1 + availableHCModes.length) : modeNames.filter((_, i) => thermostatOffers(i)).length;

  // Handle mode change for heater_cooler
  const handleModeChange = (newMode: number) => {
    if (isHeaterCooler && targetHCStateChar) {
      onSlider(accessory.id, targetHCStateChar.type, newMode);
    } else if (targetModeChar) {
      onSlider(accessory.id, 'heating_cooling_target', newMode);
    }
  };

  // Determine temperature status relative to target
  const tempDiff = currentTemp !== null && currentTemp !== undefined && targetTemp !== null
    ? Number(currentTemp) - Number(targetTemp)
    : null;
  const isAtTarget = tempDiff !== null && Math.abs(tempDiff) <= 0.5 && isActive;

  // Check if we've exceeded target in the desired direction
  const isAboveTarget = tempDiff !== null && tempDiff > 0.5 && isActive;
  const isBelowTarget = tempDiff !== null && tempDiff < -0.5 && isActive;

  // Determine the effective mode (what the device is trying to do)
  const effectiveMode = isHeaterCooler
    ? (targetMode === 1 ? 'heat' : targetMode === 2 ? 'cool' : 'auto')
    : (targetMode === 1 ? 'heat' : targetMode === 2 ? 'cool' : targetMode === 3 ? 'auto' : 'off');

  // "Satisfied" means we've reached or exceeded target in the right direction
  const isSatisfied = isActive && (
    isAtTarget ||
    (effectiveMode === 'heat' && isAboveTarget) ||  // Heating and it's warmer than target
    (effectiveMode === 'cool' && isBelowTarget)     // Cooling and it's cooler than target
  );

  // Get status label
  const getTargetStatus = () => {
    if (!isActive || tempDiff === null) return null;
    if (isAtTarget) return 'At Target';
    if (effectiveMode === 'heat' && isAboveTarget) return 'Above Target';
    if (effectiveMode === 'cool' && isBelowTarget) return 'Below Target';
    return null;
  };
  const targetStatus = getTargetStatus();

  // Determine dynamic service type based on device type and mode for icon coloring
  // Thermostats stay orange consistently (even when off)
  // Heater_cooler: color based on capabilities and state
  // - Heat-only: always orange
  // - Cool-only: always blue
  // - Both capabilities: green when off/idle/auto, orange when heating, blue when cooling
  const getActiveServiceType = (): ServiceType | null => {
    // Regular thermostats follow the mode they are set to, the same way a
    // heater_cooler does. They used to be orange unconditionally, which put a
    // warm tile around an air conditioner reading 24° with a blue dial, a blue
    // Cool button and a snowflake on its icon — everything inside the tile said
    // cool and only the tile itself said heat.
    //
    // Off stays orange: that tint is the resting look of a thermostat, and it
    // is the one state where no mode is being asked for.
    if (!isHeaterCooler) {
      if (effectiveMode === 'cool') return 'heater_cooler';
      if (effectiveMode === 'auto') return 'climate_balanced';
      return 'thermostat';
    }

    // Single-capability devices always use their characteristic color
    if (hasHeatingCapability && !hasCoolingCapability) {
      return 'thermostat'; // Heat-only → always orange
    }
    if (hasCoolingCapability && !hasHeatingCapability) {
      return 'heater_cooler'; // Cool-only → always blue
    }

    // Device has BOTH capabilities - color depends on target mode (user selection)
    // Green when OFF — but not in the expanded panel, where recolouring the
    // whole tile on switch-off is exactly the state-driven redesign we avoid.
    if (!isActive && !expanded) {
      return 'climate_balanced';
    }

    // Device is ON - use target mode to determine color (more responsive to user selection)
    // Target mode: 0=Auto, 1=Heat, 2=Cool
    if (targetMode === 1) return 'thermostat'; // Target Heat → orange
    if (targetMode === 2) return 'heater_cooler'; // Target Cool → blue

    // Auto mode (0) → green
    return 'climate_balanced';
  };

  const activeServiceType = getActiveServiceType();

  // Dynamic icon based on state and capabilities
  const getDynamicIcon = () => {
    if (isHeaterCooler) {
      // For heater_cooler, show icon based on current state
      const currentState = currentHCStateChar?.value;
      if (currentState === 2 || currentState === '2') return Flame; // Actively heating
      if (currentState === 3 || currentState === '3') return Snowflake; // Actively cooling

      // When off or idle - use capability-based icon
      if (hasHeatingCapability && !hasCoolingCapability) return Flame; // Heat-only device
      if (hasCoolingCapability && !hasHeatingCapability) return Snowflake; // Cool-only device
      return AirVent; // Has both capabilities - generic AC icon
    }

    // Expanded, a power glyph in place of the device icon is another way the
    // panel changed shape with state — keep it reading as a thermostat.
    if (expanded && effectiveMode === 'off') return Thermometer;
    // For thermostat, use mode icon
    return ModeIcon;
  };

  const DynamicIcon = getDynamicIcon();

  // Expanded, the panel keeps one shape whatever the unit is doing: the dial and
  // the mode row are always present, greyed when the unit is off, rather than
  // appearing and disappearing so the whole panel reflows as you switch it on.
  // A plain thermostat has no `active` characteristic, so isActive is pinned
  // true for it — "off" there means the target mode is Off, not the flag.
  const isRunning = isHeaterCooler ? isActive : effectiveMode !== 'off';

  // Expanded, the mode row carries Off, so a power switch in the header is a
  // second control for the same thing. It stays hidden in both states — the
  // header must not gain a control when the unit stops.
  const hideHeaderSwitch = expanded && hasModeControls;

  // This component renders the WidgetCard, so it sits outside the colour
  // context and resolves the tile's ink tone itself, from the same inputs.
  //
  // A thermostat has no natural 0-1: its numbers are absolute temperatures, and
  // the gap to target describes error rather than intensity. So intensity is
  // null — full strength while it is running — and the mode colour, which is
  // already dynamic, stays the meaningful signal.
  const appleHome = useAppTheme() === 'apple-home';
  const { onDark: toneOnDark } = useTileTone({
    colors: activeServiceType ? getIconColor(activeServiceType) : null,
    iconStyle,
    intensity: null,
    isOn: isActive,
  });
  const chipOnDark = (appleHome && expanded) || toneOnDark;

  // One source for the mode colour so the selected pill and the dial arc agree —
  // a blue Cool arc under an orange Cool button read as two different states.
  const modeButtonClasses = (isSelected: boolean) => {
    if (iconStyle !== 'colourful') {
      return isSelected
        ? 'bg-primary hover:bg-primary/90 text-primary-foreground border-transparent'
        : `${UNSELECTED_CHIP(chipOnDark)} border-transparent`;
    }
    // Stopped, the row goes neutral. effectiveMode still reports the mode the
    // unit would resume in, which left a switched-off air conditioner painting
    // its buttons cooling-blue.
    if (!isRunning) {
      // A translucent dark fill rather than bg-muted: when a widget is off over
      // a dark background WidgetWrapper forces every span to white, which was
      // white text on a pale grey button. This reads in both, because the text
      // colour flips with the background and the fill follows it.
      return isSelected
        ? 'bg-slate-600 hover:bg-slate-700 text-white border-transparent'
        : `${UNSELECTED_CHIP(chipOnDark)} border-transparent`;
    }
    const selectedBg = effectiveMode === 'cool' ? 'bg-sky-500 hover:bg-sky-600'
      : effectiveMode === 'heat' ? 'bg-orange-500 hover:bg-orange-600'
        : effectiveMode === 'auto' ? 'bg-emerald-500 hover:bg-emerald-600'
          : 'bg-slate-500 hover:bg-slate-600';
    const modeColors = activeServiceType ? getIconColor(activeServiceType) : null;
    return isSelected
      ? `${selectedBg} text-white border-transparent`
      : `${modeColors?.accentMuted ?? 'bg-muted'} ${modeColors?.accentMutedHover ?? 'hover:bg-muted/80'} border-transparent`;
  };
  const fullLayout = !compact && !editMode && hasTempControls && accessory.isReachable && (isActive || expanded);
  const showDial = fullLayout;
  // Expanded, the dial stops overhanging the card edge and becomes the control
  // the panel is built around.
  const heroDial = showDial && expanded;

  const renderDial = (inline: boolean) => {
    const tempChar = targetTempType === 'heating_threshold' ? heatingThresholdChar
      : targetTempType === 'cooling_threshold' ? coolingThresholdChar
      : targetTempChar;
    const minTemp = tempChar?.characteristic?.minValue ?? 10;
    const maxTemp = tempChar?.characteristic?.maxValue ?? 35;
    const currentTarget = Number(targetTemp) || 22;
    // The open panel's own dial (design A): the setting and what it is for,
    // with − and +; the room is the reading above it.
    if (inline) {
      const Dial = appleHome ? AppleDial : PanelDial;
      return (
        <Dial
          value={currentTarget}
          min={minTemp}
          max={maxTemp}
          now={currentTemp !== null && currentTemp !== undefined ? Number(currentTemp) : null}
          onChange={(v) => { if (!isViewOnly) onSlider(accessory.id, targetTempType, v); }}
          disabled={isViewOnly || noResponse || !isRunning}
          label={!isRunning ? 'Off'
            : effectiveMode === 'cool' ? 'Cool to'
            : effectiveMode === 'auto' ? 'Keep at'
            : 'Heat to'}
          {...(appleHome && !isRunning ? { off: true } : {})}
          color={appleHome ? (effectiveMode === 'cool' ? APPLE_COOL : APPLE_HEAT) : effectiveMode === 'cool' ? '#0ea5e9' : effectiveMode === 'auto' ? '#10b981' : '#f97316'}
        />
      );
    }
    // Off, the arc goes neutral: a live blue "Cool" arc on a switched-off unit
    // was the main reason the off panel did not read as off.
    if (!isRunning) return (
      <TemperatureDial
        value={Number(targetTemp) || 22}
        currentTemp={currentTemp !== null && currentTemp !== undefined ? Number(currentTemp) : null}
        min={tempChar?.characteristic?.minValue ?? 10}
        max={tempChar?.characteristic?.maxValue ?? 35}
        onChange={() => {}}
        disabled
        dimmed
        status="Off"
        strokeColor="hsl(var(--muted-foreground) / 0.5)"
        trackColor="hsl(var(--muted-foreground) / 0.18)"
        size={inline ? 212 : 150}
        inline={inline}
      />
    );
    // Colour by what the unit is doing, not by what kind of unit it is — an
    // air conditioner set to Cool was drawing a hot orange arc.
    const strokeColor = iconStyle === 'standard'
      ? 'hsl(var(--primary))'
      : effectiveMode === 'cool' ? '#0ea5e9'
        : effectiveMode === 'heat' ? '#f97316'
          : effectiveMode === 'auto' ? '#10b981'
            : 'hsl(var(--muted-foreground))';
    const trackColor = iconStyle === 'standard'
      ? 'hsl(var(--primary) / 0.2)'
      : iconStyle === 'colourful'
        ? (effectiveMode === 'cool' ? '#bae6fd'
          : effectiveMode === 'heat' ? '#fed7aa'
            : effectiveMode === 'auto' ? '#a7f3d0'
              : 'hsl(var(--muted))')
        : 'hsl(var(--muted))';

    return (
      <TemperatureDial
        value={currentTarget}
        currentTemp={currentTemp !== null && currentTemp !== undefined ? Number(currentTemp) : null}
        min={minTemp}
        max={maxTemp}
        onChange={(v) => { if (!isViewOnly) onSlider(accessory.id, targetTempType, v); }}
        // Off, the dial stays put but stops responding — the panel keeps its
        // shape and the mode row is what you reach for.
        disabled={isViewOnly || noResponse || !isRunning}
        dimmed={!isRunning}
        status={currentStateDesc}
        strokeColor={strokeColor}
        trackColor={trackColor}
        size={inline ? 212 : 150}
        inline={inline}
      />
    );
  };

  // Build subtitle showing current temperature (always visible, even when off)
  const getSubtitle = () => {
    if (currentTemp === null || currentTemp === undefined) return isRunning ? undefined : 'Off';
    const tempStr = `${Number(currentTemp).toFixed(1)}°`;
    // Say it in words. Fading the controls tells you something is inactive; it
    // does not tell you the unit is off rather than merely idle.
    if (!isRunning) return `Off · ${tempStr}`;
    if (humidity !== null && humidity !== undefined) {
      return `${tempStr} · ${Math.round(Number(humidity))}%`;
    }
    return tempStr;
  };

  // Is it in Auto? Heater-coolers number it 0, plain thermostats 3.
  const inAuto = isRunning && (isHeaterCooler ? targetMode === 0 : targetMode === 3);

  /**
   * The tile's corner: Off | Heat | Cool, with what it is doing picked, on or
   * off. Rob chose it (2026-12-04) over the icon chips an AC showed only while
   * off, and over an Off | On that left the mode to the panel.
   *
   * Only the modes the unit has: a cool-only AC is Off | Cool, a heat-only
   * boiler Off | Heat. Auto stays in the panel — three words is all a phone
   * tile has room for — unless it is the only mode there is. In Auto, neither
   * Heat nor Cool is picked and the reading says Auto.
   */
  const tileModeControl = (() => {
    const pickedFill: Record<number, string> = { 1: 'bg-orange-500', 2: 'bg-sky-500' };
    let options: WordSegment<number>[];
    let picked: number | null;
    let select: (v: number) => void;
    if (isHeaterCooler) {
      // HomeKit's heater-cooler numbers: 0 Auto, 1 Heat, 2 Cool. Off is the
      // `active` flag, not a mode, so it gets a value of its own.
      const OFF = -1;
      if (!targetHCStateChar?.isWritable && !activeChar?.isWritable) return null;
      const named = availableHCModes.filter(m => m.index !== 0);
      const modes = named.length > 0 ? named : availableHCModes;
      if (modes.length === 0) return null;
      options = [
        ...(activeChar?.isWritable ? [{ value: OFF, label: 'Off' }] : []),
        ...modes.map(m => ({ value: m.index, label: m.name, pickedClassName: pickedFill[m.index] ?? 'bg-slate-500' })),
      ];
      picked = !isActive ? (activeChar?.isWritable ? OFF : null) : (modes.some(m => m.index === targetMode) ? targetMode : null);
      select = (v) => {
        // Off is always off, never a toggle: handleToggle writes the inverse of
        // what it is handed. A mode on a stopped unit has to start it as well,
        // or it would set the mode and leave the unit off.
        if (v === OFF) { onToggle(accessory.id, 'active', true); return; }
        if (!isActive) onToggle(accessory.id, 'active', false);
        handleModeChange(v);
      };
    } else {
      // A plain thermostat: 0 Off, 1 Heat, 2 Cool, 3 Auto, all one characteristic.
      if (!targetModeChar?.isWritable) return null;
      const named = [1, 2].filter(thermostatOffers);
      const modes = named.length > 0 ? named : [3].filter(thermostatOffers);
      options = [
        ...(thermostatOffers(0) ? [{ value: 0, label: 'Off' }] : []),
        ...modes.map(i => ({ value: i, label: THERMOSTAT_MODES[i], pickedClassName: pickedFill[i] ?? 'bg-slate-500' })),
      ];
      if (options.length < 2) return null;
      picked = options.some(o => o.value === targetMode) ? targetMode : null;
      select = (v) => handleModeChange(v);
    }
    return (
      <WordSegments<number>
        options={options}
        value={picked}
        onSelect={(v) => { if (!isViewOnly) select(v); }}
        disabled={noResponse}
        label={accessory.name}
        pendingKey={accessoryKey(accessory.id)}
        size="tight"
        className={isViewOnly ? 'cursor-not-allowed' : ''}
      />
    );
  })();

  // The room's temperature, big, and where the unit is taking it. This is the
  // reading the review named: it used to be the smallest text on the tile, under
  // a header that said "21° → 21°" in rounded figures.
  const reading: TileReading | undefined = (() => {
    if (currentTemp === null || currentTemp === undefined) return isRunning ? undefined : { value: 'Off' };
    const value = `${Number(currentTemp).toFixed(1)}°`;
    if (!isRunning) return { value, detail: 'Off' };
    if (isActive && targetTemp !== null) {
      // Half degrees are real settings; "21°" for 21.5 would be a different one.
      const target = Number(targetTemp);
      // Apple Home says what it is doing, to a tenth, and colours the number:
      // "Heating to 21.0°" in orange. Waiting, it says what it is set to.
      if (appleHome) {
        const now = Number(isHeaterCooler ? Number(currentHCStateChar?.value) - 1 : currentModeChar?.value);
        const cools = effectiveMode === 'cool';
        const detail = now === 1 ? 'Heating' : now === 2 ? 'Cooling' : inAuto ? 'Auto' : cools ? 'Cool' : 'Heat';
        const color = now === 1 ? APPLE_HEAT : now === 2 ? APPLE_COOL : undefined;
        return { value, detail: `${detail} to ${target.toFixed(1)}°`, color };
      }
      // In Auto nothing on the tile's control is picked, so the words say it.
      return { value, detail: `${inAuto ? 'Auto ' : ''}→ ${Number.isInteger(target) ? target : target.toFixed(1)}°` };
    }
    if (humidity !== null && humidity !== undefined) return { value, detail: `${Math.round(Number(humidity))}%` };
    return { value };
  })();

  return (
    <WidgetCard
      title={accessory.name}
      subtitle={getSubtitle()}
      reading={reading}
      panel="tall"
      // The room alone, centred: the dial under it says the setting, so
      // "→ 21°" beside the number said it twice and pushed it off centre.
      panelReading={currentTemp !== null && currentTemp !== undefined ? { value: appleHome
        ? `Current ${Number(currentTemp).toFixed(1)}°${humidity !== null && humidity !== undefined ? ` · Humidity ${Math.round(Number(humidity))}%` : ''}`
        : `${Number(currentTemp).toFixed(1)}°` } : undefined}
      icon={<DynamicIcon className="h-4 w-4" />}
      multiLineTitle
      isOn={appleHome ? isRunning : isActive}
      isReachable={accessory.isReachable}
      accessory={accessory}
      compact={compact}
      expanded={expanded}
      onExpandToggle={onExpandToggle}
      onDebug={onDebug}

      serviceType={activeServiceType}
      iconStyle={iconStyle}
      // Expanded, the controls stay put when the unit is off — collapsing them
      // left an air conditioner showing nothing but a toggle, and you could not
      // see what it was set to without switching it on first.
      childrenVisible={(isActive || expanded) && hasControls && accessory.isReachable}
      
      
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
        // The words, on a tile: always on a compact one, and on a full-width
        // one while it is off (running, that one lays the panel's mode row
        // out inline, which already says the same). The open panel has its own
        // row with Auto in it, so the corner keeps its switch there.
        tileModeControl && !expanded && (compact || !isActive) ? (
          tileModeControl
        ) : activeChar?.isWritable && (!isActive || noResponse || compact) && !hideHeaderSwitch ? (
          // Expanded, the switch is always here rather than appearing only once
          // the unit is off — the header has to look the same in both states.
          // So is a compact tile's, now that the temperatures it used to show
          // here in that spot ("21° → 21°", rounded) are the tile's reading.
          <div className="flex items-center gap-2">
            <ColoredSwitch
              checked={isActive}
              onCheckedChange={() => {
                if (isViewOnly) return;
                onToggle(accessory.id, 'active', isActive);
                // When turning ON a heater_cooler, also set a default mode if available
                if (!isActive && isHeaterCooler && availableHCModes.length > 0 && targetHCStateChar) {
                  // Set to first available mode (typically Heat or Cool)
                  onSlider(accessory.id, targetHCStateChar.type, availableHCModes[0].index);
                }
              }}
              disabled={noResponse}
              className={isViewOnly ? 'cursor-not-allowed' : ''}
            />
          </div>
        ) : undefined
      }
      className={showDial && !heroDial ? "relative overflow-visible pr-[135px]" : ""}
      heroShape="block"
      hero={heroDial ? renderDial(true) : undefined}
      // The dial is wide; standing it beside the mode row squeezed the labels
      // down to "H…", "C…", "A…". Stack instead: dial, then fan, then modes.
      heroStack
      overlayContent={
        showDial && !heroDial ? renderDial(false) : undefined
      }
    >
      {hasControls && (
        <div className={compact ? "space-y-2" : ""}>
          {/* Full height layout with dial on right */}
          {fullLayout ? (
            <div className="flex flex-col">
              {/* Dial, then fan, then modes — one column, each row full width
                  under a centred dial. The continuous controls stay together and
                  the mode pills anchor the bottom, which is what makes the
                  expanded card read as symmetrical rather than top-heavy.
                  A gap is load-bearing: without one the fan label sits directly
                  on the mode buttons. */}
              <div className={`flex-1 flex ${appleHome && expanded ? 'flex-col-reverse justify-end' : 'flex-col justify-between'} ${expanded ? 'gap-[16px]' : 'gap-2 -mt-1'}`}>
                {/* Fan speed slider */}
                {hasFanControls && (
                  <SliderControl
                    label="Fan"
                    value={Number(fanSpeed) || 50}
                    min={fanSpeedChar?.characteristic?.minValue ?? 0}
                    max={fanSpeedChar?.characteristic?.maxValue ?? 100}
                    step={fanSpeedChar?.characteristic?.stepValue ?? 10}
                    formatValue={(v) => `${Math.round(v)}%`}
                    onCommit={(v) => { if (!isViewOnly) onSlider(accessory.id, 'rotation_speed', v); }}
                    // Present but inert when the unit is off, like the dial.
                    disabled={isViewOnly || noResponse || !isRunning}
                    icon={Fan}
                    compact={!expanded}
                  />
                )}

                {/* Mode selection buttons (including Off) */}
                {(() => {
                  // Build all mode buttons including Off
                  const allButtons: Array<{ key: string; icon: typeof Power; label: string; isSelected: boolean; onClick: () => void }> = [];

                  if (isHeaterCooler) {
                    // Off button - always show when device is on
                    allButtons.push({
                      key: 'off',
                      icon: Power,
                      label: 'Off',
                      // Selected when the unit is off — otherwise a switched-off
                      // air conditioner still showed Cool highlighted.
                      isSelected: !isActive,
                      // Always off, never a toggle: handleToggle writes the
                      // inverse of what it is handed, so passing true forces
                      // false. Pressing Off on a stopped unit turned it on.
                      onClick: () => onToggle(accessory.id, 'active', true),
                    });
                    // Mode buttons - always show available modes
                    availableHCModes.forEach((mode) => {
                      allButtons.push({
                        key: mode.name,
                        icon: mode.icon,
                        label: mode.name,
                        // Only the running unit shows a mode as chosen; stopped,
                        // Off is what is selected.
                        isSelected: isActive && targetMode === mode.index,
                        onClick: () => {
                          // The row is now visible while the unit is off, so a
                          // mode press has to start it — otherwise picking Cool
                          // on a stopped unit set the mode and did nothing.
                          if (!isActive) onToggle(accessory.id, 'active', false);
                          handleModeChange(mode.index);
                        },
                      });
                    });
                  } else {
                    // Thermostat - Off is index 0
                    modeNames.forEach((mode, index) => {
                      if (!thermostatOffers(index)) return;
                      allButtons.push({
                        key: mode,
                        icon: modeIcons[index],
                        label: mode,
                        isSelected: targetMode === index,
                        onClick: () => handleModeChange(index),
                      });
                    });
                  }

                  // Get themed button classes based on icon style - all buttons use widget color
                  const widgetColors = activeServiceType ? getIconColor(activeServiceType) : null;
                  const getButtonClasses = modeButtonClasses;

                  return (
                    <ModeButtons
                      buttons={allButtons}
                      getButtonClasses={getButtonClasses}
                      disabled={noResponse}
                      viewOnly={isViewOnly}
                      large={expanded}
                    />
                  );
                })()}

              </div>
            </div>
          ) : (
            <>
              {/* Fallback: Mode buttons only (when no temp control or compact) */}
              {!compact && (() => {
                // Build all mode buttons including Off
                const allButtons: Array<{ key: string; icon: typeof Power; label: string; isSelected: boolean; onClick: () => void }> = [];

                if (isHeaterCooler) {
                  // Off button
                  allButtons.push({
                    key: 'off',
                    icon: Power,
                    label: 'Off',
                    isSelected: !isActive,
                    // Always off, never a toggle — see the note above.
                    onClick: () => onToggle(accessory.id, 'active', true),
                  });
                  // Mode buttons
                  availableHCModes.forEach((mode) => {
                    allButtons.push({
                      key: mode.name,
                      icon: mode.icon,
                      label: mode.name,
                      isSelected: isActive && targetMode === mode.index,
                      onClick: () => {
                        if (!isActive) {
                          onToggle(accessory.id, 'active', false);
                        }
                        handleModeChange(mode.index);
                      },
                    });
                  });
                } else {
                  modeNames.forEach((mode, index) => {
                    if (!thermostatOffers(index)) return;
                    allButtons.push({
                      key: mode,
                      icon: modeIcons[index],
                      label: mode,
                      isSelected: targetMode === index,
                      onClick: () => handleModeChange(index),
                    });
                  });
                }

                // Get themed button classes based on icon style - all buttons use widget color
                const widgetColors = activeServiceType ? getIconColor(activeServiceType) : null;
                const getButtonClasses = modeButtonClasses;

                return (
                  <ModeButtons
                    buttons={allButtons}
                    getButtonClasses={getButtonClasses}
                    disabled={noResponse}
                    viewOnly={isViewOnly}
                    large={expanded}
                  />
                );
              })()}

              {/* Compact mode: slider fallback */}
              {compact && hasTempControls && (() => {
                const tempChar = targetTempType === 'heating_threshold' ? heatingThresholdChar
                  : targetTempType === 'cooling_threshold' ? coolingThresholdChar
                  : targetTempChar;
                return (
                  <SliderControl
                    label={
                      (isHeaterCooler && targetMode === 0) ? 'Target'
                        : targetTempType === 'heating_threshold' ? 'Heat to'
                        : targetTempType === 'cooling_threshold' ? 'Cool to'
                        : 'Target'
                    }
                    value={Number(targetTemp) || 22}
                    min={tempChar?.characteristic?.minValue ?? 10}
                    max={tempChar?.characteristic?.maxValue ?? 35}
                    step={tempChar?.characteristic?.stepValue ?? 0.5}
                    formatValue={(v) => `${v.toFixed(1)}°C`}
                    onCommit={(v) => { if (!isViewOnly) onSlider(accessory.id, targetTempType, v); }}
                    disabled={isViewOnly || noResponse}
                    iconLeft={Snowflake}
                    iconRight={Flame}
                    compact={compact}
                  />
                );
              })()}
            </>
          )}
        </div>
      )}
    </WidgetCard>
  );
});
