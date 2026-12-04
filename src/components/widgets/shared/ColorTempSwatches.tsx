import React from 'react';
import { cn } from '@/lib/utils';

/** Warm to cool, the whites a bulb's colour temperature runs through. */
const WHITES = ['#ffb35c', '#ffcd85', '#ffe2b3', '#fff3e0', '#e6f0ff'];

/** A colour temperature in mireds, said the way people say it: "2700K". */
const kelvin = (mired: number) => `${Math.round(1_000_000 / mired / 50) * 50}K`;

/**
 * Five whites to tap, warm to cool — a light's colour temperature in its open
 * panel.
 *
 * The panel used to carry a gradient slider for this, labelled "Color Temp"
 * with a Kelvin readout. The chosen design (Rob, 2026-12-04) has one tall
 * control per panel, which is brightness, and gives colour temperature these
 * instead: the handful of whites anyone picks between, where the slider asked
 * for a number nobody has an opinion about. They span the bulb's own range.
 *
 * HomeKit counts in mireds, which rise as the light gets warmer, so the stops
 * run from the bulb's maximum down to its minimum.
 */
export function ColorTempSwatches({ value, min, max, onSelect, disabled }: {
  /** The bulb's colour temperature now, in mireds. */
  value: number;
  min: number;
  max: number;
  onSelect: (mired: number) => void;
  disabled?: boolean;
}) {
  const stops = WHITES.map((_, i) => Math.round(max - ((max - min) * i) / (WHITES.length - 1)));
  // The nearest stop is the one picked: a bulb set from Apple Home can sit
  // between two, and showing none picked would say it has no colour at all.
  const nearest = stops.reduce((best, stop, i) => (Math.abs(stop - value) < Math.abs(stops[best] - value) ? i : best), 0);
  return (
    <div role="radiogroup" aria-label="Colour temperature" className="flex items-center justify-between gap-2">
      <p className="w-[34px] text-[12px]">Warm</p>
      {stops.map((mired, i) => (
        <button
          key={mired}
          type="button"
          role="radio"
          aria-checked={i === nearest}
          aria-label={kelvin(mired)}
          title={kelvin(mired)}
          disabled={disabled}
          onClick={(e) => { e.stopPropagation(); if (i !== nearest) onSelect(mired); }}
          className={cn(
            'h-[34px] w-[34px] shrink-0 rounded-full ring-1 ring-black/10 transition-transform active:scale-95 disabled:opacity-50',
            i === nearest && 'ring-2 ring-slate-900 ring-offset-2 ring-offset-white',
          )}
          style={{ backgroundColor: WHITES[i] }}
        />
      ))}
      <p className="w-[34px] text-right text-[12px]">Cool</p>
    </div>
  );
}
