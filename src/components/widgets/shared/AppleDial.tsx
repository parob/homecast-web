import React, { useRef, useState } from 'react';
import { AppleArt } from './appleArt';

/** The Home app's dial, in its own points: 295 across, a 36pt track, open for a quarter turn at the foot. */
const SIZE = 295;
const TRACK = 36;
const R = (SIZE - TRACK) / 2;
const C = SIZE / 2;
const START = 135;
const SWEEP = 270;

const point = (deg: number) => {
  const rad = (deg * Math.PI) / 180;
  return { x: C + R * Math.cos(rad), y: C + R * Math.sin(rad) };
};
const arc = (from: number, to: number) => {
  const a = point(from);
  const b = point(to);
  return `M${a.x} ${a.y} A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${b.x} ${b.y}`;
};
const half = (v: number) => Math.round(v * 2) / 2;
const show = (v: number) => (Number.isInteger(v) ? `${v}°` : `${v.toFixed(1)}°`);

/**
 * A thermostat's control in the Apple Home theme: drag round the arc, or use
 * the arrow keys. One write when it settles, as PanelDial does.
 */
export function AppleDial({ value, min, max, onChange, label, color, disabled, now, off }: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** "Heat to", for a screen reader. */
  label: string;
  color: string;
  disabled?: boolean;
  /** The room, marked on the arc. */
  now?: number | null;
  /** The unit is off: the word, with the room under it. */
  off?: boolean;
}) {
  const box = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? value;
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const at = (v: number) => START + (SWEEP * (clamp(v) - min)) / Math.max(1e-6, max - min);

  const fromPointer = (clientX: number, clientY: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0) return shown;
    let deg = (Math.atan2(clientY - r.top - r.height / 2, clientX - r.left - r.width / 2) * 180) / Math.PI;
    // The opening at the foot belongs to whichever end is nearer.
    if (deg < START - 45) deg += 360;
    return clamp(half(min + (Math.min(SWEEP, Math.max(0, deg - START)) / SWEEP) * (max - min)));
  };
  const nudge = (by: number) => {
    const next = clamp(half(value + by));
    if (next !== value) onChange(next);
  };

  const knob = point(at(shown));
  const dot = now !== null && now !== undefined ? point(at(now)) : null;
  return (
    <div className="ah-dial" data-panel-dial="" data-dragging={dragging !== null ? '' : undefined}>
      <svg
        ref={box}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        style={{ touchAction: 'none', cursor: disabled ? 'default' : 'pointer' }}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={shown}
        aria-valuetext={`${label} ${show(shown)}`}
        aria-disabled={disabled || undefined}
        onKeyDown={(e) => {
          if (disabled) return;
          const by = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 0.5 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -0.5 : 0;
          if (!by) return;
          e.preventDefault();
          nudge(by);
        }}
        onPointerDown={(e) => {
          if (disabled) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setDragging(fromPointer(e.clientX, e.clientY));
        }}
        onPointerMove={(e) => { if (dragging !== null) setDragging(fromPointer(e.clientX, e.clientY)); }}
        onPointerUp={() => {
          if (dragging === null) return;
          if (dragging !== value) onChange(dragging);
          setDragging(null);
        }}
        onPointerCancel={() => setDragging(null)}
        onClick={(e) => e.stopPropagation()}
      >
        <path d={arc(START, START + SWEEP)} stroke="#000" strokeOpacity={0.3} strokeWidth={TRACK} fill="none" strokeLinecap="round" />
        {!disabled && <path d={arc(START, at(shown))} stroke={color} strokeWidth={TRACK} fill="none" strokeLinecap="round" />}
        {dot && <circle cx={dot.x} cy={dot.y} r={5} fill="#fff" fillOpacity={off ? 1 : 0.7} />}
        {!disabled && <circle cx={knob.x} cy={knob.y} r={15.5} fill="#fff" />}
      </svg>
      <div className="ah-dial-value" data-off={off ? '' : undefined} aria-hidden>
        {off ? 'Off' : show(shown)}
        {now !== null && now !== undefined && <small><AppleArt type="temperature_sensor" />{now.toFixed(1)}°</small>}
      </div>
    </div>
  );
}
