import { describe, expect, it } from 'vitest';
import { AWAY_BEFORE_SAYING_MS, eventLabel, listChanged, listVersion, readinessVerdict, readAppleHome, readTile, saysNotShowing, shouldAnnounce, stateLabel, stateTone } from '../info';

const said = JSON.stringify({ name: 'Homecast', type: '_hap._tcp', host: '203.0.113.7', port: 20001, txt: { id: 'AA:BB', sf: '0' } });

describe('reading what the server says', () => {
  it('reads nothing, a failure and an older server as not offered', () => {
    expect(readAppleHome(null).available).toBe(false);
    expect(readAppleHome(undefined).state).toBe('unavailable');
    expect(readAppleHome({ available: false, state: 'unavailable' }).available).toBe(false);
  });

  it('reads a state this build does not know as not offered', () => {
    expect(readAppleHome({ available: true, state: 'something_new' }).available).toBe(false);
  });

  it('reads a connection, with where it is announced', () => {
    const info = readAppleHome({ available: true, state: 'disconnected', hosted: 'front_door', canManage: true, announcementJson: said, events: [] });
    expect(info).toMatchObject({ available: true, state: 'disconnected', hosted: 'front_door', canManage: true });
    expect(info.announcement).toMatchObject({ host: '203.0.113.7', port: 20001 });
  });

  it('ignores an announcement it cannot read', () => {
    expect(readAppleHome({ available: true, state: 'connected', announcementJson: 'not json' }).announcement).toBeNull();
    expect(readAppleHome({ available: true, state: 'connected', announcementJson: '{"host":"x"}' }).announcement).toBeNull();
  });
});

describe('when this device should announce the bridge', () => {
  const base = { available: true, hosted: 'front_door', announcementJson: said, events: [] };
  it('announces a bridge behind the front door whose hub is not connected', () => {
    expect(shouldAnnounce(readAppleHome({ ...base, state: 'disconnected' }))).toBe(true);
    expect(shouldAnnounce(readAppleHome({ ...base, state: 'waiting_for_hub' }))).toBe(true);
  });
  it('does not announce one that is connected, not yet added, or in the house', () => {
    expect(shouldAnnounce(readAppleHome({ ...base, state: 'connected' }))).toBe(false);
    expect(shouldAnnounce(readAppleHome({ ...base, state: 'not_added' }))).toBe(false);
    expect(shouldAnnounce(readAppleHome({ ...base, state: 'disconnected', hosted: 'in_home' }))).toBe(false);
    expect(shouldAnnounce(readAppleHome({ ...base, state: 'disconnected', announcementJson: null }))).toBe(false);
  });
});

describe('the words', () => {
  it('names each state and says which need the person', () => {
    expect(stateLabel('connected')).toBe('Connected');
    expect(stateLabel('not_added')).toBe('Not added');
    expect(stateTone('connected')).toBe('good');
    expect(stateTone('disconnected')).toBe('attention');
    expect(stateTone('not_added')).toBe('quiet');
  });
  it('says where it was removed', () => {
    expect(eventLabel({ kind: 'removed', detail: 'in Apple Home', at: '' })).toBe('Removed in Apple Home');
    expect(eventLabel({ kind: 'connected', at: '' })).toBe('Connected');
    expect(eventLabel({ kind: 'unknown', at: '' })).toBe('');
  });
});

describe('a stored tile', () => {
  it('is read with its row id when it carries none', () => {
    expect(readTile(JSON.stringify({ name: 'Energy', homeId: 'h', kind: 'reading' }), 'row-1')).toMatchObject({ id: 'row-1', name: 'Energy' });
  });
  it('is not a tile without a name, a home or a known kind', () => {
    expect(readTile(JSON.stringify({ homeId: 'h', kind: 'reading' }), 'x')).toBeNull();
    expect(readTile(JSON.stringify({ name: 'n', homeId: 'h', kind: 'chart' }), 'x')).toBeNull();
    // Every kind this build draws is one.
    for (const kind of ['reading', 'readings', 'list', 'timer', 'message', 'parts']) {
      expect(readTile(JSON.stringify({ name: 'n', homeId: 'h', kind }), 'x')).toMatchObject({ kind });
    }
    expect(readTile('not json', 'x')).toBeNull();
  });
});

describe('telling a connected hub that what is shown has changed', () => {
  const at = (version: string, over: object = {}) => readAppleHome({
    available: true, state: 'connected', hosted: 'front_door',
    announcementJson: JSON.stringify({ name: 'Homecast', host: '203.0.113.7', port: 25306, txt: { 'c#': version, sf: '0' } }),
    ...over,
  });

  it('reads the version from the announcement', () => {
    expect(listVersion(at('3'))).toBe('3');
    expect(listVersion(readAppleHome({ available: true, state: 'connected' }))).toBeNull();
  });

  it('is a change only from a version this device had seen', () => {
    expect(listChanged('3', at('4'))).toBe(true);
    expect(listChanged('3', at('3'))).toBe(false);
    // Met for the first time: nothing has changed that this device knows of.
    expect(listChanged(null, at('4'))).toBe(false);
  });

  it('is not said to a hub that is away, or for a bridge in the house, which says so itself', () => {
    expect(listChanged('3', at('4', { state: 'disconnected' }))).toBe(false);
    expect(listChanged('3', at('4', { hosted: 'in_home' }))).toBe(false);
  });
});

describe('the one line a home says about Apple Home', () => {
  const NOW = Date.parse('2026-12-10T12:00:00Z');
  const ago = (ms: number) => new Date(NOW - ms).toISOString();
  const at = (state: string, since?: string, events: Array<{ kind: string; at: string }> = []) =>
    readAppleHome({ available: true, state, since, events });

  it('says nothing while all is well, or for a home that was never there', () => {
    expect(saysNotShowing(at('connected', ago(60 * 60_000)), NOW)).toBe(false);
    expect(saysNotShowing(at('not_added'), NOW)).toBe(false);
    // Still to be picked up by the hub: the screen that added it says that.
    expect(saysNotShowing(at('waiting_for_hub', ago(60 * 60_000)), NOW)).toBe(false);
    expect(saysNotShowing(readAppleHome(null), NOW)).toBe(false);
  });

  it('says nothing for an absence that has only just begun', () => {
    // A hub drops for a second whenever what is shown changes.
    expect(saysNotShowing(at('disconnected', ago(1_000)), NOW)).toBe(false);
    expect(saysNotShowing(at('disconnected', ago(AWAY_BEFORE_SAYING_MS - 1_000)), NOW)).toBe(false);
    // And when it is not known how long: nothing is claimed.
    expect(saysNotShowing(at('disconnected'), NOW)).toBe(false);
  });

  it('says so once it has lasted five minutes', () => {
    expect(saysNotShowing(at('disconnected', ago(AWAY_BEFORE_SAYING_MS)), NOW)).toBe(true);
    expect(saysNotShowing(at('disconnected', ago(3 * 60 * 60_000)), NOW)).toBe(true);
  });

  it('says so as soon as the owner has been told of this absence, and not for an earlier one', () => {
    const since = ago(4 * 60_000);
    expect(saysNotShowing(at('disconnected', since, [{ kind: 'told_owner', at: ago(60_000) }]), NOW)).toBe(true);
    expect(saysNotShowing(at('disconnected', since, [{ kind: 'told_owner', at: ago(24 * 60 * 60_000) }]), NOW)).toBe(false);
  });
});


describe('whether a home can be added from here, before anything is made', () => {
  const report = (over: object = {}) => ({ hub: 'connected' as const, wifi: true, here: [], matched: [], ...over });

  it('goes ahead when the hub is connected and the home\'s own Apple TV is on this network', () => {
    const verdict = readinessVerdict(report({ here: [{ name: 'Living', model: 'AppleTV11,1' }], matched: ['Living'] }));
    expect(verdict.blocked).toBe(false);
    expect(verdict.unsure).toBe(false);
    expect(verdict.hub).toMatchObject({ state: 'ok', detail: 'Connected' });
    expect(verdict.wifi).toMatchObject({ state: 'ok', detail: 'Living is on this network' });
  });

  it('stops for what is known to be wrong: no hub, a hub that is away, mobile data', () => {
    expect(readinessVerdict(report({ hub: 'none' })).hub.title).toBe('This home has no home hub');
    expect(readinessVerdict(report({ hub: 'none' })).blocked).toBe(true);
    expect(readinessVerdict(report({ hub: 'disconnected' })).blocked).toBe(true);
    const mobile = readinessVerdict(report({ wifi: false }));
    expect(mobile.blocked).toBe(true);
    expect(mobile.wifi.title).toBe('Connect to your home Wi-Fi');
  });

  it('asks, and does not refuse, when the network cannot be confirmed', () => {
    // Apple does not say which network a hub is on. A hub that cannot be
    // matched by name, or a network that hides devices, is not known to be wrong.
    const other = readinessVerdict(report({ here: [{ name: 'Bedroom', model: 'AudioAccessory5,1' }] }));
    expect(other.blocked).toBe(false);
    expect(other.unsure).toBe(true);
    expect(other.wifi.detail).toBe('Found Bedroom, which may be your home hub');
    const none = readinessVerdict(report());
    expect(none.unsure).toBe(true);
    expect(none.wifi.detail).toBe('No Apple TV or HomePod found on this network');
  });

  it('claims nothing where it cannot be asked', () => {
    const verdict = readinessVerdict(null);
    expect(verdict.blocked).toBe(false);
    expect(verdict.unsure).toBe(false);
    expect(verdict.hub.state).toBe('plain');
    expect(verdict.wifi.state).toBe('plain');
    // A device that has not matched the home yet knows the network, not the hub.
    expect(readinessVerdict(report({ hub: 'unknown', wifi: null })).hub.state).toBe('plain');
  });
});
