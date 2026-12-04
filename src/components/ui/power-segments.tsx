import * as React from "react";
import { cn } from "@/lib/utils";
import { usePendingWrite } from "@/hooks/usePendingWrite";
import type { TriState } from "@/components/widgets/shared/powerState";

/**
 * Off | On — the control for a set of things: a group tile, a two-way scene.
 *
 * It replaces a three-way switch, whose middle was a darker thumb in a wider
 * track with an invisible line down it: tap the left half for all off, the
 * right half for all on. Nobody could read it (Rob, 2026-12-04, "too
 * complicated"). Two words say both commands outright, and the state is
 * which one is picked. Nothing to decode and nothing to aim at.
 *
 * Some on is neither end, so neither word is picked, and either word is one
 * tap: all off, all on. How many are on is said beside it — the tile's line
 * under the name, the sheet's row — and in the group's description. A badge
 * on On and a count between the words were both built and dropped (Rob,
 * 2026-12-04): the plain control read best. Only an end it is already at
 * writes nothing.
 *
 * Every accessory's power control is this too, through `ColoredSwitch`: a
 * bare switch beside a group's Off | On read as a different, wordless thing
 * (Rob, 2026-12-04). One accessory is never "neither", so one word is always
 * picked.
 *
 * Colours come from `currentColor`, so it takes the ink of whatever it sits
 * on — a tile's white or dark ink, a sheet's foreground — without reading the
 * background context. A tile resolves its ink in `WidgetWrapper`, and a
 * context read here would re-render every group tile on every Dashboard
 * render. The words are the buttons' own text, not spans: `WidgetWrapper`
 * repaints every span inside a tile, which would take the white off "On".
 */
export interface PowerSegmentsProps {
  state: TriState;
  /** true = all on, false = all off. */
  onCheckedChange: (next: boolean) => void;
  disabled?: boolean;
  /** What is being switched, e.g. "Kitchen lights". Names the group. */
  label?: string;
  /** Detail for the accessible description, e.g. "3 of 8 on". */
  description?: string;
  /** The On segment's fill when picked, e.g. a light's yellow. */
  checkedColorClass?: string;
  /**
   * The write this control is waiting on, in the pending-write registry
   * (`accessoryKey`, `groupKey`, `actionKey`). While it is in flight an arc
   * runs round the control — the same signal as the ring round the tile's
   * icon, so the two cannot disagree.
   */
  pendingKey?: string;
  /** Or say so outright, for a caller that knows without the registry. */
  pending?: boolean;
  /** Smaller, for a Scenes-row button, where a phone leaves little room. */
  size?: "default" | "compact";
  className?: string;
}

export function PowerSegments({
  state,
  onCheckedChange,
  disabled = false,
  label,
  description,
  checkedColorClass,
  pendingKey,
  pending,
  size = "default",
  className,
}: PowerSegmentsProps) {
  const descriptionId = React.useId();
  const tracked = usePendingWrite(pendingKey);
  const working = pending ?? tracked;

  const segment = (value: boolean, word: string) => {
    // Picked only at its own end; a press there would change nothing.
    const picked = value ? state === "on" : state === "off";
    return (
      <button
        type="button"
        aria-pressed={picked}
        disabled={disabled}
        // Every control in a tile stops here: the card underneath is itself a
        // press target, and a press that starts here must not become a drag.
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          // An end it is already at writes nothing.
          if (!disabled && !picked) onCheckedChange(value);
        }}
        className={cn(
          "relative z-[1] rounded-full font-semibold leading-none outline-none",
          "transition-[background-color,color,box-shadow] duration-base ease-standard",
          "focus-visible:ring-2 focus-visible:ring-current",
          // Compact is sized to a phone's Scenes-row button: about the old
          // switch's width, so the name beside it keeps the room it had.
          size === "compact" ? "h-[1.1rem] px-[5px] text-[10px]" : "h-[1.25rem] px-2 text-[12px]",
          picked
            ? value
              ? cn(checkedColorClass || "bg-primary", "text-white shadow-sm")
              : "bg-white text-slate-800 shadow-sm"
            : "text-current",
          disabled ? "cursor-not-allowed" : picked ? "cursor-default" : "cursor-pointer active:scale-95",
        )}
      >
        {word}
      </button>
    );
  };

  return (
    <div
      role="group"
      aria-label={label}
      aria-describedby={description ? descriptionId : undefined}
      aria-busy={working || undefined}
      className={cn(
        // `tile-ink`: inside a tile, the words take the tile's ink.
        "tile-ink relative inline-flex shrink-0 items-center rounded-full",
        size === "compact" ? "p-[2px]" : "p-0.5",
        disabled && "opacity-50",
        className,
      )}
    >
      {/* The track: the ink itself, faint, so it reads on any surface. */}
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full bg-current opacity-[0.16]" />
      {/* While a press is on its way: an arc running round the control. */}
      {working && <span aria-hidden data-power-ring="" className="power-ring" />}
      {segment(false, "Off")}
      {segment(true, "On")}
      {description && <span id={descriptionId} className="sr-only">{description}</span>}
    </div>
  );
}
