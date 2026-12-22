import React from 'react';

export interface AppleTab {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  selected?: boolean;
  onSelect: () => void;
}

/** The Home app's tab bar on a phone: a floating capsule, the chosen tab in a paler one. */
export const AppleTabBar: React.FC<{ tabs: readonly AppleTab[] }> = ({ tabs }) => (
  <nav className="ah-tabs" aria-label="Tabs">
    {tabs.map(({ key, label, icon: Icon, selected, onSelect }) => (
      <button key={key} type="button" className="ah-tab" aria-current={selected ? 'page' : undefined} onClick={onSelect}>
        <Icon />
        <span>{label}</span>
      </button>
    ))}
  </nav>
);
