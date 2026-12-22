import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  APPLE_LIGHT_COLOURS, WHITE_STOPS, colourToField, fieldToColour, hsvCss, miredCss, sameColour, type HueSat,
} from './appleColour';
import { miredToKelvin } from './colorTemp';

interface Temperature { mired: number; min: number; max: number }

interface AppleColoursProps {
  colour?: HueSat;
  onColour?: (c: HueSat) => void;
  temperature?: Temperature;
  onTemperature?: (mired: number) => void;
  /** 0–100, or absent for a light that cannot dim. */
  brightness?: number | null;
  onBrightness?: (v: number) => void;
  disabled?: boolean;
}

const stopsOf = (t: Temperature) =>
  Array.from({ length: WHITE_STOPS }, (_, i) => Math.round(t.max - ((t.max - t.min) * i) / (WHITE_STOPS - 1)));

/**
 * The Home app's row of colours under a light: the ones people pick, and a
 * wheel that opens the rest. It ends at the card's right margin and runs off
 * its left edge, so it is laid out from its end.
 */
export const AppleColours: React.FC<AppleColoursProps> = (props) => {
  const { colour, onColour, temperature, onTemperature, disabled } = props;
  const [open, setOpen] = useState(false);

  const dots = colour
    ? APPLE_LIGHT_COLOURS.map(c => ({ key: c.name, label: c.name, css: hsvCss(c.h, c.s), picked: sameColour(c, colour), pick: () => onColour?.({ h: c.h, s: c.s }) }))
    : temperature
      ? stopsOf(temperature).map((mired, i, all) => {
          const step = (temperature.max - temperature.min) / (all.length - 1) / 2;
          return { key: String(mired), label: `${miredToKelvin(mired)}K`, css: miredCss(mired, temperature.min, temperature.max), picked: Math.abs(mired - temperature.mired) < Math.min(step, 8), pick: () => onTemperature?.(mired) };
        })
      : [];
  const current = colour ? hsvCss(colour.h, colour.s) : temperature ? miredCss(temperature.mired, temperature.min, temperature.max) : undefined;
  const own = !dots.some(d => d.picked);

  return (
    <>
      <div className="ah-colours" role="group" aria-label="Colour">
        <button type="button" className="ah-wheel" aria-label="More colours" aria-haspopup="dialog" disabled={disabled}
          data-own={own ? '' : undefined} style={{ ['--c' as string]: current }} onClick={(e) => { e.stopPropagation(); setOpen(true); }} />
        {[...dots].reverse().map(d => (
          <button key={d.key} type="button" aria-label={d.label} aria-pressed={d.picked} disabled={disabled}
            style={{ ['--c' as string]: d.css }} onClick={(e) => { e.stopPropagation(); d.pick(); }} />
        ))}
      </div>
      {/* Mounted only while open, so ✕ goes back to what the light was when it opened. */}
      {open && <ColourSheet {...props} onClose={() => setOpen(false)} />}
    </>
  );
};

const FIELD_RADIUS = 76;
type Tab = 'Colour' | 'Temperature' | 'Swatch';

/** Twelve hues in tints and shades, and a row of whites. */
const SWATCHES: HueSat[][] = [
  Array.from({ length: 12 }, (_, i) => ({ h: 30, s: Math.round((i / 11) * 40) })),
  ...[100, 85, 70, 55, 40, 25].map(s => Array.from({ length: 12 }, (_, i) => ({ h: (195 + i * 30) % 360, s }))),
];

const ColourSheet: React.FC<AppleColoursProps & { onClose: () => void }> = ({
  colour, onColour, temperature, onTemperature, brightness, onBrightness, onClose,
}) => {
  const [before] = useState({ colour, mired: temperature?.mired, brightness });
  const tabs: Tab[] = [...(colour ? ['Colour' as const] : []), ...(temperature ? ['Temperature' as const] : []), ...(colour ? ['Swatch' as const] : [])];
  const [tab, setTab] = useState<Tab>(tabs[0]);
  const [dragged, setDragged] = useState<HueSat | null>(null);
  const [warmth, setWarmth] = useState<number | null>(null);
  const [level, setLevel] = useState<number | null>(null);

  const undo = () => {
    if (before.colour && colour && !(before.colour.h === colour.h && before.colour.s === colour.s)) onColour?.(before.colour);
    else if (before.mired !== undefined && temperature && before.mired !== temperature.mired) onTemperature?.(before.mired);
    if (typeof before.brightness === 'number' && before.brightness !== brightness) onBrightness?.(before.brightness);
    onClose();
  };

  /** Follows the finger and writes once, when it lifts. */
  const drag = <T,>(read: (e: React.PointerEvent, box: DOMRect) => T, show: (v: T | null) => void, commit: (v: T) => void) => ({
    onPointerDown: (e: React.PointerEvent) => { e.currentTarget.setPointerCapture?.(e.pointerId); show(read(e, e.currentTarget.getBoundingClientRect())); },
    onPointerMove: (e: React.PointerEvent) => { if (e.currentTarget.hasPointerCapture?.(e.pointerId)) show(read(e, e.currentTarget.getBoundingClientRect())); },
    onPointerUp: (e: React.PointerEvent) => { commit(read(e, e.currentTarget.getBoundingClientRect())); show(null); },
    onPointerCancel: () => show(null),
  });
  const across = (e: React.PointerEvent, box: DOMRect) => Math.max(0, Math.min(1, (e.clientX - box.left) / Math.max(1, box.width)));
  /** Arrow keys do what a drag does, a step at a time. */
  const keys = (move: (dx: number, dy: number) => void) => (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!by) return;
    e.preventDefault();
    move(by[0], by[1]);
  };

  const shownColour = dragged ?? colour;
  const spot = shownColour ? colourToField(shownColour, FIELD_RADIUS) : null;
  const shownLevel = level ?? brightness ?? 0;
  const mired = warmth ?? temperature?.mired ?? 0;

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent hideCloseButton overlayClassName="ah-sheet-scrim" className="ah-sheet ah-colour-sheet" onClick={(e) => e.stopPropagation()}>
        <header>
          <button type="button" className="ah-sheet-x" aria-label="Cancel" onClick={undo}><X aria-hidden /></button>
          <DialogTitle>Light Colour</DialogTitle>
          <button type="button" className="ah-sheet-ok" aria-label="Done" onClick={onClose}><Check aria-hidden /></button>
        </header>
        <section>
          {tabs.length > 1 && (
            <div className="ah-pick" role="tablist" aria-label="Pick by">
              {tabs.map(t => <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}
            </div>
          )}
          {tab === 'Colour' && colour && spot && (
            <div className="ah-field" role="slider" tabIndex={0} aria-label="Colour" aria-valuenow={shownColour!.h} aria-valuemin={0} aria-valuemax={360}
              aria-valuetext={`Hue ${shownColour!.h}, saturation ${shownColour!.s}%`}
              onKeyDown={keys((dx, dy) => onColour?.({ h: (Math.round(colour.h) + dx * 5 + 360) % 360, s: Math.max(0, Math.min(100, Math.round(colour.s) - dy * 5)) }))}
              {...drag((e, b) => fieldToColour(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2, b.height / 2), (c) => setDragged(c), (c) => onColour?.(c))}>
              <i style={{ left: `calc(50% + ${spot.dx / FIELD_RADIUS} * var(--field-r))`, top: `calc(50% + ${spot.dy / FIELD_RADIUS} * var(--field-r))` }} />
            </div>
          )}
          {tab === 'Temperature' && temperature && (
            <div className="ah-field ah-field-white" role="slider" tabIndex={0} aria-label="Temperature" aria-valuenow={miredToKelvin(mired)} aria-valuemin={miredToKelvin(temperature.max)} aria-valuemax={miredToKelvin(temperature.min)} aria-valuetext={`${miredToKelvin(mired)}K`}
              style={{ backgroundImage: `linear-gradient(to right, ${stopsOf(temperature).map(m => miredCss(m, temperature.min, temperature.max)).join(', ')})` }}
              onKeyDown={keys((dx) => { if (dx) onTemperature?.(Math.max(temperature.min, Math.min(temperature.max, temperature.mired - dx * 10))); })}
              {...drag((e, b) => Math.round(temperature.max - across(e, b) * (temperature.max - temperature.min)), (m) => setWarmth(m), (m) => onTemperature?.(m))}>
              <i style={{ left: `${((temperature.max - mired) / Math.max(1, temperature.max - temperature.min)) * 100}%`, top: '50%' }} />
            </div>
          )}
          {tab === 'Swatch' && colour && (
            <div className="ah-swatches">
              {SWATCHES.flat().map((c, i) => (
                <button key={i} type="button" aria-label={`Hue ${c.h}, saturation ${c.s}%`} aria-pressed={sameColour(c, colour)}
                  style={{ background: hsvCss(c.h, c.s, 100) }} onClick={() => onColour?.(c)} />
              ))}
            </div>
          )}
        </section>
        {typeof brightness === 'number' && onBrightness && (
          <section>
            <h4>Brightness</h4>
            <div className="ah-level-row">
              <div className="ah-level" role="slider" tabIndex={0} aria-label="Brightness" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shownLevel)}
                style={{ ['--v' as string]: shownLevel / 100, ['--c' as string]: colour ? hsvCss(shownColour!.h, shownColour!.s) : temperature ? miredCss(mired, temperature.min, temperature.max) : '#fff' }}
                onKeyDown={keys((dx, dy) => onBrightness(Math.max(0, Math.min(100, Math.round(brightness) + (dx - dy) * 5))))}
                {...drag((e, b) => Math.round(across(e, b) * 100), (v) => setLevel(v), onBrightness)}><i /></div>
              <output>{Math.round(shownLevel)}%</output>
            </div>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
};
