import { useState } from 'react';
import { Fan, Lightbulb, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PowerSegments, WordSegments } from '@/components/ui/power-segments';
import { PanelReading, type TileReading } from '@/components/widgets/shared/TileReading';
import { VerticalSlider } from '@/components/widgets/shared/VerticalSlider';
import { TallSlide } from '@/components/widgets/shared/TallSlide';
import { triState, type TriState } from '@/components/widgets/shared/powerState';
import type { IconColor } from '@/components/widgets/iconColors';
import { getAccessoryDisplayName } from '@/components/widgets/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import {
  blindsOf, blindsWrites, climateOf, climateWrites, levelOf, levelWrites, lockWrites, locksOf, powerWrites,
  type ClimateMode, type SceneKind, type Write,
} from '@/lib/scene-kind';

type Accessory = Omit<HomeKitAccessory, 'category'> & { category?: string };

/** A Homecast scene's own action, where it is the press the panel's main word makes. */
export interface PanelPrimary {
  run: () => void;
  running: boolean;
  runningLabel: string;
}

/** A two-way Homecast scene's Off | On, which is the scene's own toggle. */
export interface PanelPower {
  state: TriState;
  onChange: (next: boolean) => void;
  pendingKey?: string;
}

const MODE_LABEL: Record<ClimateMode, string> = { off: 'Off', heat: 'Heat', cool: 'Cool', auto: 'Auto' };
const MODE_FILL: Partial<Record<ClimateMode, string>> = { heat: 'bg-orange-500', cool: 'bg-sky-500', auto: 'bg-emerald-500' };

/** "All on", "4 of 5 on": a count, or the word when it is all or none. */
function countReading(count: number, total: number, word: string, all: string, none: string, alert?: 'warn'): TileReading {
  if (count >= total) return { value: all };
  if (count <= 0) return { value: none };
  return { value: `${count} of ${total}`, detail: word, alert };
}

/**
 * A scene that controls one kind of accessory, shown as that accessory's open
 * panel working on all of them (Rob, 2026-12-04): the same reading, the same
 * tall control and the same words, so a scene of lights is the light panel and
 * the Lock up scene is the lock's.
 *
 * Where a Homecast scene has a press of its own — Lock up locks, Close all
 * blinds closes, the climate scene turns off, Lights switches on and off — the
 * panel's main word is that press, so the sheet shows the scene's own progress
 * ("Closing…"). Everything else sets each accessory directly.
 */
export function SceneKindPanel({ kind, name, accessories, write, disabled, power, primary, colors }: {
  kind: SceneKind;
  /** The scene's name: what its controls are named for a screen reader. */
  name: string;
  /** The accessories the scene controls. */
  accessories: Accessory[];
  /** Sends writes, one accessory at a time, through the dashboard's writer. */
  write: (writes: Write[]) => void;
  disabled?: boolean;
  power?: PanelPower;
  primary?: PanelPrimary;
  colors: IconColor;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const one = accessories.length === 1;
  const send = (writes: Write[]) => { if (!disabled && writes.length) write(writes); };

  let reading: TileReading;
  let note: string | null = null;
  let control: React.ReactNode = null;
  let words: React.ReactNode = null;

  if (kind === 'light' || kind === 'fan') {
    const r = levelOf(kind, accessories);
    const shown = drag ?? (r.on > 0 ? (r.level ?? 100) : 0);
    reading = drag !== null ? { value: drag > 0 ? `${drag}%` : 'Off' }
      : one ? { value: r.on ? (r.level !== null ? `${r.level}%` : 'On') : 'Off' }
      : countReading(r.on, r.total, 'on', 'All on', 'All off');
    if (!one && drag === null && r.on > 0 && r.on < r.total && r.level !== null) note = `The ones that are on average ${r.level}%`;
    if (r.dimmable) {
      control = (
        <div className="h-[260px] w-[128px]">
          <VerticalSlider
            bare
            value={shown}
            min={0}
            max={100}
            step={1}
            onCommit={(v) => send(levelWrites(kind, accessories, v))}
            onDragChange={setDrag}
            disabled={disabled}
            icon={kind === 'light' ? Lightbulb : Fan}
            label={kind === 'light' ? 'Brightness of all' : 'Speed of all'}
            fillClassName={kind === 'light' ? '' : 'bg-sky-400/80'}
            fillStyle={kind === 'light' ? { backgroundColor: 'hsl(45 95% 58%)' } : undefined}
            trackClassName="bg-black/10"
            className="h-full text-slate-900"
          />
        </div>
      );
    }
    words = (
      <div className="flex justify-center">
      <PowerSegments
        size="large"
        className="w-[200px]"
        state={power?.state ?? triState(r.on, r.total)}
        onCheckedChange={(next) => (power ? power.onChange(next) : send(powerWrites(accessories, next)))}
        pendingKey={power?.pendingKey}
        disabled={disabled}
        label={name}
        checkedColorClass={colors.switchBg}
      />
      </div>
    );
  } else if (kind === 'blinds') {
    const r = blindsOf(accessories, a => getAccessoryDisplayName(a as HomeKitAccessory));
    const coverage = drag ?? r.coverage;
    const left = r.total - r.closed;
    reading = drag !== null || one
      ? (coverage >= 100 ? { value: 'Closed' } : coverage <= 0 ? { value: 'Open' } : { value: `${coverage}%`, detail: 'closed' })
      : countReading(r.closed, r.total, 'closed', 'All closed', r.partial.length ? `0 of ${r.total}` : 'All open');
    if (!one && drag === null && r.partial.length === 1) note = `${r.partial[0].name} is ${r.partial[0].closed}% closed`;
    else if (!one && drag === null && r.partial.length > 1) note = `${r.partial.length} are part-way`;
    control = (
      <div className="h-[260px] w-[128px]">
        <VerticalSlider
          bare
          invert
          commitMode="release"
          value={coverage}
          min={0}
          max={100}
          step={5}
          onCommit={(v) => send(blindsWrites(accessories, 100 - v))}
          onDragChange={setDrag}
          disabled={disabled}
          label="How far all are closed"
          fillClassName="bg-violet-500"
          fillStyle={{ backgroundImage: 'repeating-linear-gradient(to bottom, transparent 0 13px, rgba(0,0,0,0.14) 13px 15px)' }}
          trackClassName="bg-gradient-to-b from-sky-200 to-sky-50"
          className="h-full text-slate-900"
        />
      </div>
    );
    const allOpen = r.closed === 0 && r.partial.length === 0;
    words = (
      <div className="flex gap-2.5">
        <Button
          variant="outline"
          className="h-[46px] flex-1 rounded-2xl border-0 bg-black/[0.08] text-[15px] font-semibold hover:bg-black/[0.12]"
          disabled={disabled || allOpen}
          onClick={() => send(blindsWrites(accessories, 100))}
        >
          {one ? 'Open' : 'Open all'}
        </Button>
        <Button
          className="h-[46px] flex-1 rounded-2xl bg-violet-500 text-[15px] font-semibold text-white hover:bg-violet-500/90"
          disabled={disabled || left === 0 || primary?.running}
          onClick={() => (primary ? primary.run() : send(blindsWrites(accessories, 0)))}
        >
          {primary?.running ? primary.runningLabel : left === 0 ? 'All closed' : one ? 'Close' : `Close ${left} ${left === 1 ? 'blind' : 'blinds'}`}
        </Button>
      </div>
    );
  } else if (kind === 'lock') {
    const r = locksOf(accessories);
    reading = primary?.running ? { value: 'Locking…' }
      : one ? (r.unlocked ? { value: 'Unlocked', alert: 'warn' } : { value: 'Locked' })
      : r.unlocked === 0 ? { value: 'All locked' }
      : { value: `${r.unlocked} of ${r.total}`, detail: 'unlocked', alert: 'warn' };
    // Nothing to slide once every one is locked: the reading says so.
    if (r.unlocked > 0 || primary?.running) {
      const what = one ? '' : ` ${r.unlocked}`;
      control = (
        <TallSlide
          // A count, not a name: the row below already carries "Lock Front Door".
          label={`Lock ${r.unlocked}`}
          hint={<>Slide up to<br />lock{what}</>}
          workingLabel={primary?.runningLabel ?? 'Locking…'}
          working={primary?.running}
          disabled={disabled}
          onAct={() => (primary ? primary.run() : send(lockWrites(accessories)))}
          Icon={Lock}
        />
      );
    }
  } else {
    const r = climateOf(accessories);
    // One unit reads as its own panel does, the room's temperature; the mode
    // is already the picked word under it.
    reading = one
      ? (r.now !== null ? { value: `${r.now.toFixed(1)}°` } : { value: r.mode ? MODE_LABEL[r.mode] : 'Off' })
      : r.running === 0 ? { value: 'All off' } : { value: `${r.running} of ${r.total}`, detail: 'running' };
    // No dial: several units have no single temperature to set. The words
    // apply to all of them; each row below keeps its own.
    words = (
      <WordSegments<ClimateMode>
        size="large"
        className="w-full"
        options={r.offers.map(m => ({ value: m, label: MODE_LABEL[m], pickedClassName: MODE_FILL[m] }))}
        value={r.mode}
        onSelect={(m) => (m === 'off' && primary ? primary.run() : send(climateWrites(accessories, m)))}
        disabled={disabled || primary?.running}
        label={name}
      />
    );
  }

  return (
    <div data-scene-kind-panel={kind} className={cn('mt-4 flex flex-col items-stretch gap-4 rounded-3xl p-5', colors.cardBg)}>
      <div>
        <PanelReading reading={reading} />
        {note && <p className="mt-1 text-center text-[13px] text-muted-foreground">{note}</p>}
      </div>
      {control && <div className="flex justify-center">{control}</div>}
      {words}
    </div>
  );
}
