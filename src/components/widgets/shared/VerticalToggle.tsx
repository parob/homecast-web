import React from 'react';
import type { LucideIcon } from 'lucide-react';
import type { TriState } from './powerState';
import { cn } from '@/lib/utils';
import { usePendingWrite } from '@/hooks/usePendingWrite';
import { AppleToggle } from './AppleToggle';
import { useWidgetColors } from '../WidgetCard';

interface VerticalToggleProps {
  checked: boolean;
  /** Aggregate state, when the caller has more than one thing to report. */
  state?: TriState;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  icon?: LucideIcon;
  onLabel?: string;
  offLabel?: string;
  /**
   * What is being switched, e.g. "Kitchen lamps". Only needed when `state` can
   * be mixed: the control is then two buttons that name their own directions,
   * so the thing they act on has to be named by the group around them. On or
   * off, the state word is the accessible name and this is unused.
   */
  label?: string;
  /** Detail for the accessible description, e.g. "3 of 8 on". */
  description?: string;
  /** Track fill for the on state; defaults to the widget primary. */
  activeClassName?: string;
  width?: number;
  height?: number;
}

/**
 * The big On / Off in the expanded panel of an accessory that is simply on or
 * off — Off | On at full size, stood on end, On at the top.
 *
 * It was a rocker: a knob carrying the accessory's icon that rode up and down
 * a coloured track, and said neither word. Once every tile's switch became
 * Off | On, the panel's own control was the one toggle left that did not say
 * what its two ends were (Rob, 2026-12-04). Two big words now: the picked one
 * filled, the other a press away. Sized in px — the expanded panel has a
 * fixed width and must not scale with the text-size preference.
 *
 * Colours come from `currentColor` (`tile-ink`), as `PowerSegments`' do, so
 * the unpicked word takes the panel's ink on any wallpaper.
 */
export const VerticalToggle: React.FC<VerticalToggleProps> = ({
  checked,
  state,
  onChange,
  disabled = false,
  icon: Icon,
  onLabel = 'On',
  offLabel = 'Off',
  label,
  description,
  activeClassName = 'bg-primary',
  width = 96,
  height = 200,
}) => {
  const { pendingKey, applePanel, appleType } = useWidgetColors();
  const descriptionId = React.useId();
  const resolved: TriState = state ?? (checked ? 'on' : 'off');
  // The panel's own accessory: an arc runs round On / Off while its write is
  // on its way, as round the tiles' Off | On.
  const working = usePendingWrite(pendingKey);

  const segment = (value: boolean, word: string) => {
    const picked = value ? resolved === 'on' : resolved === 'off';
    return (
      <button
        type="button"
        aria-pressed={picked}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled && !picked) onChange(value);
        }}
        className={cn(
          'relative z-[1] flex flex-1 flex-col items-center justify-center gap-1.5 rounded-[1.75rem] text-[17px] font-semibold outline-none',
          'transition-[background-color,color,box-shadow] duration-base ease-standard',
          'focus-visible:ring-2 focus-visible:ring-current',
          picked
            ? value ? cn(activeClassName, 'text-white shadow-md') : 'bg-white text-slate-900 shadow-md'
            : 'text-current',
          disabled ? 'cursor-not-allowed' : picked ? 'cursor-default' : 'cursor-pointer active:scale-[0.97]',
        )}
      >
        {/* The accessory's icon rides with On, where the rocker's knob carried it. */}
        {value && Icon && <Icon className="h-6 w-6" strokeWidth={1.75} aria-hidden />}
        {word}
      </button>
    );
  };

  // The Home app's: one tall slab with a knob that fills the half it is in.
  if (applePanel) {
    return (
      <AppleToggle state={resolved} onChange={onChange} disabled={disabled} busy={working}
        label={label ?? 'Power'} description={description} type={appleType} fallback={Icon && <Icon />} />
    );
  }

  return (
    <div className="flex flex-col items-center">
      <div
        role="group"
        aria-label={label}
        aria-describedby={description ? descriptionId : undefined}
        aria-busy={working || undefined}
        className={cn('tile-ink relative flex flex-col gap-1 rounded-[2.25rem] p-1.5', disabled && 'opacity-55 grayscale')}
        style={{ width, height }}
      >
        <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] bg-current opacity-[0.14]" />
        {working && <span aria-hidden data-power-ring="" data-tall="" className="power-ring" />}
        {segment(true, onLabel)}
        {segment(false, offLabel)}
        {description && <span id={descriptionId} className="sr-only">{description}</span>}
      </div>
    </div>
  );
};
