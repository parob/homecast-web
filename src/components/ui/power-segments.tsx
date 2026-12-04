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
  /**
   * Smaller, for a Scenes-row button, where a phone leaves little room; or
   * large, under an open panel's control, where the words share its width.
   */
  size?: "default" | "compact" | "large";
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
  return (
    <WordSegments<boolean>
      // Some on is neither end, so neither word is picked.
      value={state === "on" ? true : state === "off" ? false : null}
      options={[
        { value: false, label: "Off" },
        { value: true, label: "On", pickedClassName: checkedColorClass || "bg-primary" },
      ]}
      onSelect={onCheckedChange}
      disabled={disabled}
      label={label}
      description={description}
      pendingKey={pendingKey}
      pending={pending}
      size={size}
      className={className}
    />
  );
}

/** One word in a `WordSegments` control. */
export interface WordSegment<T> {
  value: T;
  label: string;
  /**
   * The fill when this word is picked, e.g. a light's yellow or a heater's
   * orange; its words turn white on it. Left out, a picked word is white with
   * dark words — how Off has always looked.
   */
  pickedClassName?: string;
}

export interface WordSegmentsProps<T> {
  options: WordSegment<T>[];
  /** The picked word's value, or null when none of them is (some on, Auto). */
  value: T | null;
  onSelect: (next: T) => void;
  disabled?: boolean;
  label?: string;
  description?: string;
  pendingKey?: string;
  pending?: boolean;
  /**
   * `tight` is for three words in a phone tile's corner: Off | Heat | Cool.
   * The same height as `default`, so it lines up with the Off | On on the
   * tile beside it, with smaller type and less padding so it fits beside the
   * icon on a 375pt iPhone.
   */
  size?: "default" | "compact" | "tight" | "large";
  className?: string;
}

/**
 * Words side by side, the picked one filled — Off | On, or Off | Heat | Cool.
 *
 * One control, so every set of words on a tile looks and behaves the same:
 * the track, the arc while a press is on its way, and a press on the word that
 * is already picked writing nothing. Rob, 2026-12-04, choosing an air
 * conditioner's corner: "Off | Heat | Cool, with the current mode picked,
 * whether it is on or off", over icon chips that showed only while it was off.
 */
export function WordSegments<T>({
  options,
  value,
  onSelect,
  disabled = false,
  label,
  description,
  pendingKey,
  pending,
  size = "default",
  className,
}: WordSegmentsProps<T>) {
  const descriptionId = React.useId();
  const tracked = usePendingWrite(pendingKey);
  const working = pending ?? tracked;

  const segment = (option: WordSegment<T>) => {
    const picked = value !== null && Object.is(option.value, value);
    return (
      <button
        key={option.label}
        type="button"
        aria-pressed={picked}
        disabled={disabled}
        // Every control in a tile stops here: the card underneath is itself a
        // press target, and a press that starts here must not become a drag.
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          // A word that is already picked writes nothing.
          if (!disabled && !picked) onSelect(option.value);
        }}
        className={cn(
          "relative z-[1] rounded-full font-semibold leading-none outline-none",
          "transition-[background-color,color,box-shadow] duration-base ease-standard",
          "focus-visible:ring-2 focus-visible:ring-current",
          // Compact is sized to a phone's Scenes-row button: about the old
          // switch's width, so the name beside it keeps the room it had.
          size === "compact" ? "h-[1.1rem] px-[5px] text-[10px]"
            : size === "tight" ? "h-[1.25rem] px-[4px] text-[10.5px]"
            // An open panel's: every word an equal share of the row, at a size
            // a thumb can hit without looking (Rob, 2026-12-04, design A).
            : size === "large" ? "h-[40px] min-w-0 flex-1 px-2 text-[15px]"
            : "h-[1.25rem] px-2 text-[12px]",
          picked
            ? option.pickedClassName
              ? cn(option.pickedClassName, "text-white shadow-sm")
              : "bg-white text-slate-800 shadow-sm"
            : "text-current",
          disabled ? "cursor-not-allowed" : picked ? "cursor-default" : "cursor-pointer active:scale-95",
        )}
      >
        {option.label}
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
        size === "compact" ? "p-[2px]" : size === "large" ? "flex p-[3px]" : "p-0.5",
        disabled && "opacity-50",
        className,
      )}
    >
      {/* The track: the ink itself, faint, so it reads on any surface. */}
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full bg-current opacity-[0.16]" />
      {/* While a press is on its way: an arc running round the control. */}
      {working && <span aria-hidden data-power-ring="" className="power-ring" />}
      {options.map(segment)}
      {description && <span id={descriptionId} className="sr-only">{description}</span>}
    </div>
  );
}
