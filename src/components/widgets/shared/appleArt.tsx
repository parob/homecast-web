import React from 'react';

/**
 * The Apple Home theme's icons, one per kind of accessory, drawn here on a
 * 24-unit square. They are ours: SF Symbols may not be used outside apps for
 * Apple's own platforms, and this runs in browsers, on Android and on Windows.
 */
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const BULB = (
  <>
    <path d="M12 1.5a6.7 6.7 0 0 0-6.7 6.7c0 2.6 1.3 4.1 2.3 5.7.7 1.1 1 2 1.1 3.1h6.6c.1-1.1.4-2 1.1-3.1 1-1.6 2.3-3.1 2.3-5.7A6.7 6.7 0 0 0 12 1.5Z" />
    <path d="M9 18.3h6v1.5H9zM9.6 20.9h4.8a2.4 2.4 0 0 1-4.8 0Z" />
  </>
);
const FAN = (
  <>
    {[0, 90, 180, 270].map(a => <path key={a} d="M12 11.2c-2.9-1.3-4.6-3.6-4.3-6.2.2-2 1.9-3.2 3.9-3 2.3.3 3.4 2.4 2.8 4.8-.3 1.5-1 2.9-2.4 4.4Z" transform={`rotate(${a} 12 12)`} />)}
    <circle cx="12" cy="12" r="1.7" />
  </>
);
const DROP = <path d="M12 1.8c3.2 4 6.4 7.7 6.4 12a6.4 6.4 0 0 1-12.8 0c0-4.3 3.2-8 6.4-12Z" />;
const THERMOMETER = (
  <>
    <path d="M9.2 13.6V4.8a2.8 2.8 0 0 1 5.6 0v8.8a4.8 4.8 0 1 1-5.6 0Z" {...line} strokeWidth={1.7} />
    <circle cx="12" cy="17.5" r="2.5" />
    <path d="M12 8.5v8" {...line} strokeWidth={1.7} />
  </>
);
const SPEAKER = (
  <>
    <path fillRule="evenodd" d="M12 2.2c5 0 7.6 3.6 7.6 9.8S17 21.8 12 21.8 4.4 18.2 4.4 12 7 2.2 12 2.2Zm0 1.7c-2.5 0-4.3.8-4.3 1.9s1.8 1.9 4.3 1.9 4.3-.8 4.3-1.9-1.8-1.9-4.3-1.9Z" />
  </>
);
const DOOR = (
  <>
    <path fillRule="evenodd" d="M6.5 2h11A1.5 1.5 0 0 1 19 3.5V20.5H5V3.5A1.5 1.5 0 0 1 6.5 2Zm9 9.3a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z" />
    <rect x="3" y="20.5" width="18" height="1.5" rx="0.7" />
  </>
);
const TAP = (
  <>
    <path d="M3 8.5h6.5v-2H7.2V4.6h7.6v1.9h-2.3v2H15a5.5 5.5 0 0 1 5.5 5.5v1.5h-4V14A1.5 1.5 0 0 0 15 12.5H3Z" />
    <path d="M18.5 17.2c1 1.2 1.7 2 1.7 3a1.7 1.7 0 0 1-3.4 0c0-1 .7-1.8 1.7-3Z" />
  </>
);
const SENSOR = (
  <>
    <circle cx="12" cy="12" r="2.6" />
    <path d="M7.4 16.6a6.5 6.5 0 0 1 0-9.2M16.6 7.4a6.5 6.5 0 0 1 0 9.2M4.6 19.4a10.5 10.5 0 0 1 0-14.8M19.4 4.6a10.5 10.5 0 0 1 0 14.8" {...line} strokeWidth={1.8} />
  </>
);

const ART: Record<string, React.ReactNode> = {
  lightbulb: BULB,
  light_sensor: BULB,
  lock: (
    <>
      <path d="M7.1 11V7.6a4.9 4.9 0 0 1 9.8 0V11" fill="none" stroke="currentColor" strokeWidth="2" />
      <rect x="4.6" y="10.4" width="14.8" height="11.4" rx="2.4" />
    </>
  ),
  /** Not a HomeKit type: the lock's other state. */
  lock_open: (
    <>
      <path d="M7.1 11V5.6a4.9 4.9 0 0 1 9.6-1.3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <rect x="4.6" y="10.4" width="14.8" height="11.4" rx="2.4" />
    </>
  ),
  window_covering: (
    <>
      <rect x="2" y="2.5" width="20" height="2.4" rx="0.8" />
      {[6.1, 9.7, 13.3, 16.9].map(y => <rect key={y} x="3.6" y={y} width="16.8" height="2.9" rx="0.5" />)}
      <rect x="2.6" y="20.4" width="18.8" height="1.6" rx="0.8" />
    </>
  ),
  security_system: (
    <>
      <path d="M6.6 18v-6.2a5.4 5.4 0 0 1 10.8 0V18Z" />
      <rect x="4.8" y="19" width="14.4" height="2.4" rx="0.7" />
      <path d="M12 1.6v2.6M4.6 4.7l1.8 1.8M19.4 4.7l-1.8 1.8M1.4 12h2.5M20.1 12h2.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  outlet: <path fillRule="evenodd" d="M5.8 2h12.4A3.8 3.8 0 0 1 22 5.8v12.4a3.8 3.8 0 0 1-3.8 3.8H5.8A3.8 3.8 0 0 1 2 18.2V5.8A3.8 3.8 0 0 1 5.8 2Zm2.6 4.8a1 1 0 0 0-1 1v3.4a1 1 0 0 0 2 0V7.8a1 1 0 0 0-1-1Zm7.2 0a1 1 0 0 0-1 1v3.4a1 1 0 0 0 2 0V7.8a1 1 0 0 0-1-1ZM12 13.6a2.3 2.3 0 0 0-2.3 2.3v1.3h4.6v-1.3a2.3 2.3 0 0 0-2.3-2.3Z" />,
  switch: <path fillRule="evenodd" d="M7.5 1.5h9A2.5 2.5 0 0 1 19 4v16a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 20V4a2.5 2.5 0 0 1 2.5-2.5Zm2.3 5a.8.8 0 0 0-.8.8v9.4c0 .4.4.8.8.8h4.4c.4 0 .8-.4.8-.8V7.3a.8.8 0 0 0-.8-.8Zm.7 1.5h3v4h-3Z" />,
  fan: FAN,
  air_purifier: (
    <>
      <path fillRule="evenodd" d="M8 1.5h8A2.5 2.5 0 0 1 18.5 4v16a2.5 2.5 0 0 1-2.5 2.5H8A2.5 2.5 0 0 1 5.5 20V4A2.5 2.5 0 0 1 8 1.5ZM8.5 5v1.5h7V5Zm0 3.2v1.5h7V8.2Zm0 3.2v1.5h7v-1.5Z" />
    </>
  ),
  humidifier_dehumidifier: DROP,
  humidity_sensor: DROP,
  leak_sensor: DROP,
  thermostat: THERMOMETER,
  heater_cooler: THERMOMETER,
  climate_balanced: THERMOMETER,
  temperature_sensor: THERMOMETER,
  speaker: SPEAKER,
  smart_speaker: SPEAKER,
  door: DOOR,
  contact_sensor: DOOR,
  window: <path fillRule="evenodd" d="M5.5 2h13A1.5 1.5 0 0 1 20 3.5v17a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20.5v-17A1.5 1.5 0 0 1 5.5 2ZM6 4v7h5V4Zm7 0v7h5V4Zm-7 9v7h5v-7Zm7 0v7h5v-7Z" />,
  garage_door: <path fillRule="evenodd" d="M12 1.8 22.5 8v14H1.5V8ZM5 10v2.2h14V10Zm0 3.8V16h14v-2.2Zm0 3.8V22h14v-4.4Z" />,
  valve: TAP,
  faucet: TAP,
  irrigation_system: (
    <>
      <path d="M10.2 12h3.6v10h-3.6z" />
      <path d="M12 9V6.5M8.2 9.3 6.6 7.4M15.8 9.3l1.6-1.9M5.3 11.5 2.5 10.3M18.7 11.5l2.8-1.2M7.5 4.2 6.8 2.6M16.5 4.2l.7-1.6M12 3.6V2" {...line} />
    </>
  ),
  motion_sensor: SENSOR,
  occupancy_sensor: SENSOR,
  smoke_sensor: SENSOR,
  carbon_monoxide_sensor: SENSOR,
  carbon_dioxide_sensor: SENSOR,
  air_quality_sensor: SENSOR,
  stateless_programmable_switch: <path fillRule="evenodd" d="M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5Zm5 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z" />,
  doorbell: (
    <path fillRule="evenodd" d="M10 1.5h4A4.5 4.5 0 0 1 18.5 6v12a4.5 4.5 0 0 1-4.5 4.5h-4A4.5 4.5 0 0 1 5.5 18V6A4.5 4.5 0 0 1 10 1.5Zm2 3a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM12 12a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8Z" />
  ),
};

export const hasAppleArt = (type?: string | null): boolean => !!type && type in ART;

/** The icon for a kind of accessory, or `fallback` for one that has none here. */
export const AppleArt: React.FC<{ type?: string | null; fallback?: React.ReactNode; /** Off: faded, with a bright line through it. */ struck?: boolean }> = ({ type, fallback, struck }) => {
  const art = type ? ART[type] : undefined;
  if (!art) return <>{fallback ?? null}</>;
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      {struck ? (
        <>
          <g opacity={0.5}>{art}</g>
          <path d="m3.5 2.5 17 18.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" fill="none" />
        </>
      ) : art}
    </svg>
  );
};

/** A room's reading, as the Home app marks it: a gauge with what it measures inside. */
export const AppleGauge: React.FC<{ of: 'temperature' | 'humidity' }> = ({ of }) => (
  <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden>
    <path d="M6.1 22.9a11.9 11.9 0 0 1-1.9-15.5M7.7 4.2a11.9 11.9 0 0 1 12.6 0M23.8 7.4a11.9 11.9 0 0 1-1.9 15.5" strokeWidth="2.4" />
    {of === 'temperature' ? (
      <>
        <path d="M12.2 15.2V9.9a1.7 1.7 0 0 1 3.4 0v5.3a3 3 0 1 1-3.4 0Z" strokeWidth="1.3" />
        <path d="M13.9 12v5.6M17.7 9.5h1.6M17.7 12h1.6" strokeWidth="1.3" />
      </>
    ) : (
      <>
        <path d="M8.5 11.5c1.5-1.3 2.9-1.3 4.3 0s2.9 1.3 4.3 0M8.5 14.7c1.2-1.1 2.4-1.2 3.6-.4M8.5 17.9c1.2-1.1 2.4-1.2 3.6-.4" strokeWidth="1.3" />
        <path d="M17 13.3c1.4 1.7 2.2 2.9 2.2 4a2.2 2.2 0 0 1-4.4 0c0-1.1.8-2.3 2.2-4Z" fill="currentColor" stroke="none" />
      </>
    )}
  </svg>
);
