import React, { useEffect, useRef, useState } from 'react';
import { APPLE_CATEGORY_LABELS, type AppleCategory } from '@/lib/apple-categories';
import { AutomationGlyph, CATEGORY_OUTLINE, HomeGlyph } from './glyphs';

interface RowProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  selected?: boolean;
  onSelect: () => void;
  testId?: string;
  tourId?: string;
  buttonRef?: React.Ref<HTMLButtonElement>;
}

export const AppleMenuRow: React.FC<RowProps> = ({ icon: Icon, label, selected, onSelect, testId, tourId, buttonRef }) => (
  <button ref={buttonRef} type="button" data-testid={testId} data-tour={tourId} data-selected={selected ? '' : undefined} aria-current={selected ? 'page' : undefined} onClick={onSelect} className="ah-row">
    <Icon className="ah-row-icon" />
    <span className="truncate">{label}</span>
  </button>
);

/** A heading that folds what is under it, as the Home app's do. Remembered per device. */
export const AppleMenuSection: React.FC<{ id: string; title: string; children: React.ReactNode }> = ({ id, title, children }) => {
  const key = `homecast-apple-menu-${id}`;
  const [open, setOpen] = useState(() => localStorage.getItem(key) !== 'closed');
  // The rows slide up behind the heading as it closes, and what is below comes
  // up with them. Cut off at the heading only while that is happening, or an
  // open section would trim the Hide badges of the rows at its edge.
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (!moving) return;
    const done = setTimeout(() => setMoving(false), 220);
    return () => clearTimeout(done);
  }, [moving, open]);
  return (
    <section>
      <button type="button" className="ah-menu-heading" aria-expanded={open}
        onClick={() => { localStorage.setItem(key, open ? 'closed' : 'open'); setMoving(true); setOpen(!open); }}>
        <span>{title}</span>
        <svg viewBox="0 0 10 6" aria-hidden><path d="m1 1 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <div className="ah-fold" data-open={open ? '' : undefined} data-moving={moving ? '' : undefined}>
        <div className="ah-fold-clip"><div className="ah-fold-rows">{(open || moving) && children}</div></div>
      </div>
    </section>
  );
};

interface AppleSideMenuProps {
  homeSelected: boolean;
  onHome: () => void;
  automation?: { selected: boolean; onSelect: () => void };
  /** Homecast's own rows, in the slot where Apple keeps Discover. */
  extras?: React.ReactNode;
  categories: readonly AppleCategory[];
  category: AppleCategory | null;
  onCategory: (category: AppleCategory) => void;
  rooms: React.ReactNode;
  /** Below the rooms: collections, and homes still being set up. */
  children?: React.ReactNode;
}

/** The Home app's side menu: Home and Automation, then Categories, then Rooms. */
export const AppleSideMenu: React.FC<AppleSideMenuProps> = ({ homeSelected, onHome, automation, extras, categories, category, onCategory, rooms, children }) => {
  // The chosen row is solid orange while the menu is what was last clicked,
  // and a pale wash once something in the page is — a Mac list with the focus,
  // and without. Followed by press, not by focus: Safari gives a clicked button none.
  const menu = useRef<HTMLElement>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    const follow = (e: Event) => setActive(!!menu.current?.contains(e.target as Node));
    document.addEventListener('pointerdown', follow, true);
    return () => document.removeEventListener('pointerdown', follow, true);
  }, []);
  return (
  <nav ref={menu} className="ah-menu" data-active={active ? '' : undefined} aria-label="Home">
    <AppleMenuRow icon={HomeGlyph} label="Home" selected={homeSelected} onSelect={onHome} tourId="sidebar-home-item" />
    {automation && <AppleMenuRow icon={AutomationGlyph} label="Automation" selected={automation.selected} onSelect={automation.onSelect} testId="sidebar-automations" />}
    {extras}
    {categories.length > 0 && (
      <AppleMenuSection id="categories" title="Categories">
        {categories.map(c => <AppleMenuRow key={c} icon={CATEGORY_OUTLINE[c]} label={APPLE_CATEGORY_LABELS[c]} selected={category === c} onSelect={() => onCategory(c)} testId={`apple-category-${c}`} />)}
      </AppleMenuSection>
    )}
    <AppleMenuSection id="rooms" title="Rooms">{rooms}</AppleMenuSection>
    {children}
  </nav>
  );
};
