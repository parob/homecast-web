import { describe, expect, it } from 'vitest';
import { canEditAccessories, connectedThrough, connectionWords, type ConnectionWordsInput } from '../home-connection-words';
import type { HomeServing } from '@/server/home-serving';

const served = (over: Partial<HomeServing> = {}): HomeServing => ({
  state: 'served', by: 'mac-1', kind: 'self_hosted', since: null, graceEndsAt: null, ...over,
});

const base: ConnectionWordsInput = {
  serving: served(),
  quality: 'good',
  thisDevice: 'this-mac',
  deviceNoun: 'iPhone',
  managed: false,
  cloudHome: false,
  relayOwnerEmail: null,
  ownerEmail: null,
  selfEmail: 'alex@example.com',
  shared: false,
  community: false,
  now: Date.parse('2026-12-03T10:00:00Z'),
};
const words = (over: Partial<ConnectionWordsInput> = {}) => connectionWords({ ...base, ...over });

describe('what a home is connected through', () => {
  it('is your Mac when one of yours serves it', () => {
    expect(words()).toEqual({ through: 'Your Mac', status: 'Online', note: null });
    expect(connectedThrough({ ...base, relayOwnerEmail: 'ALEX@example.com' })).toBe('Your Mac');
  });

  it('is this Mac when this is the one serving', () => {
    expect(connectedThrough({ ...base, serving: served({ by: 'this-mac' }) })).toBe('This Mac');
  });

  it('is Homecast Cloud when the cloud serves it', () => {
    expect(connectedThrough({ ...base, serving: served({ kind: 'cloud' }) })).toBe('Homecast Cloud');
  });

  it("is someone else's Mac, by whose it is, in a home shared with you", () => {
    expect(connectedThrough({ ...base, shared: true, ownerEmail: 'jo@example.com' })).toBe("jo@example.com's Mac");
    expect(connectedThrough({ ...base, relayOwnerEmail: 'sam@example.com' })).toBe("sam@example.com's Mac");
    expect(connectedThrough({ ...base, shared: true })).toBe("The owner's Mac");
  });

  it('is the usual way while nothing serves it', () => {
    expect(connectedThrough({ ...base, serving: null, cloudHome: true })).toBe('Homecast Cloud');
    expect(connectedThrough({ ...base, serving: served({ state: 'offline', by: null, kind: null }) })).toBe('Your Mac');
  });

  it('is this device when it talks to the home itself', () => {
    expect(words({ serving: served({ kind: 'local', by: 'this-phone' }) })).toEqual({
      through: 'This iPhone', status: 'Online', note: 'Talking to your home directly.',
    });
    expect(connectedThrough({ ...base, deviceNoun: 'device', serving: served({ kind: 'local' }) })).toBe('This device');
  });

  it('never names a Mac by its device id', () => {
    for (const serving of [served({ by: 'mac_7f3a' }), served({ by: 'mac_7f3a', kind: null })]) {
      expect(connectedThrough({ ...base, serving })).not.toContain('mac_7f3a');
    }
  });
});

describe('whether it is online', () => {
  it('says Online for a served home', () => {
    expect(words().status).toBe('Online');
  });

  it('says how it is when nothing serves it, and what happens next', () => {
    expect(words({ serving: served({ state: 'reconnecting', by: null, kind: null }) })).toMatchObject({
      status: 'Reconnecting', note: 'Dropped off a moment ago. It should be back shortly.',
    });
    expect(words({ serving: served({ state: 'offline', by: null, kind: null }) })).toMatchObject({
      status: 'Offline', note: 'Check that the Mac is on and online.',
    });
    expect(words({ managed: true, serving: served({ state: 'offline', by: null, kind: null }) })).toMatchObject({
      status: 'Offline', note: 'Homecast will reconnect automatically.',
    });
  });

  it('counts down to a takeover', () => {
    const graceEndsAt = new Date(base.now! + 180_000).toISOString();
    expect(words({ managed: true, serving: served({ state: 'waiting', by: null, kind: null, graceEndsAt }) })).toMatchObject({
      status: 'Not answering', note: 'Your own Mac takes over in 3 min.',
    });
    expect(words({ serving: served({ state: 'waiting', by: null, kind: null, graceEndsAt }) }).note)
      .toBe('Another of your Macs takes over in 3 min.');
  });

  it('says when a Mac is standing in for Homecast Cloud', () => {
    expect(words({ managed: true })).toMatchObject({ status: 'Online', note: 'Standing in until Homecast Cloud is back.' });
  });

  it("does not claim to know when this device can't hear Homecast", () => {
    expect(words({ quality: 'offline' })).toMatchObject({ status: "Can't check", note: "This iPhone can't reach Homecast." });
    expect(words({ quality: 'connecting' })).toMatchObject({ status: 'Checking…', note: 'Reconnecting to Homecast…' });
    expect(words({ quality: 'slow' })).toMatchObject({ status: 'Online', note: 'The connection to Homecast is slow.' });
  });

  it('keeps a known outage ahead of a slow link', () => {
    expect(words({ quality: 'slow', serving: served({ state: 'offline', by: null, kind: null }) }).status).toBe('Offline');
  });

  it('checks rather than guesses with nothing to go on', () => {
    expect(words({ serving: null }).status).toBe('Checking…');
    expect(words({ quality: 'unknown' }).status).toBe('Checking…');
  });

  it('is Online on the Community relay Mac, which serves the home itself', () => {
    expect(words({ community: true, serving: null })).toEqual({ through: 'This Mac', status: 'Online', note: null });
  });

  it('never says relay', () => {
    const states = [
      words(), words({ managed: true }), words({ serving: null, cloudHome: true }),
      words({ serving: served({ state: 'offline', by: null, kind: null }) }),
      words({ serving: served({ state: 'waiting', by: null, kind: null }) }),
      words({ managed: true, serving: served({ state: 'waiting', by: null, kind: null }) }),
      words({ serving: served({ state: 'reconnecting', by: null, kind: null }) }),
      words({ quality: 'offline' }), words({ quality: 'stalled' }),
    ];
    for (const w of states) expect(`${w.through} ${w.status} ${w.note}`).not.toMatch(/relay/i);
  });
});

describe('whether Homecast can add and edit accessories', () => {
  it('is Yes, No, or not said when the Mac has never reported it', () => {
    expect(canEditAccessories(true)).toBe('Yes');
    expect(canEditAccessories(false)).toBe('No');
    expect(canEditAccessories(null)).toBeNull();
    expect(canEditAccessories(undefined)).toBeNull();
  });
});
