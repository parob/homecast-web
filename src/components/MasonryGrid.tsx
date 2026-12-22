import React, { ReactNode, useMemo, useState, useRef, useLayoutEffect } from 'react';
import { useAppleTilePacking } from '@/hooks/useAppleTilePacking';

interface MasonryGridProps {
  /** Place the tiles as Apple Home does. Only while this is a plain grid. */
  packed?: boolean;
  children: ReactNode;
  enabled?: boolean;
  className?: string;
  compact?: boolean;
  style?: React.CSSProperties;
  minColumnWidth?: number;
  /**
   * Called with the CSS-grid element while this is rendering as one (`enabled`
   * false); returns its own undo. See `useGridRowUnit`.
   *
   * Deliberately not a `forwardRef`: the masonry branch is a flex row of
   * columns, not a grid, and handing a caller that element under the same name
   * would invite it to set grid properties on something with no cells. And not
   * a callback ref either: one shared by several grids cannot tell which of
   * them is leaving.
   */
  registerGrid?: (grid: HTMLElement) => () => void;
}

export const MasonryGrid: React.FC<MasonryGridProps> = ({
  children,
  enabled = true,
  className = '',
  compact = false,
  style,
  minColumnWidth = 290,
  registerGrid,
  packed = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const gridElementRef = useRef<HTMLDivElement>(null);
  const [columnCount, setColumnCount] = useState(2);
  useAppleTilePacking(gridElementRef, packed && !enabled);
  const childArray = useMemo(() => React.Children.toArray(children), [children]);

  // Calculate column count based on container width and min column width
  useLayoutEffect(() => {
    if (!enabled) return;

    const updateColumnCount = () => {
      if (!containerRef.current) return;
      const containerWidth = containerRef.current.offsetWidth;
      const gap = compact ? 8 : 12;
      // Calculate how many columns fit with the minimum width
      // Formula: n * minWidth + (n-1) * gap <= containerWidth
      // n * minWidth + n * gap - gap <= containerWidth
      // n * (minWidth + gap) <= containerWidth + gap
      // n <= (containerWidth + gap) / (minWidth + gap)
      const effectiveMinWidth = compact ? 100 : minColumnWidth;
      const maxCols = Math.floor((containerWidth + gap) / (effectiveMinWidth + gap));
      setColumnCount(Math.max(1, maxCols));
    };

    updateColumnCount();

    const resizeObserver = new ResizeObserver(updateColumnCount);
    if (containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    return () => resizeObserver.disconnect();
  }, [enabled, compact, minColumnWidth]);

  useLayoutEffect(() => {
    if (enabled || !registerGrid || !gridElementRef.current) return;
    return registerGrid(gridElementRef.current);
  }, [enabled, registerGrid]);

  // Assign items to columns using round-robin for even distribution
  const columns = useMemo(() => {
    if (!enabled) return [];

    const cols: React.ReactNode[][] = Array.from({ length: columnCount }, () => []);

    // Simple round-robin: item 0 → col 0, item 1 → col 1, etc.
    // This ensures no gaps - items always fill left to right
    let validIndex = 0;
    childArray.forEach((child) => {
      if (!React.isValidElement(child)) return;
      const colIndex = validIndex % columnCount;
      cols[colIndex].push(child);
      validIndex++;
    });

    return cols;
  }, [childArray, columnCount, enabled]);

  // Non-masonry grid mode
  if (!enabled) {
    return (
      <div
        ref={gridElementRef} data-agent-device-grid={registerGrid ? 'true' : undefined}
        className={className}
        style={{
          ...style,
          // Ensure grid respects min-width
          ...(style?.gridTemplateColumns ? {} : {})
        }}
      >
        {children}
      </div>
    );
  }

  const gap = compact ? 8 : 12;

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        display: 'flex',
        gap: `${gap}px`,
        width: '100%',
        maxWidth: '100%',
        boxSizing: 'border-box',
      }}
    >
      {columns.map((columnItems, colIndex) => (
        <div
          key={colIndex}
          style={{
            flex: 1,
            flexBasis: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: `${gap}px`,
            minWidth: 0,
            maxWidth: '100%',
          }}
        >
          {columnItems.map((item, itemIndex) => (
            <div
              key={itemIndex}
              style={{
                width: '100%',
                minWidth: 0,
                maxWidth: '100%',
              }}
            >
              {item}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
