import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * The natural height of an ordinary 1×1 tile in this grid, in pixels.
 *
 * ## Why this has to be measured rather than computed
 *
 * A Large tile is meant to be exactly **two rows tall, gap included** — "2× the
 * height of the other widgets", which is the only definition that makes it read
 * as four tiles' worth of space rather than merely a big rectangle.
 *
 * CSS cannot express that on its own here. Both dashboard grids size their rows
 * from content, and a tile spanning *both* columns of a two-column phone grid is
 * alone in the rows it spans — so those tracks collapse to the tile's own height
 * and `align-self: stretch` has nothing to stretch into. The first attempt used
 * a fixed `aspect-ratio` instead, which produced the right number at one column
 * width by coincidence and the wrong one everywhere else: 16/9 of a 358px phone
 * column is 201px and two rows is 202px, but 16/9 of a 648px desktop span is
 * 364px against two rows of 288px.
 *
 * Giving the grid an explicit row track fixes it at every width, and the track's
 * value is the one thing only the DOM knows: how tall this grid's ordinary tiles
 * happen to be at this text size, in this mode, with this content.
 *
 * ## What it measures
 *
 * Direct children that are **not** themselves spanning rows — a sized tile must
 * not size the track it is stretching into, which would be circular. The tallest
 * of them, because a track shorter than its content would clip.
 *
 * Returns `null` until there is something to measure, which callers must treat
 * as "leave the grid alone": a grid of nothing but sized tiles has no ordinary
 * tile to be twice the height of, and guessing would be worse than not acting.
 *
 * ## One unit, every grid
 *
 * The dashboard is a grid per room, and they all share this one measurement:
 * ordinary tiles are the same height in every room, and a room holding nothing
 * but a Large camera has no ordinary tile of its own to be twice the height of.
 *
 * So grids **register**, and each registration hands back its own way out. The
 * first version was a single callback ref handed to every room, which cannot
 * tell which grid is leaving: React calls it with `null` for any of them. A
 * hidden room is on screen in Edit Layout and gone at Done, and when it went it
 * took the measurement with it — the Large tile in another room kept its two
 * columns, lost its row track, and fell to the height of its own contents.
 */
export type RegisterGrid = (grid: HTMLElement) => () => void;

export function useGridRowUnit(enabled: boolean): [RegisterGrid, number | null] {
  const [rowUnit, setRowUnit] = useState<number | null>(null);
  const gridsRef = useRef(new Set<HTMLElement>());
  const observedRef = useRef(new Set<Element>());
  const observerRef = useRef<ResizeObserver | null>(null);

  const measure = useCallback(() => {
    // No observer means not armed (or nowhere to observe from): leave the
    // registered grids alone rather than read styles nobody will use.
    const observer = observerRef.current;
    if (!observer) return;
    const present = new Set<Element>();
    let tallest = 0;
    for (const grid of gridsRef.current) {
      present.add(grid);
      for (const child of Array.from(grid.children)) {
        if (!(child instanceof HTMLElement)) continue;
        present.add(child);
        // A spanning tile is excluded: it is the thing being sized, and letting it
        // feed the track it stretches into would chase its own tail — literally.
        // Checking `gridRowEnd` alone does not work and the failure is a runaway:
        // the `grid-row: span 2` shorthand sets *start* to `span 2` and leaves
        // *end* at `auto`, so the sized tile passed the filter, measured itself at
        // 202px, made the track 202px, became 412px, and grew without bound until
        // Playwright gave up waiting for the page to stop moving.
        const rowStyle = getComputedStyle(child);
        const spans = (v: string) => !!v && v !== 'auto' && v !== 'span 1';
        if (spans(rowStyle.gridRowStart) || spans(rowStyle.gridRowEnd)) continue;
        tallest = Math.max(tallest, child.getBoundingClientRect().height);
      }
    }
    // Observe the grids and their children: a tile growing (a longer name
    // wrapping, a status line appearing) changes the unit just as a resize
    // does. Kept in step on every pass, so a tile that arrived since is watched
    // and one that left is let go.
    for (const el of present) if (!observedRef.current.has(el)) observer.observe(el);
    for (const el of observedRef.current) if (!present.has(el)) observer.unobserve(el);
    observedRef.current = present;
    // Round to whole pixels: sub-pixel churn from a font metric would otherwise
    // re-render the grid on every observer callback.
    const next = tallest > 0 ? Math.round(tallest) : null;
    setRowUnit(prev => (prev === next ? prev : next));
  }, []);

  useEffect(() => {
    if (!enabled || typeof ResizeObserver === 'undefined') {
      setRowUnit(null);
      return;
    }
    observerRef.current = new ResizeObserver(measure);
    // Grids register from their own effects, which run before this one.
    measure();
    return () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      observedRef.current = new Set();
    };
  }, [enabled, measure]);

  const register = useCallback<RegisterGrid>((grid) => {
    gridsRef.current.add(grid);
    measure();
    return () => {
      gridsRef.current.delete(grid);
      measure();
    };
  }, [measure]);

  return [register, enabled ? rowUnit : null];
}
