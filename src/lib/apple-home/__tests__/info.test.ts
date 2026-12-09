import { describe, expect, it } from 'vitest';
import { appleHomeNotice, eventLabel, readinessVerdict, noticeLabel, readAppleHome, readTile, shouldAnnounce, stateLabel, stateTone } from '../info';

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
    expect(readTile('not json', 'x')).toBeNull();
  });
});

describe('what the dashboard says about a home in Apple Home', () => {
  const at = (state: string) => readAppleHome({ available: true, state });

  it('says nothing while all is well, or for a home that was never there', () => {
    expect(appleHomeNotice(null, at('connected'), false)).toBeNull();
    expect(appleHomeNotice('connected', at('connected'), false)).toBeNull();
    expect(appleHomeNotice(null, at('not_added'), false)).toBeNull();
    // Still to be picked up by the hub: Settings says that, where it was added.
    expect(appleHomeNotice(null, at('waiting_for_hub'), false)).toBeNull();
    expect(appleHomeNotice('disconnected', readAppleHome(null), false)).toBeNull();
  });

  it('says it is disconnected, or that this device is bringing it back', () => {
    expect(appleHomeNotice('connected', at('disconnected'), false)).toBe('disconnected');
    expect(appleHomeNotice('connected', at('disconnected'), true)).toBe('reconnecting');
    expect(noticeLabel('disconnected')).toBe('Apple Home tiles are disconnected');
  });

  it('says it is back only to someone who saw it away', () => {
    expect(appleHomeNotice('disconnected', at('connected'), false)).toBe('reconnected');
    expect(appleHomeNotice(null, at('connected'), true)).toBeNull();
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
