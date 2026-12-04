import { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { IconColor } from '@/components/widgets/iconColors';

/**
 * The big button at the top of a scene's sheet, made for what the scene does
 * (Rob, 2026-12-04, from the "a button for each kind of scene" mock-up):
 *
 * - Lock up and the alarm: **slide to act** — nothing so consequential should
 *   run from a brush of the screen.
 * - Blinds & shades: a card with a little **window whose blind comes down**
 *   (or goes up) while the real ones move.
 * - Everything off and Heating & cooling off: **one big round button**; the
 *   heating one greys over as it turns off.
 * - An Apple Home scene: a **card in the scene's colour**, which stays to run
 *   it again.
 *
 * All of them take the scene's own icon colours (`IconColor.bg`/`text`), the
 * pair the palette already proves legible in both themes. Sizes are in px:
 * the sheet is a fixed-size surface and the root font is 20px, so rem would
 * make these a quarter larger than drawn.
 */

interface ActionProps {
  /** What a press does, in full: "Lock 1 door". The control's accessible name. */
  label: string;
  /** Said while it works: "Locking…". */
  runningLabel: string;
  running: boolean;
  disabled?: boolean;
  onAct: () => void;
  colors: IconColor;
  Icon: LucideIcon;
}

/** A ring running round a round control while it works. */
function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('pointer-events-none absolute animate-spin rounded-full border-[3px] border-transparent border-t-current', className)}
    />
  );
}

const THUMB = 48;
const PAD = 4;

/**
 * Drag the icon across to act. A tap only nudges it the way it goes, so it
 * cannot run by accident; the keyboard (and a screen reader's activation)
 * still runs it, since neither can drag.
 */
export function SlideToAct({ label, hint, runningLabel, running, disabled, onAct, colors, Icon }: ActionProps & {
  /** The words in the track: "Slide to lock 1 door". */
  hint: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; dx: number } | null>(null);
  const [x, setX] = useState(0);
  const [spring, setSpring] = useState(false);
  const max = () => Math.max(0, (track.current?.clientWidth ?? 0) - THUMB - PAD * 2);

  // A run that ends without taking the sheet to "done" (it failed, or there
  // is still something to do) puts the thumb back where it starts.
  useEffect(() => {
    if (!running) { setSpring(true); setX(0); }
  }, [running]);

  const pos = running ? max() : x;
  const inert = disabled || running;

  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setSpring(true);
    // Most of the way along a track that has been measured: a track not yet
    // laid out reads 0 wide, and "85% of nothing" must not run it.
    if (max() > 0 && d.dx >= max() * 0.85) { setX(max()); onAct(); return; }
    // A tap: a nudge that shows which way it goes, then back.
    if (d.dx < 4) { setX(22); window.setTimeout(() => setX(0), 260); } else setX(0);
  };

  return (
    <div
      ref={track}
      // No wider than a phone's: across a desktop dialog the slide became a
      // long bar to drag a mouse along (Rob, 2026-12-04: "really wide").
      className={cn('relative mx-auto mt-4 h-[56px] w-full max-w-[320px] select-none overflow-hidden rounded-full bg-muted', disabled && 'opacity-50')}
      style={{ touchAction: 'pan-y' }}
    >
      <span
        aria-hidden
        className={cn('absolute inset-y-0 left-0 rounded-full opacity-20', colors.bg, spring && 'transition-[width] duration-300')}
        style={{ width: pos + THUMB + PAD * 2 }}
      />
      <span
        aria-live={running ? 'polite' : undefined}
        className={cn('absolute inset-0 grid place-items-center pl-[48px] text-[14px] font-semibold text-muted-foreground', !running && 'scene-slide-hint')}
      >
        {running ? runningLabel : hint}
      </span>
      <button
        type="button"
        aria-label={label}
        disabled={inert}
        data-scene-slide-thumb=""
        onPointerDown={(e) => {
          if (inert) return;
          e.stopPropagation();
          drag.current = { start: e.clientX, dx: 0 };
          setSpring(false);
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          d.dx = Math.min(max(), Math.max(0, e.clientX - d.start));
          setX(d.dx);
        }}
        onPointerUp={end}
        onPointerCancel={end}
        // A click with no pointer behind it is the keyboard or a screen
        // reader, neither of which can slide.
        onClick={(e) => { if (e.detail === 0 && !inert) onAct(); }}
        className={cn(
          'absolute grid place-items-center rounded-full shadow-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          colors.bg, colors.text,
          spring && 'transition-transform duration-300 ease-[cubic-bezier(.2,.9,.3,1.3)]',
          !inert && 'cursor-grab active:cursor-grabbing',
        )}
        style={{ top: PAD, left: PAD, width: THUMB, height: THUMB, transform: `translateX(${pos}px)` }}
      >
        <Icon className="h-[22px] w-[22px]" aria-hidden />
        {running && <Spinner className="-inset-[3px]" />}
      </button>
    </div>
  );
}

/** One big round button, the action's whole point; it can grey over as it works. */
export function RoundAction({ label, runningLabel, running, disabled, onAct, colors, Icon, cools }: ActionProps & {
  /** Fade to grey while it works: heating and cooling going off. */
  cools?: boolean;
}) {
  return (
    <div className="mt-4 flex flex-col items-center gap-2.5 pt-1">
      <button
        type="button"
        aria-label={label}
        disabled={disabled || running}
        onClick={onAct}
        className={cn(
          'relative grid h-[96px] w-[96px] place-items-center rounded-full shadow-lg outline-none transition-[transform,background-color,color] active:scale-95 disabled:cursor-default focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          running && cools ? 'bg-slate-400 text-white duration-[2000ms]' : cn(colors.bg, colors.text),
          disabled && !running && 'opacity-50',
        )}
      >
        <Icon className="h-[40px] w-[40px]" aria-hidden />
        {running && <Spinner className="-inset-[6px] text-muted-foreground/60" />}
      </button>
      <span aria-live={running ? 'polite' : undefined} className="text-[15px] font-semibold">
        {running ? runningLabel : label}
      </span>
    </div>
  );
}

/** The shared shape of the two cards: the scene's colour, the whole width. */
function cardClass(colors: IconColor, disabled?: boolean, running?: boolean) {
  return cn(
    'relative mt-4 flex w-full items-center gap-3 overflow-hidden rounded-[18px] p-[14px] text-left shadow-md outline-none transition-transform active:scale-[0.98] disabled:cursor-default focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
    colors.bg, colors.text,
    disabled && !running && 'opacity-50',
  );
}

/** A little window on the blinds card, whose blind comes down as they close. */
export function BlindsCard({ verb, what, runningLabel, running, opening, disabled, onAct, colors }: Omit<ActionProps, 'label' | 'Icon'> & {
  verb: string;
  what: string;
  /** Opening rather than closing: the blind goes up. */
  opening?: boolean;
}) {
  // Down when closed: at rest a closing card shows it open, and the reverse.
  const shut = opening ? !running : running;
  return (
    <button type="button" aria-label={`${verb} ${what}`} disabled={disabled || running} onClick={onAct} className={cardClass(colors, disabled, running)}>
      <span aria-hidden className="absolute inset-0 bg-gradient-to-br from-white/0 to-white/25" />
      <span aria-hidden className="relative h-[46px] w-[46px] shrink-0 overflow-hidden rounded-[9px] bg-white/20 ring-2 ring-inset ring-white/55">
        <span className="scene-blind absolute inset-x-0 top-0 transition-[height] duration-[2000ms] ease-in-out" style={{ height: shut ? '100%' : '22%' }} />
      </span>
      <span className="relative min-w-0 flex-1">
        <span aria-live={running ? 'polite' : undefined} className="block text-[18px] font-bold leading-tight">{running ? runningLabel : verb}</span>
        <span className="block text-[12px] opacity-85">{what}</span>
      </span>
      {running
        ? <Loader2 className="relative h-5 w-5 animate-spin" aria-hidden />
        : <ArrowRight className="relative h-5 w-5 opacity-85" aria-hidden />}
    </button>
  );
}

/** An Apple Home scene's card: its colour, its icon, run it (again). */
export function RunCard({ verb, what, running, disabled, onAct, colors, Icon }: Omit<ActionProps, 'label' | 'runningLabel'> & {
  /** "Run scene", "Run again", "Running". */
  verb: string;
  /** "Sets 3 accessories". */
  what: string;
}) {
  return (
    <button type="button" disabled={disabled || running} onClick={onAct} className={cn(cardClass(colors, disabled, running), running && 'scene-sweep')}>
      <span aria-hidden className="absolute inset-0 bg-gradient-to-br from-white/0 to-white/25" />
      <span aria-hidden className="relative grid h-[42px] w-[42px] shrink-0 place-items-center rounded-full bg-white/20">
        <Icon className="h-[22px] w-[22px]" />
      </span>
      <span className="relative min-w-0 flex-1">
        <span className="block text-[18px] font-bold leading-tight">{verb}</span>
        <span className="block text-[12px] opacity-85">{what}</span>
      </span>
      {running
        ? <Loader2 className="relative h-5 w-5 animate-spin" aria-hidden />
        : <ArrowRight className="relative h-5 w-5 opacity-85" aria-hidden />}
    </button>
  );
}
