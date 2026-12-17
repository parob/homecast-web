import React from 'react';
import { ExpandedOverlay } from '@/components/shared/ExpandedOverlay';
import type { useCameraTileExpansion } from '@/hooks/useCameraTileExpansion';

/**
 * Full-size grids need the same wide, floating camera viewer as compact grids.
 *
 * `fill` is for a tile that is not Regular. The div below exists only with
 * compact tiles off, and it sits between the grid cell and the card: left at
 * content height it ends the `h-full` chain a sized tile's height travels down
 * (lib/widget-sizes.ts), and the card stays one row tall in a bigger cell.
 * Off for a Regular tile, which must render exactly as it always has.
 */
export function CameraTileFrame({ preview, fill = false, children }: {
  preview: ReturnType<typeof useCameraTileExpansion>;
  fill?: boolean;
  children: React.ReactElement<{ expanded?: boolean; hero?: React.ReactNode }>;
}) {
  if (!preview.ownsExpansion) return children;
  return <div className={fill ? 'relative h-full' : 'relative'}>
    {React.cloneElement(children, { expanded: false, hero: undefined })}
    <ExpandedOverlay isExpanded={preview.expanded} onClose={preview.close} centred>
      {children}
    </ExpandedOverlay>
  </div>;
}
