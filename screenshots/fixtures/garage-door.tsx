import React from 'react';
import { createRoot } from 'react-dom/client';
import { GarageDoorWidget } from '../../src/components/widgets/GarageDoorWidget';
import type { HomeKitAccessory } from '../../src/lib/graphql/types';
import '../../src/index.css';

/** The real garage door tile in every state HomeKit gives one, and its open panel. */
const garage = (name: string, values: Record<string, unknown>) => ({
  id: name, homeId: 'home', name, roomName: 'Garage', isReachable: true,
  services: [{
    id: `${name}-door`, name, serviceType: 'garage_door_opener',
    characteristics: Object.entries(values).map(([characteristicType, value]) => ({
      id: characteristicType, characteristicType, value, isReadable: true,
      isWritable: characteristicType.startsWith('target_'),
    })),
  }],
}) as unknown as HomeKitAccessory;

const DOORS: [string, Record<string, unknown>][] = [
  ['Open', { current_door_state: '0', target_door_state: '0' }],
  ['Closed', { current_door_state: '1', target_door_state: '1' }],
  ['Opening', { current_door_state: '2', target_door_state: '0' }],
  ['Closing', { current_door_state: '3', target_door_state: '1' }],
  ['Stopped', { current_door_state: '4', target_door_state: '1' }],
  ['No state', { target_door_state: '1' }],
  ['With a position', { current_position: '40', target_position: '40' }],
];
const PANELS: [string, Record<string, unknown>][] = [
  ['Main door', { current_door_state: '0', target_door_state: '0' }],
  ['Read only', { current_door_state: '1' }],
  ['Unknown', { current_door_state: null, target_door_state: '1' }],
];

const writes: unknown[] = [];
(window as unknown as { writes: unknown[] }).writes = writes;
const props = {
  onToggle: () => {},
  onSlider: (...write: unknown[]) => { writes.push(write); },
  getEffectiveValue: (_id: string, _type: string, value: unknown) => value,
  onExpandToggle: () => {},
  iconStyle: 'colourful' as const,
};

createRoot(document.getElementById('root')!).render(
  <main style={{ background: '#e8ecf1', minHeight: '100vh', padding: 20 }}>
    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}>
      {DOORS.map(([name, values]) => (
        <div key={name} data-tile={name}><GarageDoorWidget accessory={garage(name, values)} compact {...props} /></div>
      ))}
    </div>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 24 }}>
      {PANELS.map(([name, values]) => (
        <div key={name} data-panel={name} style={{ width: 380, maxWidth: '100%' }}><GarageDoorWidget accessory={garage(name, values)} expanded {...props} /></div>
      ))}
    </div>
  </main>,
);
