import React, { useLayoutEffect, useRef } from 'react';
import type { AppleCategory, AppleChip } from '@/lib/apple-categories';
import { CATEGORY_SOLID } from './glyphs';

// Pages remount, and the row must not jump back to its start when one is chosen.
let scrolledTo = 0;

/**
 * The row of capsules under the home's name. Each opens its category, and stays
 * there on that page, lit: pressed again it goes back to the home.
 */
export const AppleChips: React.FC<{
  chips: readonly AppleChip[];
  selected?: AppleCategory | null;
  onOpen: (category: AppleCategory) => void;
  onClose?: () => void;
}> = ({ chips, selected, onOpen, onClose }) => {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (row.current) row.current.scrollLeft = scrolledTo; }, []);
  if (chips.length === 0) return null;
  return (
    <div ref={row} className="ah-chips scrollbar-hidden" onScroll={(e) => { scrolledTo = e.currentTarget.scrollLeft; }}>
      {chips.map(({ category, label, value }) => {
        const { Glyph, color } = CATEGORY_SOLID[category];
        const chosen = category === selected;
        return (
          <button key={category} type="button" className="ah-chip" data-category={category} aria-pressed={chosen} onClick={() => (chosen ? onClose?.() : onOpen(category))}>
            <span className="ah-chip-icon" style={{ color: chosen && category === 'speakers' ? '#8e8e93' : color }}><Glyph /></span>
            <span className="ah-chip-words">
              <span className="ah-chip-name">{label}</span>
              {value && <span className="ah-chip-value">{value}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
};
