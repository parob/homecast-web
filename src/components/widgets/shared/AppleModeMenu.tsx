import React from 'react';
import { Check } from 'lucide-react';
import { useWidgetColors } from '../WidgetCard';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

/** The Home app's mode picker: one dark capsule with the mode in it, and a list under it. */
export const AppleModeMenu: React.FC<{
  modes: ReadonlyArray<{ key: string; label: string; isSelected: boolean; onClick: () => void }>;
  disabled?: boolean;
}> = ({ modes, disabled }) => {
  const picked = modes.find(m => m.isSelected);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild plain>
        <button type="button" className="ah-mode" aria-label={`Mode: ${picked?.label ?? 'none'}`} disabled={disabled}>
          <b>{picked?.label ?? 'Mode'}</b>
          <svg viewBox="0 0 10 16" aria-hidden><path d="m1.5 5.5 3.5-3.5 3.5 3.5m-7 5 3.5 3.5 3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent native align="center" className="ah-mode-list">
        {modes.map(m => (
          <DropdownMenuItem key={m.key} role="menuitemradio" aria-checked={m.isSelected} onSelect={() => { if (!m.isSelected) m.onClick(); }}>
            {m.label}
            {m.isSelected && <Check aria-hidden className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** A widget's own row of mode buttons, or the capsule on an opened card in the Apple Home theme. */
export const ModesOnCard: React.FC<React.ComponentProps<typeof AppleModeMenu> & { children: React.ReactNode }> = ({ children, ...menu }) =>
  useWidgetColors().applePanel ? <AppleModeMenu {...menu} /> : <>{children}</>;
