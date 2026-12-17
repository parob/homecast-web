import React, { useState } from 'react';
import { TILE_THEMES, defaultTheme, tilePalette, type TileAppearance, type ThemeId } from '@/tile-engine';

interface Props {
  appearance?: TileAppearance;
  canReset: boolean;
  custom?: { active: boolean; select: (active: boolean) => void };
  preset?: string;
  program: boolean;
  chart: boolean;
  onChange: (value?: TileAppearance) => void;
}

function luminance(hex: string) {
  const [r,g,b] = [1,3,5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}

function Choices<T extends string>({ label, options, selected, choose }: {
  label: string; options: Record<T, string>; selected: T; choose: (key: T) => void;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-xs font-medium">{label}</legend>
      <div className="flex rounded-xl bg-muted p-1">
        {(Object.keys(options) as T[]).map(key => (
          <button type="button" key={key} aria-pressed={selected === key} onClick={() => choose(key)}
            className="min-h-8 flex-1 rounded-lg px-1 text-xs font-medium text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm">
            {options[key]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function TargetRange({ target, change }: { target?: [number, number]; change: (range?: [number, number]) => void }) {
  const [fields, setFields] = useState(target?.map(String) ?? ['', '']);
  const range = fields.map(Number);
  const valid = fields.every(Boolean) && range.every(Number.isFinite) && range[0] < range[1];
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-xs font-medium">Target range (optional)</legend>
      <div className="flex items-center gap-2">
        {['Low', 'High'].map((label,i) => (
          <input key={label} aria-label={'Target ' + label.toLowerCase()} placeholder={label}
            className="h-9 w-0 flex-1 rounded-lg border bg-background px-2" type="number" step="any" value={fields[i]}
            onChange={event => {
              const next = fields.map((field,j) => i === j ? event.target.value : field);
              setFields(next);
              const [low,high] = next.map(Number);
              change(next.every(Boolean) && Number.isFinite(low) && Number.isFinite(high) && low < high ? [low,high] : undefined);
            }} />
        ))}
        <button type="button" className="text-xs text-primary" onClick={() => { setFields(['','']); change(); }}>Clear</button>
      </div>
      {fields.some(Boolean) && !valid && <p role="status" className="text-xs text-muted-foreground">Enter a low and a higher limit to include a target.</p>}
    </fieldset>
  );
}

export function TileAppearanceEditor({ appearance, canReset, custom, preset, chart, program, onChange }: Props) {
  const [reset, setReset] = useState(0);
  const selectPreset = (value?: TileAppearance) => {
    if (custom?.active) custom.select(false);
    onChange(value);
  };
  const p = tilePalette(appearance, defaultTheme(preset));
  const patch = (edits: TileAppearance) => onChange({ ...appearance, ...edits });
  const faded = [p.start, p.end].some(bg => {
    const a = luminance(bg), b = luminance(p.ink);
    return (Math.max(a,b) + .05) / (Math.min(a,b) + .05) < 4.5;
  });
  return (
    <section className="space-y-3" data-testid="tile-appearance">
      <div className="flex items-baseline justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Appearance</h3>
        {canReset && !custom?.active && <button type="button" className="text-xs font-medium text-primary" onClick={() => { setReset(reset + 1); selectPreset(); }}>Reset appearance</button>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {custom && (
          <button type="button" aria-pressed={custom.active} onClick={() => custom.select(true)}
            className="min-h-11 rounded-xl border bg-muted text-xs font-semibold aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-offset-2 aria-pressed:ring-offset-background">
            Custom
          </button>
        )}
        {(Object.keys(TILE_THEMES) as ThemeId[]).map(theme => {
          const t = TILE_THEMES[theme];
          return (
            <button key={theme} type="button" aria-pressed={!custom?.active && p.theme === theme}
              onClick={() => selectPreset({ theme, target: p.target, detail: appearance?.detail, weight: appearance?.weight, automaticTones: appearance?.automaticTones, caption: appearance?.caption })}
              style={{ background: 'linear-gradient(140deg,' + t.start + ',' + t.end + ')', color: t.ink }}
              className="min-h-11 rounded-xl border border-black/5 text-xs font-semibold aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-offset-2 aria-pressed:ring-offset-background">
              {t.name}
            </button>
          );
        })}
      </div>
      {custom?.active ? (
        <p className="text-xs text-muted-foreground">Choose a preset to preview it. Select Custom to return to your drawing.</p>
      ) : chart && <Choices label="Chart" selected={p.chart} options={{ area: 'Area', bars: 'Bars', dial: 'Dial', original: 'Original' }} choose={value => patch({ chart: value })} />}
      <details className="rounded-xl border px-3">
        <summary className="cursor-pointer py-3 text-sm font-medium">Customise</summary>
        <div className="space-y-4 pb-3">
          {!custom?.active && <>
            <Choices label="Background" selected={p.background} options={{ art: 'Artwork', gradient: 'Gradient', solid: 'Solid' }} choose={value => patch({ background: value })} />
            {p.background === 'art' && !p.classic && (
              <Choices label="Artwork" selected={p.artwork} options={{ hills: 'Hills', sunrise: 'Sunrise', dots: 'Dots', contours: 'Contours' }} choose={value => patch({ artwork: value })} />
            )}
            <div className="flex justify-around gap-1">
              {(['start','end','ink','accent'] as const).map(key => key === 'end' && p.background === 'solid' ? null : (
                <label key={key} className="flex flex-col items-center gap-1 text-xs">
                  <input type="color" className="h-10 w-12 cursor-pointer rounded-lg bg-transparent" value={p[key]} onChange={e => patch({ [key]: e.target.value })} />
                  {{ start: p.background === 'solid' ? 'Fill' : 'Start', end: 'End', ink: 'Text', accent: 'Accent' }[key]}
                </label>
              ))}
            </div>
            {faded && <p role="status" className="text-xs text-muted-foreground">Text may be hard to read against this background.</p>}
            <Choices label="Reading weight" selected={String(p.weight)} options={{ '400': 'Regular', '600': 'Semibold', '700': 'Bold' }} choose={value => patch({ weight: Number(value) as TileAppearance['weight'] })} />
          </>}
          {program && (
            <Choices label="Dashboard caption" selected={appearance?.caption ?? 'auto'} options={{ auto: 'Auto', show: 'Show', hide: 'Hide' }} choose={caption => patch({ caption })} />
          )}
          {!custom?.active && program && preset !== 'note' && (
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={p.automaticTones} onChange={e => patch({ automaticTones: e.target.checked })} />
              Use automatic colours for alerts and night mode
            </label>
          )}
          {!custom?.active && chart && p.chart !== 'original' && <>
            <Choices label="Chart details" selected={p.detail} options={{ all: 'Full', range: 'High & low', simple: 'Minimal' }} choose={value => patch({ detail: value })} />
            {p.detail === 'all' && <TargetRange key={reset} target={p.target} change={target => patch({ target })} />}
            {!preset && <p className="text-xs text-muted-foreground">Chart options apply to a single graph. Programs that combine graphs with other elements keep their own layout.</p>}
          </>}
        </div>
      </details>
    </section>
  );
}
