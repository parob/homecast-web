// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useTransit, useTransitFeed } from '../useTransit';
import { __resetTransits, getLastTransitEnd, getTransit } from '@/lib/transit';
import type { HomeKitAccessory } from '@/lib/graphql/types';

/** An accessory a surface built for itself, as the MQTT browser does from a payload. */
const blind = (current: number, target: number, state = 2): HomeKitAccessory => ({
  id: 'homecast/home/room/blind', name: 'Blind', isReachable: true,
  services: [{
    id: 'wc', name: 'Blind', serviceType: 'window_covering',
    characteristics: [
      // Reading before target, on purpose: the feed must still hear the order first.
      { id: 'cp', characteristicType: 'current_position', value: current, isReadable: true, isWritable: false },
      { id: 'ps', characteristicType: 'position_state', value: state, isReadable: true, isWritable: false },
      { id: 'tp', characteristicType: 'target_position', value: target, isReadable: true, isWritable: true },
    ],
  }],
} as unknown as HomeKitAccessory);

const ID = 'homecast/home/room/blind';

beforeEach(() => { __resetTransits(); });

describe('an accessory that never passes the cache', () => {
  it('says nothing about the accessory as it first finds it', () => {
    // A target left over from some earlier order is not a move in progress.
    renderHook(({ accessory }) => useTransitFeed(accessory), { initialProps: { accessory: blind(40, 100) } });
    expect(getTransit(ID, 'target_position')).toBeNull();
  });

  it('hears a move from one render to the next, and its arrival', () => {
    const { rerender } = renderHook(({ accessory }) => useTransitFeed(accessory), { initialProps: { accessory: blind(40, 40) } });
    rerender({ accessory: blind(40, 100) });
    expect(getTransit(ID, 'target_position')).toMatchObject({ target: 100, from: 40, started: false });

    rerender({ accessory: blind(70, 100, 1) });
    expect(getTransit(ID, 'target_position')?.started).toBe(true);

    rerender({ accessory: blind(100, 100, 2) });
    expect(getTransit(ID, 'target_position')).toBeNull();
    expect(getLastTransitEnd(ID, 'target_position')?.reason).toBe('arrived');
  });

  it('hears the order before the reading when both change in one payload', () => {
    const { rerender } = renderHook(({ accessory }) => useTransitFeed(accessory), { initialProps: { accessory: blind(40, 40) } });
    // The first position report and the new target arrive together.
    rerender({ accessory: blind(50, 100, 1) });
    expect(getTransit(ID, 'target_position')).toMatchObject({ target: 100, from: 40, started: true });
  });

  it('re-renders whoever is drawing the accessory', () => {
    const feed = renderHook(({ accessory }) => useTransitFeed(accessory), { initialProps: { accessory: blind(40, 40) } });
    const watcher = renderHook(() => useTransit(ID, 'target_position'));
    expect(watcher.result.current).toBeNull();
    feed.rerender({ accessory: blind(40, 100) });
    expect(watcher.result.current).toMatchObject({ target: 100 });
  });

  it('starts over when it is handed a different accessory', () => {
    const other = { ...blind(40, 100), id: 'homecast/home/room/other' } as HomeKitAccessory;
    const { rerender } = renderHook(({ accessory }) => useTransitFeed(accessory), { initialProps: { accessory: blind(40, 40) } });
    rerender({ accessory: other });
    // Its target differing from the last accessory's is not an order to it.
    expect(getTransit('homecast/home/room/other', 'target_position')).toBeNull();
  });
});
