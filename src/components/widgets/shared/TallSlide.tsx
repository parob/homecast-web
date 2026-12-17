import React, { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** The thumb: a rounded square a thumb covers, inside a 128-wide track. */
const THUMB = 104;
const PAD = 12;

/**
 * Slide up to act: a lock's control in an open panel, and Lock up's when the
 * scene opens as a panel.
 *
 * The chosen design (Rob, 2026-12-04) gives every panel one tall control under
 * its reading, so a lock's is the same 128 × 260 pill as a light's and a
 * blind's, and it slides rather than taps: a lock is the one thing in a home
 * you do not want to change by brushing it. It is the horizontal slide on the
 * scene sheets turned on its end, with the same rules: most of the way runs it,
 * a tap only nudges it to show which way, and a click with no pointer behind it
 * (the keyboard, a screen reader) runs it, since neither can slide.
 */
export function TallSlide({ label, hint, workingLabel, working, disabled, onAct, Icon, className }: {
  /** What a slide does, in full: "Unlock Front Door". The thumb's accessible name. */
  label: string;
  /** The words in the track: "Slide up to unlock". */
  hint: React.ReactNode;
  /** Said while it works: "Unlocking…". */
  workingLabel?: string;
  working?: boolean;
  disabled?: boolean;
  onAct: () => void;
  Icon: LucideIcon;
  className?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; dy: number } | null>(null);
  const [y, setY] = useState(0);
  const [spring, setSpring] = useState(false);
  const max = () => Math.max(0, (track.current?.clientHeight ?? 0) - THUMB - PAD * 2);

  // When the work ends, the thumb goes home.
  useEffect(() => {
    if (!working) { setSpring(true); setY(0); }
  }, [working]);

  const pos = working ? max() : y;
  const inert = disabled || working;

  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setSpring(true);
    // Most of the way up a track that has been measured: a track not laid out
    // yet reads 0 tall, and "85% of nothing" must not unlock a door.
    if (max() > 0 && d.dy >= max() * 0.85) { setY(max()); onAct(); return; }
    if (d.dy < 4) { setY(26); window.setTimeout(() => setY(0), 260); } else setY(0);
  };

  return (
    <div
      ref={track}
      data-tall-slide=""
      className={cn(
        'tile-ink relative h-[260px] w-[128px] select-none overflow-hidden rounded-[40px]',
        disabled && 'opacity-50',
        className,
      )}
      style={{ touchAction: 'none' }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* The track: the panel's own ink, faint, so it reads on a dark lock panel
          and on a pale one alike. */}
      <span aria-hidden className="pointer-events-none absolute inset-0 bg-current opacity-[0.12]" />
      <span
        aria-live={working ? 'polite' : undefined}
        className="pointer-events-none absolute inset-x-0 top-[22px] px-3 text-center text-[14px] font-semibold leading-snug opacity-75"
      >
        {working ? workingLabel : hint}
      </span>
      <button
        type="button"
        aria-label={label}
        disabled={inert}
        data-tall-slide-thumb=""
        onPointerDown={(e) => {
          if (inert) return;
          e.stopPropagation();
          drag.current = { start: e.clientY, dy: 0 };
          setSpring(false);
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          d.dy = Math.min(max(), Math.max(0, d.start - e.clientY));
          setY(d.dy);
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onClick={(e) => { e.stopPropagation(); if (e.detail === 0 && !inert) onAct(); }}
        className={cn(
          'absolute grid place-items-center rounded-[34px] bg-white text-slate-900 shadow-md outline-none focus-visible:ring-2 focus-visible:ring-current',
          spring && 'transition-transform duration-300 ease-[cubic-bezier(.2,.9,.3,1.3)]',
          !inert && 'cursor-grab active:cursor-grabbing',
        )}
        style={{ bottom: PAD, left: PAD, width: THUMB, height: THUMB, transform: `translateY(${-pos}px)` }}
      >
        <Icon className="h-[34px] w-[34px]" aria-hidden />
      </button>
    </div>
  );
}
