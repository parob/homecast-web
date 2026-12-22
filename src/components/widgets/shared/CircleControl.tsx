import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { AppleToggle } from './AppleToggle';
import { useWidgetColors } from '../WidgetCard';

interface CircleControlProps {
  /** Icon for the current state — swap it yourself for locked/unlocked etc. */
  icon: LucideIcon;
  /** Drives the filled vs hollow treatment. */
  isActive: boolean;
  /** State in words: "Locked", "Open", "Running". The accessible name. */
  label: string;
  /** Secondary line — battery, time remaining: what the subtitle doesn't say. */
  detail?: string;
  onPress: () => void;
  disabled?: boolean;
  /** Background for the active state; defaults to the widget's primary. */
  activeClassName?: string;
  /** Diameter in px. Fixed, like the rest of the expanded panel. */
  size?: number;
}

/**
 * The big round press-target Apple Home gives a lock or a garage door: one
 * thing to hit.
 *
 * The state is NOT written underneath: all three widgets that use this put the
 * same words in their subtitle — "Locked", "Open", "Running", jammed and
 * mid-move states included — so the panel said it twice in a space the size of
 * a playing card. `detail` stays, because battery and time-remaining are the
 * parts the subtitle doesn't carry.
 *
 * Sized in px rather than rem — the expanded panel has a fixed width, so its
 * controls must not scale with the text-size preference.
 */
export const CircleControl: React.FC<CircleControlProps> = ({
  icon: Icon,
  isActive,
  label,
  detail,
  onPress,
  disabled = false,
  activeClassName = 'bg-primary text-primary-foreground',
  size = 148,
}) => {
  const { applePanel, appleType } = useWidgetColors();
  if (applePanel) {
    return (
      <AppleToggle state={isActive ? 'on' : 'off'} onChange={onPress} disabled={disabled}
        label={label} description={detail} type={appleType} fallback={<Icon />} />
    );
  }
  return (
  <div className="flex flex-col items-center justify-center gap-[10px]">
    <button
      type="button"
      aria-pressed={isActive}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); if (!disabled) onPress(); }}
      className={`flex items-center justify-center rounded-full ring-1 ring-inset ring-black/10 transition-[transform,background-color] duration-fast ease-standard ${
        isActive ? activeClassName : 'bg-white/50 text-foreground'
      } ${disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer hover:brightness-105 active:scale-95'}`}
      style={{ width: size, height: size }}
    >
      <Icon style={{ width: size * 0.36, height: size * 0.36 }} strokeWidth={1.75} />
    </button>
    {/* The same secondary ink as the state line, including on translucent glass. */}
    {detail && <div className="tile-ink-secondary text-[12px] text-center">{detail}</div>}
  </div>
  );
};
