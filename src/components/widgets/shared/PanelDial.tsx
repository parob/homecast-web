import React, { useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/** The dial's box, and the arc inside it. */
const W = 230;
const H = 210;
const R = 92;
const CX = W / 2;
const CY = 100;
/**
 * 240°, open at the bottom: wide enough an opening for − and + to sit in it,
 * side by side, under the number. A 270° arc put them on its two end caps
 * (Rob, 2026-12-04: "AC / thermostat is misaligned").
 */
const START = 150;
const SWEEP = 240;

const point = (deg: number) => {
  const rad = (deg * Math.PI) / 180;
  return { x: CX + R * Math.cos(rad), y: CY + R * Math.sin(rad) };
};
const arc = (from: number, to: number) => {
  const a = point(from);
  const b = point(to);
  return `M${a.x} ${a.y} A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${b.x} ${b.y}`;
};
const step = (v: number) => Math.round(v * 2) / 2;
const show = (v: number) => (Number.isInteger(v) ? `${v}°` : `${v.toFixed(1)}°`);

/**
 * A thermostat's open-panel control: where it is set to, on a dial, with − and
 * + to nudge it by half a degree.
 *
 * The chosen design (Rob, 2026-12-04) says the room's temperature once, large,
 * above this; so the dial carries only the setting — "Heat to 21°" — where the
 * old one stacked the room's reading over the setting in the middle of the arc.
 * Drag the arc, or press − and +. Each sends one write when it settles.
 */
export function PanelDial({ value, min, max, onChange, label, color, disabled, now }: {
  /** The setting. */
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** What the setting is, above it: "Heat to", "Cool to", "Off". */
  label: string;
  /** The arc's colour: the mode's. */
  color: string;
  disabled?: boolean;
  /** The room, marked as a dot on the arc. */
  now?: number | null;
}) {
  const box = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? value;
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const at = (v: number) => START + (SWEEP * (clamp(v) - min)) / Math.max(1e-6, max - min);

  const fromPointer = (clientX: number, clientY: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0) return shown;
    const x = ((clientX - r.left) / r.width) * W - CX;
    const y = ((clientY - r.top) / r.height) * H - CY;
    let deg = (Math.atan2(y, x) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    // The opening at the bottom belongs to whichever end is nearer.
    if (deg < START - 60) deg += 360;
    const t = Math.min(SWEEP, Math.max(0, deg - START)) / SWEEP;
    return clamp(step(min + t * (max - min)));
  };

  const knob = point(at(shown));
  const dot = now !== null && now !== undefined ? point(at(now)) : null;

  return (
    <div className="tile-ink relative h-[210px] w-[230px]" data-panel-dial="">
      <svg
        ref={box}
        viewBox={`0 0 ${W} ${H}`}
        className={cn('absolute inset-0 h-full w-full overflow-visible', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}
        style={{ touchAction: 'none' }}
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={shown}
        aria-valuetext={`${label} ${show(shown)}`}
        aria-disabled={disabled || undefined}
        onPointerDown={(e) => {
          if (disabled) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setDragging(fromPointer(e.clientX, e.clientY));
        }}
        onPointerMove={(e) => {
          if (dragging === null) return;
          setDragging(fromPointer(e.clientX, e.clientY));
        }}
        onPointerUp={() => {
          if (dragging === null) return;
          if (dragging !== value) onChange(dragging);
          setDragging(null);
        }}
        onPointerCancel={() => setDragging(null)}
        onClick={(e) => e.stopPropagation()}
      >
        <path d={arc(START, START + SWEEP)} stroke="currentColor" strokeOpacity={0.12} strokeWidth={16} fill="none" strokeLinecap="round" />
        {!disabled && <path d={arc(START, at(shown))} stroke={color} strokeWidth={16} fill="none" strokeLinecap="round" />}
        {dot && <circle cx={dot.x} cy={dot.y} r={3.5} fill="currentColor" fillOpacity={0.45} />}
        {!disabled && <circle cx={knob.x} cy={knob.y} r={13} fill="#fff" stroke={color} strokeWidth={3} />}
      </svg>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex h-[200px] flex-col items-center justify-center pb-[46px]">
        <span className="text-[13px] font-semibold opacity-60">{label}</span>
        <span className="text-[50px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{show(shown)}</span>
      </div>
      <div className="absolute inset-x-0 bottom-1 flex justify-center gap-4">
        {(['−', '+'] as const).map(sign => (
          <button
            key={sign}
            type="button"
            aria-label={sign === '+' ? 'Higher' : 'Lower'}
            disabled={disabled || (sign === '+' ? shown >= max : shown <= min)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); onChange(clamp(step(shown + (sign === '+' ? 0.5 : -0.5)))); }}
            className="grid h-11 w-11 place-items-center rounded-full bg-black/[0.08] text-[22px] font-medium transition-colors hover:bg-black/[0.12] active:scale-95 disabled:opacity-40"
          >
            {sign}
          </button>
        ))}
      </div>
    </div>
  );
}
