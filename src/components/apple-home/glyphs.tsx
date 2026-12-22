import React from 'react';
import type { AppleCategory } from '@/lib/apple-categories';

/**
 * The Apple Home theme's icons, drawn for Homecast after the ones in the Home
 * app. Not SF Symbols: those may only be used in apps for Apple's platforms.
 * Outlined in the side menu, filled on the chips.
 */
type Glyph = React.FC<{ className?: string }>;
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const outline = (children: React.ReactNode): Glyph => function OutlineGlyph({ className }) {
  return <svg viewBox="0 0 24 24" className={className} aria-hidden {...line}>{children}</svg>;
};
const solid = (children: React.ReactNode): Glyph => function SolidGlyph({ className }) {
  return <svg viewBox="0 0 24 24" className={className} aria-hidden fill="currentColor">{children}</svg>;
};

const BLADE = 'M10.7 10.2C8.3 10.1 4.7 9.7 3.9 6.9 3.1 4 5.2 1.7 7.9 1.5c3.5-.3 5.3 2.1 5.1 4.9-.1 1.6-.8 2.7-2.3 3.8Z';
const blades = [0, 90, 180, 270].map(a => <path key={a} d={BLADE} transform={`rotate(${a} 12 12)`} />);

export const HomeGlyph = outline(<>
  <g transform="translate(-1.2 -1.4) scale(1.1)">
  <path d="M1.7 11.7 11 3.7a1.5 1.5 0 0 1 2 0l9.3 8" />
  <path d="M4.3 10.3v8.9a1.7 1.7 0 0 0 1.7 1.7h12a1.7 1.7 0 0 0 1.7-1.7v-8.9M18.2 7.6V4.3h1.3v4.4" />
  <path d="M9.6 20.5v-5.4a.6.6 0 0 1 .6-.6h3.6a.6.6 0 0 1 .6.6v5.4Z" fill="currentColor" stroke="none" />
  </g>
</>);
export const AutomationGlyph = outline(<>
  <circle cx="12" cy="11.5" r="9" /><path d="m8.2 8.6 3.5 3.6 4.3-4.6" />
  <path d="m4.9 17.6-1.8 3.4h4.6M19.1 17.6l1.8 3.4h-4.6" />
</>);
export const StarGlyph = outline(<path d="m12 2.3 2.7 6.7 7.2.5-5.5 4.7 1.7 7L12 17.4l-6.1 3.8 1.7-7-5.5-4.7 7.2-.5Z" />);
export const RoomGlyph = outline(<>
  <rect x="2.6" y="2.6" width="18.8" height="18.8" rx="2.8" /><path d="M11.8 21.2v-7.3a2 2 0 0 1 2-2h7.4" />
</>);
export const FolderGlyph = outline(<path d="M2.6 18V6.3a2 2 0 0 1 2-2h4.3l2.2 2.4h8.3a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4.6a2 2 0 0 1-2-2Z" />);

export const CATEGORY_OUTLINE: Record<AppleCategory, Glyph> = {
  climate: outline(<>{blades}<circle cx="12" cy="12" r="1.9" /></>),
  lights: outline(<>
    <path d="M12 1.5a6 6 0 0 0-6 6c0 3.7 2.9 5.6 3.2 9.3h5.6c.3-3.7 3.2-5.6 3.2-9.3a6 6 0 0 0-6-6Z" />
    <path d="M9.3 19.5h5.4M10.3 22.2h3.4" />
  </>),
  security: outline(<><path d="M7.5 10.6V7a4.5 4.5 0 0 1 9 0v3.6" /><rect x="5" y="10.6" width="14" height="11" rx="2.2" /></>),
  speakers: outline(<>
    <g opacity="0.5"><path d="M13.5 16.6H1.7a1.5 1.5 0 0 1-1.5-1.5V4.6a1.5 1.5 0 0 1 1.5-1.5h17.6a1.5 1.5 0 0 1 1.5 1.5v3.1M5.7 19.7h7.5" /></g>
    <path d="M17 9.4h5a1.7 1.7 0 0 1 1.7 1.7v8.4a1.7 1.7 0 0 1-1.7 1.7h-5a1.7 1.7 0 0 1-1.7-1.7v-8.4A1.7 1.7 0 0 1 17 9.4Zm2.5 1.9a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm0 3.3a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6Zm0 1.3a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z" fill="currentColor" fillRule="evenodd" stroke="none" />
  </>),
};

export const CATEGORY_SOLID: Record<AppleCategory, { Glyph: Glyph; color: string }> = {
  climate: { color: '#68c8fa', Glyph: solid(<>{blades}<circle cx="12" cy="12" r="2.6" /><circle cx="12" cy="12" r="1.3" fill="#1f4f56" /></>) },
  lights: { color: '#f8d84a', Glyph: solid(<>
    <path d="M12 1a6.5 6.5 0 0 0-6.5 6.5c0 3.9 3 5.7 3.3 9.7h6.4c.3-4 3.3-5.8 3.3-9.7A6.5 6.5 0 0 0 12 1Z" />
    <path d="M8.9 18.5h6.2v1.6H8.9zM9.6 21.3h4.8a2.4 1.9 0 0 1-4.8 0Z" opacity="0.6" />
  </>) },
  security: { color: '#5fd9c4', Glyph: solid(<><path d="M7.3 11V7.1a4.7 4.7 0 0 1 9.4 0V11" fill="none" stroke="currentColor" strokeWidth="1.9" /><rect x="4.5" y="10.3" width="15" height="11.9" rx="2.4" /></>) },
  speakers: { color: '#ffffff', Glyph: solid(<>
    <path d="M1.7 2.6h17.6a1.7 1.7 0 0 1 1.7 1.7v3.7h-4a3.2 3.2 0 0 0-3.2 3.2v5.9H1.7A1.7 1.7 0 0 1 0 15.4V4.3a1.7 1.7 0 0 1 1.7-1.7ZM5.5 18.7h8.3v1.7H5.5Z" opacity="0.5" />
    <path d="M17 9.4h5a1.7 1.7 0 0 1 1.7 1.7v8.4a1.7 1.7 0 0 1-1.7 1.7h-5a1.7 1.7 0 0 1-1.7-1.7v-8.4A1.7 1.7 0 0 1 17 9.4Zm2.5 1.9a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm0 3.3a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6Zm0 1.3a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z" fillRule="evenodd" />
  </>) },
};

export const HomeSolidGlyph = solid(<>
  <path d="M10.9 3.200a1.700 1.700 0 0 1 2.200 0l9.300 8a.9.9 0 0 1-1.200 1.350L12 4.700l-9.200 7.850a.9.9 0 0 1-1.200-1.350Z" />
  <path d="M12 6.500 4.200 13.100v6.300a1.900 1.900 0 0 0 1.900 1.900h3.200v-6a.8.8 0 0 1 .8-.8h3.800a.8.8 0 0 1 .8.8v6h3.200a1.900 1.900 0 0 0 1.900-1.900v-6.300Z" />
  <path d="M17.700 4h2.100v4.500l-2.100-1.800Z" />
</>);
export const AutomationSolidGlyph = solid(<>
  <path fillRule="evenodd" d="M12 1.700a9.800 9.800 0 1 0 0 19.600 9.800 9.800 0 0 0 0-19.600Zm5 6.500a1 1 0 0 0-1.450-1.350l-3.850 4.050-2.900-3a1 1 0 0 0-1.440 1.400l3.640 3.750a1 1 0 0 0 1.440 0Z" />
  <path d="m4 18.200-1.500 2.700a.8.8 0 0 0 .7 1.200h3.700ZM20 18.200l1.500 2.700a.8.8 0 0 1-.7 1.200h-3.700Z" />
</>);
