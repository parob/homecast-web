import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRelayReturn, RELAY_RETURN_SPREAD_MS } from './relay-return';

describe('createRelayReturn', () => {
  let hidden = false;
  const refreshHome = vi.fn();
  const refreshHomesList = vi.fn();
  const make = (random = 0.5) =>
    createRelayReturn({ refreshHome, refreshHomesList, isHidden: () => hidden, random: () => random });

  beforeEach(() => { vi.useFakeTimers(); hidden = false; refreshHome.mockClear(); refreshHomesList.mockClear(); });
  afterEach(() => vi.useRealTimers());

  it('waits a moment of its own, then reads the home once however often it flaps', () => {
    const relay = make();
    relay.onStatus('ABC', true);
    relay.onStatus('abc', true);
    vi.advanceTimersByTime(RELAY_RETURN_SPREAD_MS / 2 - 1);
    expect(refreshHome).not.toHaveBeenCalled();
    vi.advanceTimersByTime(RELAY_RETURN_SPREAD_MS);
    expect(refreshHome).toHaveBeenCalledTimes(1);
    expect(refreshHome).toHaveBeenCalledWith('ABC');
    relay.onStatus('abc', true);
    vi.advanceTimersByTime(RELAY_RETURN_SPREAD_MS);
    expect(refreshHome).toHaveBeenCalledTimes(2);
  });

  it('asks nothing of a relay that has gone, only who serves the homes', () => {
    const relay = make();
    relay.onStatus('abc', true);
    relay.onStatus('abc', false);
    vi.advanceTimersByTime(RELAY_RETURN_SPREAD_MS);
    expect(refreshHome).not.toHaveBeenCalled();
    expect(refreshHomesList).toHaveBeenCalledTimes(1);
  });

  it('leaves a hidden app until it is looked at', () => {
    const relay = make();
    hidden = true;
    relay.onStatus('abc', true);
    vi.advanceTimersByTime(RELAY_RETURN_SPREAD_MS);
    expect(refreshHome).not.toHaveBeenCalled();
    hidden = false;
    relay.onVisible();
    relay.onVisible();
    expect(refreshHome).toHaveBeenCalledTimes(1);
  });

  it('does nothing after it is disposed of', () => {
    const relay = make();
    relay.onStatus('abc', true);
    relay.dispose();
    vi.advanceTimersByTime(RELAY_RETURN_SPREAD_MS);
    expect(refreshHome).not.toHaveBeenCalled();
  });
});
