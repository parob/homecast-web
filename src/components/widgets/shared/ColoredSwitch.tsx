import * as React from "react";
import { Power } from "lucide-react";
import { PowerSegments } from "@/components/ui/power-segments";
import type { TriState } from "./powerState";
import { AppleToggle } from './AppleToggle';
import { useWidgetColors } from '../WidgetCard';

/**
 * The widget's power control: Off | On, wearing the service's colour.
 *
 * It was a switch, and a switch does not say what its two sides mean — once
 * groups said "Off | On" outright, every accessory's bare switch beside them
 * read as the odd one out (Rob, 2026-12-04: "other things still have toggles
 * that don't say off/on"). One component backs every tile's power control,
 * so they all say it the same way.
 *
 * `checked` is kept for the dozen widgets that control one accessory, which can
 * only ever be on or off. `state` is for callers that aggregate — pass it and
 * `checked` is ignored.
 */
interface ColoredSwitchProps {
  checked?: boolean;
  state?: TriState;
  onCheckedChange?: (next: boolean) => void;
  disabled?: boolean;
  'aria-label'?: string;
  /** Detail for the accessible description, e.g. "3 of 8 on". */
  description?: string;
  className?: string;
}

const ColoredSwitch = ({
  checked,
  state,
  onCheckedChange,
  disabled,
  description,
  className,
  'aria-label': ariaLabel,
}: ColoredSwitchProps) => {
  const { colors, iconStyle, pendingKey, tallPanel, applePanel, appleType, appleSwitch, iconControl } = useWidgetColors();

  const resolved: TriState = state ?? (checked ? 'on' : 'off');

  // Apple Home has no words on a tile: the icon is the switch.
  if (iconControl) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={resolved === 'mixed' ? 'mixed' : resolved === 'on'}
        aria-label={ariaLabel ?? 'Power'}
        aria-description={description}
        disabled={disabled}
        onClick={() => onCheckedChange?.(resolved !== 'on')}
      />
    );
  }

  if (applePanel && appleSwitch === 'slab') {
    return (
      <AppleToggle state={resolved} onChange={(next) => onCheckedChange?.(next)} disabled={disabled}
        label={ariaLabel ?? 'Power'} description={description} type={appleType} fallback={<Power aria-hidden />} />
    );
  }

  if (applePanel) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={resolved === 'mixed' ? 'mixed' : resolved === 'on'}
        aria-label={ariaLabel ?? 'Power'}
        aria-description={description}
        disabled={disabled}
        onClick={() => onCheckedChange?.(resolved !== 'on')}
        className={appleSwitch === 'bar' ? 'ah-bar-power' : 'ah-round'}
      >
        <Power aria-hidden />
      </button>
    );
  }

  // Service-type colour only in 'colourful' mode; 'standard' uses the primary.
  return (
    <PowerSegments
      state={resolved}
      onCheckedChange={(next) => onCheckedChange?.(next)}
      disabled={disabled}
      label={ariaLabel}
      description={description}
      checkedColorClass={iconStyle === 'colourful' ? colors.switchBg : 'bg-primary'}
      // The tile's own write: the arc round the control runs with the ring
      // round its icon.
      pendingKey={pendingKey}
      // Under an open panel's control the words are large and share a 200px
      // row, as in the chosen design; on a tile they stay tile-sized.
      size={tallPanel ? 'large' : 'default'}
      className={tallPanel ? `w-[200px] ${className ?? ''}` : className}
    />
  );
};
ColoredSwitch.displayName = "ColoredSwitch";

export { ColoredSwitch };
