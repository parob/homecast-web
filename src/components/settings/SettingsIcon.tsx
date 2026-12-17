import type { ReactNode } from 'react';
import type { HomePageId } from '@/lib/home-settings-sections';
import type { SettingsTab } from '@/lib/settings-nav';

export type SettingsIconName = SettingsTab | Exclude<HomePageId, 'overview'> | 'mac' | 'setup';

const house = <path d="M2 10.5 11 3a1.6 1.6 0 0 1 2 0l9 7.5M4 9v10a2 2 0 0 0 2 2h3.6v-6.5c0-.6.4-1 1-1h2.8c.6 0 1 .4 1 1V21H18a2 2 0 0 0 2-2V9" />;
const radio = <>
  <circle cx="12" cy="12" r="2.5" />
  <path d="M7 7a7 7 0 0 0 0 10M17 7a7 7 0 0 1 0 10M4.2 4a11 11 0 0 0 0 16M19.8 4a11 11 0 0 1 0 16" />
</>;
const rim = <circle cx="12" cy="12" r="9.4" />;

// One outline per destination, shared by the rail, phone index and home menu.
const outlines: Record<SettingsIconName, ReactNode> = {
  homes: house,
  appleHome: house,
  appearance: <>
    {rim}
    <path d="M12 2.6a9.4 9.4 0 0 0 0 18.8Z" stroke="none" fill="currentColor" />
  </>,
  notifications: <path d="M19 10a7 7 0 0 0-14 0c0 4-1.15 5-2.25 6.7-.4.6 0 1.3.6 1.3h17.3c.6 0 1-.7.6-1.3C20.15 15 19 14 19 10ZM10 21q2 1.6 4 0" />,
  agent: <>
    <path d="M9.8 4.1C10.8 9.8 12.6 12 18 13c-5.4 1-7.2 3.2-8.2 9C8.7 16.2 7 14 1.5 13c5.4-1 7.2-3.2 8.3-8.9Z" />
    <path d="M18 1.3c.5 3.1 1.5 4.2 4.4 4.8-2.9.5-3.9 1.6-4.4 4.7-.6-3.1-1.5-4.2-4.5-4.7C16.5 5.5 17.4 4.4 18 1.3Z" />
  </>,
  plan: <>
    <rect x="1.7" y="4.5" width="20.6" height="15" rx="3" />
    <path d="M2 9.2h20M6 15h2.8" />
  </>,
  account: <>
    <circle cx="12" cy="7.6" r="4.4" />
    <path d="M3.3 21.2c.4-4.5 4-6.7 8.7-6.7s8.3 2.2 8.7 6.7" />
  </>,
  integrations: <>
    <rect x="2.3" y="2.3" width="7.3" height="7.3" rx="2" />
    <rect x="14.4" y="14.4" width="7.3" height="7.3" rx="2" />
    <path d="M14 6h2.5a2 2 0 0 1 2 2v2M10 18H7.5a2 2 0 0 1-2-2v-2" />
  </>,
  help: <>
    {rim}
    <path d="M9 9a3 3 0 1 1 4.6 2.6c-1.35.85-1.6 1.3-1.6 2.2M12 17.25v.1" />
  </>,
  sharing: <>
    <circle cx="9" cy="8" r="3.8" />
    <path d="M2 20a7 5.5 0 0 1 14 0M15.9 4.6a3.8 3.8 0 0 1 0 7.1M18 15c2 .6 3.7 2 4 5" />
  </>,
  analytics: <path d="M3 3v17h18M6.5 14 11 9.5l3 2.6 6.5-7" />,
  cameras: <>
    <rect x="2" y="5" width="14.5" height="14" rx="3" />
    <path d="m16.5 10 5-3v10l-5-3" />
  </>,
  mqtt: radio,
  'self-hosted-relay': radio,
  mac: <>
    <rect x="3.5" y="4" width="17" height="13" rx="2" />
    <path d="M1.5 20h21" />
  </>,
  'collection-links': <path d="M2 6a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z" />,
  'unmatched-links': <path d="M9 8H6a4 4 0 0 0 0 8h3m6-8h3a4 4 0 1 1 0 8h-3M7 12h10" />,
  setup: <path d="M6 19a5 5 0 0 1-1-9.9 7 7 0 0 1 13.7 1.8A4 4 0 0 1 18 19Z" />,
};

export function SettingsIcon({ name }: { name: SettingsIconName }) {
  return (
    <svg
      data-settings-icon={name}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {outlines[name]}
    </svg>
  );
}
