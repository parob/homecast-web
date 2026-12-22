import { describe, it, expect } from 'vitest';
import { hubLines } from '../home-hub';
import type { HomeKitHome } from '@/native/homekit-bridge';

const home = (extra: Partial<HomeKitHome>): HomeKitHome => ({
  id: 'a', name: 'Beach House', isPrimary: true, roomCount: 1, accessoryCount: 1, isAdmin: true, ...extra,
});

describe('hubLines', () => {
  it('says what is known about each hub', () => {
    const lines = hubLines([
      home({ id: '1', homeHub: 'connected' }),
      home({ id: '2', homeHub: 'disconnected' }),
      home({ id: '3', homeHub: 'none' }),
    ]);
    expect(lines.map(l => [l.key, l.state])).toEqual([['1', 'ok'], ['2', 'stop'], ['3', 'stop']]);
  });

  it('claims nothing for an older app or a state it cannot name', () => {
    expect(hubLines([home({}), home({ id: 'b', homeHub: 'unknown' })])).toEqual([]);
  });

  it('leaves out a home this person can only look at', () => {
    expect(hubLines([home({ isAdmin: false, homeHub: 'none' })])).toEqual([]);
  });
});
