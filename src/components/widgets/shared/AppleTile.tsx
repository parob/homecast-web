import React, { useEffect, useRef, useState } from 'react';
import { appleDiscColor, appleGlyphColor } from '@/lib/app-theme';
import { AppleArt } from './appleArt';

/**
 * The Apple Home theme's tile: icon, name and state in a 54pt row, or two rows
 * tall for climate and the alarm. Sizes are in index.css (`.ah-*`), in px,
 * because they are measured from the Home app and must not follow our rem.
 */
export const AppleGlyph: React.FC<{ serviceType?: string | null; on: boolean; fallback: React.ReactNode; /** On a coloured disc, so white. */ disc?: boolean }> = ({ serviceType, on, fallback, disc }) => {
  // The icon gives a small bounce when the accessory changes, not when it appears.
  const was = useRef(on);
  const [turns, setTurns] = useState(0);
  useEffect(() => {
    if (was.current !== on) setTurns(n => n + 1);
    was.current = on;
  }, [on]);
  return (
    <div key={turns} className={turns ? 'ah-glyph ah-pop' : 'ah-glyph'} style={{ color: disc && on ? '#ffffff' : appleGlyphColor(serviceType, on) }}>
      <AppleArt type={serviceType} fallback={fallback} />
    </div>
  );
};

/** No Response: a warning on the corner of the icon. The tile keeps its last look. */
const Warning = ({ on }: { on: boolean }) => (
  <svg className="ah-warning" viewBox="0 0 20 18" aria-hidden>
    <path d="M10 1.5 18.5 16.5H1.5Z" fill={on ? '#ef9242' : '#ffffff'} stroke={on ? '#ef9242' : '#ffffff'} strokeWidth="2.4" strokeLinejoin="round" />
    <path d="M10 6.5v4.5M10 13.9v.1" stroke={on ? '#ffffff' : '#3a3f42'} strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

interface AppleTileProps {
  title: React.ReactNode;
  /** "Off", "Locked", "Heat → 21°". */
  status: React.ReactNode;
  /** A climate tile's temperature, large, where the icon would be. */
  bigReading?: React.ReactNode;
  /** Its colour, when the unit is heating or cooling. */
  bigColor?: string;
  /** What is lit, for the disc's colour. Absent when the tile is off. */
  litType?: string | null;
  glyph: React.ReactNode;
  tall?: boolean;
  noResponse?: boolean;
  /** The accessory's one-press control. Drawn as the icon, not beside it. */
  control?: React.ReactNode;
}

export const AppleTile: React.FC<AppleTileProps> = ({ title, status, bigReading, bigColor, litType, glyph, tall, noResponse, control }) => (
  <div className={tall ? 'ah-tile ah-tall' : 'ah-tile'} data-ah-tall={tall ? '' : undefined}>
    {tall && bigReading ? (
      <div className={bigColor ? 'ah-big' : 'ah-big tile-ink'} style={bigColor ? { color: bigColor } : undefined}>{bigReading}</div>
    ) : (
      <div className="ah-disc" style={!tall && litType !== undefined ? { backgroundColor: appleDiscColor(litType) } : undefined}>
        {glyph}
        {noResponse && <Warning on={litType !== undefined} />}
        {control && (
          <div className="ah-control" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
            {control}
          </div>
        )}
      </div>
    )}
    <div className="ah-words">
      <h3 className="ah-name">{title}</h3>
      <p className="ah-status" data-tile-reading="">{status}</p>
    </div>
  </div>
);
