import { useState, useEffect, useMemo } from 'react';
import { Check, CircleDot, Copy } from 'lucide-react';
import { getAccessoryIcon } from '@/components/AccessoryPicker';
import { cn } from '@/lib/utils';
import { inferServiceType, type DeviceInfo } from './widget-adapter';

const RANGES: Record<string, { min: number; max: number }> = {
  brightness: { min: 0, max: 100 }, color_temp: { min: 50, max: 500 },
  hue: { min: 0, max: 360 }, saturation: { min: 0, max: 100 },
  speed: { min: 0, max: 100 }, target: { min: 0, max: 100 },
  heatTarget: { min: 10, max: 38 }, coolTarget: { min: 10, max: 38 },
  volume: { min: 0, max: 100 }, battery: { min: 0, max: 100 },
};
const BOOLS = new Set(['on', 'active', 'mute', 'motion', 'contact', 'locked']);

// Priority order for the single boolean lifted onto the row.
const BOOL_PRIORITY = ['on', 'active', 'locked', 'mute'];
// Priority order for the single numeric slider lifted onto the row.
// Sensors (battery/temperature/humidity) are deliberately excluded — they're
// read-only, not actionable.
const NUMERIC_PRIORITY = ['brightness', 'speed', 'heatTarget', 'coolTarget', 'target', 'volume'];

export function formatUptime(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function parsePayload(payload: string): Record<string, unknown> | null {
  try { const p = JSON.parse(payload); return (p && typeof p === 'object' && !Array.isArray(p)) ? p : null; }
  catch { return null; }
}

export function pickPrimaryBool(payload: string): string | null {
  const p = parsePayload(payload); if (!p) return null;
  // Only actionable booleans get an inline toggle. Sensor-style booleans
  // (motion, contact) live in BOOLS for type detection but aren't surfaced
  // on the row — they are read-only and shown in the state summary instead.
  for (const k of BOOL_PRIORITY) if (k in p && (typeof p[k] === 'boolean' || p[k] === 0 || p[k] === 1)) return k;
  return null;
}

export function pickPrimaryNumeric(payload: string): string | null {
  const p = parsePayload(payload); if (!p) return null;
  for (const k of NUMERIC_PRIORITY) if (k in p && typeof p[k] === 'number' && RANGES[k]) return k;
  return null;
}

export function getRange(name: string): { min: number; max: number } | undefined {
  return RANGES[name];
}

// Lucide icon for the accessory type derived from the MQTT payload.
// Reuses the same icon map the Dashboard's AccessoryPicker uses, so the
// MQTT browser visually matches the rest of the app.
export function AccessoryTypeIcon({ payload, info, className }: { payload: string; info?: DeviceInfo | null; className?: string }) {
  const Icon = useMemo(() => {
    try {
      const p = JSON.parse(payload);
      if (!p || typeof p !== 'object') return CircleDot;
      // With /info, the accessory's own services — the app picks its icon from
      // exactly these, so the row matches the tile.
      const infoServices = [...new Set(Object.values(info?.keys ?? {}).map(k => k.service).filter((s): s is string => !!s))];
      if (infoServices.length) return getAccessoryIcon({ services: infoServices.map(serviceType => ({ serviceType })) });
      const serviceType = inferServiceType(p as Record<string, unknown>);
      if (serviceType === 'unknown') return CircleDot;
      return getAccessoryIcon({ services: [{ serviceType }] });
    } catch { return CircleDot; }
  }, [payload, info]);
  return <Icon className={className || 'h-3.5 w-3.5 text-muted-foreground shrink-0'} />;
}

// --- Reusable inline primitives -----------------------------------------

export function InlineToggle({ name, value, onPublish, compact }: { name: string; value: unknown; onPublish: (k: string, v: unknown) => void; compact?: boolean }) {
  const [localVal, setLocalVal] = useState<boolean>(value === true || value === 1);
  useEffect(() => { setLocalVal(value === true || value === 1); }, [value]);
  const stop = (e: React.MouseEvent | React.TouchEvent) => { e.stopPropagation(); };
  const size = compact ? 'w-8 h-[16px]' : 'w-9 h-[18px]';
  const knob = compact ? 'w-[12px] h-[12px]' : 'w-[14px] h-[14px]';
  const knobOn = compact ? 'left-[18px]' : 'left-[19px]';
  const knobOff = 'left-[2px]';
  return (
    <button onClick={(e) => { stop(e); const nv = !localVal; setLocalVal(nv); onPublish(name, nv); }}
      onMouseDown={stop}
      title={name}
      className={`relative ${size} rounded-full transition-colors shrink-0 ${localVal ? 'bg-green-500' : 'bg-muted-foreground/30'}`}>
      <span className={`absolute top-[2px] ${knob} rounded-full bg-white shadow transition-transform ${localVal ? knobOn : knobOff}`} />
    </button>
  );
}

// --- Detail-panel editor (uses the inline primitives) -------------------

export function PropertyEditor({ payload, onPublish }: { payload: string; onPublish: (k: string, v: unknown) => void }) {
  let props: Record<string, string | number | boolean> = {};
  try { props = JSON.parse(payload); } catch { return <p className="text-xs text-muted-foreground">Cannot parse</p>; }
  return <div className="space-y-1">{Object.entries(props).map(([k, v]) => <PropRow key={k} name={k} value={v} onPublish={onPublish} />)}</div>;
}

function PropRow({ name, value, onPublish }: { name: string; value: string | number | boolean; onPublish: (k: string, v: unknown) => void }) {
  const [localVal, setLocalVal] = useState(value);
  useEffect(() => { setLocalVal(value); }, [value]);

  const isBool = BOOLS.has(name) || typeof value === 'boolean';
  const isNum = typeof value === 'number' && !isBool;
  const range = RANGES[name];

  if (isBool) {
    return (
      <div className="flex items-center justify-between py-0.5">
        <span className="text-xs text-muted-foreground">{name}</span>
        <InlineToggle name={name} value={value} onPublish={onPublish} />
      </div>
    );
  }

  if (isNum && range) {
    return (
      <div className="flex items-center gap-2 py-0.5">
        <span className="text-xs text-muted-foreground w-20 shrink-0">{name}</span>
        <input type="range" min={range.min} max={range.max} value={Number(localVal)}
          onChange={(e) => setLocalVal(Number(e.target.value))}
          onMouseUp={() => onPublish(name, localVal)}
          onTouchEnd={() => onPublish(name, localVal)}
          className="flex-1 h-1 accent-primary cursor-pointer" />
        <input type="number" value={Number(localVal)} min={range.min} max={range.max}
          onChange={(e) => setLocalVal(Number(e.target.value))}
          onBlur={() => onPublish(name, localVal)}
          onKeyDown={(e) => { if (e.key === 'Enter') onPublish(name, localVal); }}
          className="w-12 text-[11px] font-mono text-right bg-background border rounded px-1 py-0.5 outline-none focus:border-primary" />
      </div>
    );
  }

  if (isNum) {
    return (
      <div className="flex items-center justify-between py-0.5">
        <span className="text-xs text-muted-foreground">{name}</span>
        <input type="number" value={Number(localVal)} onChange={(e) => setLocalVal(Number(e.target.value))}
          onBlur={() => onPublish(name, localVal)}
          onKeyDown={(e) => { if (e.key === 'Enter') onPublish(name, localVal); }}
          className="w-16 text-[11px] font-mono text-right bg-background border rounded px-1 py-0.5 outline-none focus:border-primary" />
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between py-0.5">
      <span className="text-xs text-muted-foreground">{name}</span>
      <input type="text" value={String(localVal)} onChange={(e) => setLocalVal(e.target.value)}
        onBlur={() => onPublish(name, localVal)}
        onKeyDown={(e) => { if (e.key === 'Enter') onPublish(name, localVal); }}
        className="w-28 text-[11px] font-mono bg-background border rounded px-1 py-0.5 outline-none focus:border-primary" />
    </div>
  );
}

/** The home and room a row already sits under — the headers on screen above it. */
export interface PathContext { home?: string; room?: string }

/**
 * A topic's path, minus only the segments a header above it already shows.
 *
 * It used to drop home and room together whenever a row was nested at all, so
 * with room grouping off every accessory lost its room, and a group header
 * printed its bare slug in every layout — with grouping off entirely, nothing
 * said which home or room a group was in. A segment is now hidden only when it
 * *equals* the header's, which also keeps the room on a group member that lives
 * in a different room from its group.
 */
export function TopicPath({ topic, known, full }: { topic: string; known?: PathContext; full?: boolean }) {
  const p = topic.split('/');
  if (p[0] !== 'homecast' || p.length < 3) return <>{topic}</>;
  // homecast/{home}/{accessory} — an accessory that belongs to the home rather
  // than to a room, so there is no room segment to colour.
  const room = p.length >= 4 ? p[2] : null;
  const name = p.slice(room === null ? 2 : 3).join('/');
  const showHome = known?.home !== p[1];
  const showRoom = room !== null && known?.room !== room;
  return (
    <>
      {/* The plain list: the topic exactly as a subscriber sees it. */}
      {full && <span className="text-muted-foreground">{p[0]}/</span>}
      {showHome && <span className="text-muted-foreground">{p[1]}/</span>}
      {showRoom && <span className="text-muted-foreground">{room}/</span>}
      <span>{name}</span>
    </>
  );
}

/** "14:32:07" — the time a message arrived in this browser. */
export function formatClock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/**
 * A payload as `key value` pairs on one line. Keys are muted, values are the
 * raw values a subscriber gets — `true` is the only one given a colour, so a
 * row can be read for "is it on" without the line turning into confetti.
 * Anything that is not a JSON object is shown as the text it is.
 */
export function StateSummary({ payload }: { payload: string }) {
  let obj: unknown;
  try { obj = JSON.parse(payload); } catch { return <>{payload}</>; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return <>{payload}</>;
  const entries = Object.entries(obj as Record<string, unknown>);
  if (entries.length === 0) return null;
  return (
    <>
      {entries.map(([k, v]) => (
        <span key={k} className="mr-3.5 last:mr-0">
          <span className="text-muted-foreground">{k}</span>{' '}
          {v === true
            ? <span className="text-green-700 dark:text-green-400">true</span>
            : <span>{v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>}
        </span>
      ))}
    </>
  );
}

/** Message time. Green for the first seconds after an update, then it settles
 *  — keyed on the timestamp so each update restarts it without remounting the
 *  row (which would drop keyboard focus from the row being read). */
export function FreshTime({ timestamp, className }: { timestamp: number; className?: string }) {
  const fresh = Date.now() - timestamp < 8000;
  return (
    <span key={fresh ? timestamp : 'settled'} className={cn('tabular-nums', fresh && 'animate-mqtt-fresh', className)}>
      {formatClock(timestamp)}
    </span>
  );
}

export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h3 className={cn('text-[11px] font-semibold uppercase tracking-wider text-muted-foreground', className)}>{children}</h3>;
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
      // The clipboard API is absent outside a secure context (a relay reached over plain HTTP).
      onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => {}); }}
      className="shrink-0 rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-green-600 dark:text-green-400" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

/** One thing sent to a `/set` topic from this browser. */
export interface PublishEntry { topic: string; payload: string; timestamp: number }
