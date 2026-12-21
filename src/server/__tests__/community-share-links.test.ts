/**
 * A share link has to point at something that exists.
 *
 * GetSharingInfo used to invent a hash for an entity with no access rows at
 * all — `btoa("home:<id>")`, truncated — and hand back a URL built from it. It
 * looked exactly like a real share link, and resolving it could only ever fail,
 * because nothing had been shared and no row carried that hash. The user's link
 * decoded to `home:67DF298`: a truncated id, no timestamp, straight from that
 * fallback.
 *
 * And every link was built from `window.location.origin`, which on the relay is
 * `http://localhost:5656` — an address meaning "this device" on whatever device
 * reads it, so the link was useless to the person it was sent to.
 */

import { vi, describe, it, expect, beforeEach } from 'vitest';

const mockDb = {
  access: new Map<string, any>(),
  settings: new Map<string, string>(),
};

vi.mock('@/server/local-db', () => ({
  getEntityAccess: vi.fn(async () => Array.from(mockDb.access.values())),
  putEntityAccess: vi.fn(async (a: any) => { mockDb.access.set(a.id, a); }),
  deleteEntityAccess: vi.fn(async (id: string) => { mockDb.access.delete(id); }),
  getSetting: vi.fn(async (k: string) => mockDb.settings.get(k) ?? null),
  setSetting: vi.fn(async (k: string, v: string) => { mockDb.settings.set(k, v); }),
  getUsers: vi.fn(async () => []),
  getAutomations: vi.fn(async () => []),
  getCollections: vi.fn(async () => []),
}));

vi.mock('@/relay/local-handler', () => ({
  executeHomeKitAction: vi.fn(async (action: string) => {
    if (action === 'accessories.list') return { accessories: [{ id: 'a1', name: 'Lamp' }] };
    if (action === 'serviceGroups.list') return { serviceGroups: [{ id: 'g1', accessoryIds: ['a1'] }, { id: 'group-1', accessoryIds: ['a1'] }] };
    return null;
  }),
}));
vi.mock('@/server/connection', () => ({ communityRequest: vi.fn(async () => null) }));
vi.mock('@/server/local-server', () => ({
  refreshAuthEnabled: vi.fn(async () => {}),
  refreshRelayName: vi.fn(async () => {}),
  clearAuthenticatedClients: vi.fn(() => {}),
}));

import { handleGraphQL } from '@/server/local-graphql';

const HOME = 'F9015AD6-FCFD-5336-B9E0-1181C011BEFC';
const LAN = 'http://192.168.1.211:5656';

const call = (operationName: string, variables: Record<string, unknown> = {}) =>
  handleGraphQL({ operationName, variables }) as Promise<any>;

beforeEach(() => {
  mockDb.access.clear();
  mockDb.settings.clear();
  // The relay answers /health with the address other devices can reach it on.
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ status: 'ok', mode: 'community', addresses: [LAN], lanAddress: '192.168.1.211', port: 5656 }),
  })));
});

describe('share links', () => {
  it('offers no link when nothing has been shared', async () => {
    // The whole bug: this used to return a hash it had just made up, and a URL
    // that answered "Not Found" for the rest of time.
    const res = await call('GetSharingInfo', { entityType: 'home', entityId: HOME });
    expect(res.data.sharingInfo.isShared).toBe(false);
    expect(res.data.sharingInfo.shareHash).toBeNull();
    expect(res.data.sharingInfo.shareUrl).toBeNull();
  });

  it('offers a link once something really is shared, and it resolves', async () => {
    const created = await call('CreateEntityAccess', {
      entityType: 'home', entityId: HOME, accessType: 'public', role: 'view',
    });
    const hash = created.data.createEntityAccess.shareHash;
    expect(hash).toBeTruthy();

    // The same hash comes back, rather than a second invented one.
    const info = await call('GetSharingInfo', { entityType: 'home', entityId: HOME });
    expect(info.data.sharingInfo.shareHash).toBe(hash);

    // And it is stored, which is what makes the link resolve at all.
    expect(Array.from(mockDb.access.values()).some(a => a.shareHash === hash)).toBe(true);
  });

  it('builds links from the address another device can reach, not localhost', async () => {
    const created = await call('CreateEntityAccess', {
      entityType: 'home', entityId: HOME, accessType: 'public', role: 'view',
    });
    const url: string = created.data.createEntityAccess.shareUrl;
    expect(url.startsWith(LAN)).toBe(true);
    // "localhost" means "this device" wherever it is read. A share link is by
    // definition read somewhere else.
    expect(url).not.toContain('localhost');

    const info = await call('GetSharingInfo', { entityType: 'home', entityId: HOME });
    expect(info.data.sharingInfo.shareUrl.startsWith(LAN)).toBe(true);

    const mine = await call('GetMySharedEntities');
    expect(mine.data.mySharedEntities[0].shareUrl.startsWith(LAN)).toBe(true);
  });

  it('falls back to the page origin when the relay cannot be asked', async () => {
    // A failed /health must not produce a link with "undefined" in it.
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const created = await call('CreateEntityAccess', {
      entityType: 'home', entityId: HOME, accessType: 'public', role: 'view',
    });
    const url: string = created.data.createEntityAccess.shareUrl;
    expect(url).toContain('/s/');
    expect(url).not.toContain('undefined');
  });
});

describe('a share link works for the person it was sent to', () => {
  it('resolves without a login, which is what "public" means', async () => {
    // Every share op sat behind the blanket auth gate, so turning on a password
    // silently turned public sharing off: the owner's own browser worked and
    // the recipient's got "Not Found".
    // The owner creates the share while signed in, then turns a password on —
    // or had one on all along and created it from their own session.
    const created = await call('CreateEntityAccess', {
      entityType: 'home', entityId: HOME, accessType: 'public', role: 'control',
    });
    const shareHash = created.data.createEntityAccess.shareHash;
    mockDb.settings.set('auth-enabled', 'true');

    // No authorization header anywhere in these.
    const entity = await call('GetPublicEntity', { shareHash });
    expect(entity.errors).toBeUndefined();
    expect(entity.data.publicEntity).not.toBeNull();

    const accessories = await call('GetPublicEntityAccessories', { shareHash });
    expect(accessories.errors).toBeUndefined();

    // Every share op has to be on the public list, not just most of them —
    // implementing one and forgetting to open it is the same outage.
    for (const op of ['PublicEntitySetCharacteristic', 'PublicEntitySetServiceGroup']) {
      const res = await call(op, {
        shareHash, accessoryId: 'a1', groupId: 'g1',
        characteristicType: 'power_state', value: 'false',
      });
      expect(res.errors, `${op} must not require a login`).toBeUndefined();
    }
  });

  it('still refuses a hash that matches nothing', async () => {
    mockDb.settings.set('auth-enabled', 'true');
    const res = await call('GetPublicEntity', { shareHash: 'nothing-here' });
    expect(res.errors).toBeUndefined();
    expect(res.data.publicEntity).toBeNull();
  });

  it('will not let a view-only link control anything', async () => {
    const created = await call('CreateEntityAccess', {
      entityType: 'home', entityId: HOME, accessType: 'public', role: 'view',
    });
    mockDb.settings.set('auth-enabled', 'true');
    const res = await call('PublicEntitySetCharacteristic', {
      shareHash: created.data.createEntityAccess.shareHash,
      accessoryId: 'a', characteristicType: 'power_state', value: true,
    });
    expect(res.data.publicEntitySetCharacteristic.success).toBe(false);
  });
});

describe('the hash is the credential, so it has to be unguessable', () => {
  it('does not derive from the entity id', async () => {
    // btoa(`type:id:${Date.now()}`).slice(0,16) kept only twelve bytes — "home:"
    // plus seven characters of the id. The timestamp never survived, so the
    // hash was a pure function of the home id and anyone holding that id could
    // compute the link.
    const a = await call('CreateEntityAccess', { entityType: 'home', entityId: HOME, accessType: 'public', role: 'view' });
    const legacyShape = btoa(`home:${HOME}`).replace(/[+/=]/g, c => (c === '+' ? '-' : c === '/' ? '_' : '')).slice(0, 16);
    expect(a.data.createEntityAccess.shareHash).not.toBe(legacyShape);
  });

  it('differs between two shares of the same home', async () => {
    const a = await call('CreateEntityAccess', { entityType: 'home', entityId: HOME, accessType: 'public', role: 'view' });
    const b = await call('CreateEntityAccess', { entityType: 'home', entityId: HOME, accessType: 'passcode', role: 'control', passcode: '1234' });
    expect(a.data.createEntityAccess.shareHash).not.toBe(b.data.createEntityAccess.shareHash);
  });

  it('is long enough to be worth guessing at', async () => {
    const a = await call('CreateEntityAccess', { entityType: 'home', entityId: HOME, accessType: 'public', role: 'view' });
    expect(a.data.createEntityAccess.shareHash.length).toBeGreaterThanOrEqual(22);
  });
});

describe('controlling things through a share link', () => {
  it('turns a group off, rather than answering "Failed to control group"', async () => {
    // PublicEntitySetServiceGroup had no case in this resolver at all. An
    // unhandled operation falls through and answers nothing, so every group
    // tile on a shared page failed while single accessories worked.
    const created = await call('CreateEntityAccess', {
      entityType: 'home', entityId: HOME, accessType: 'public', role: 'control',
    });
    const shareHash = created.data.createEntityAccess.shareHash;
    const res = await call('PublicEntitySetServiceGroup', {
      shareHash, groupId: 'group-1', characteristicType: 'power_state', value: 'false',
    });
    expect(res.data.publicEntitySetServiceGroup.success).toBe(true);
  });

  it('sends HomeKit a boolean, not the four characters "false"', async () => {
    // $value is declared String! and the client JSON-stringifies, so `false`
    // arrives as a non-empty — and therefore truthy — string. Passed straight
    // through, "turn the lights off" reported success and turned them on.
    const { communityRequest } = await import('@/server/connection');
    const created = await call('CreateEntityAccess', {
      entityType: 'home', entityId: HOME, accessType: 'public', role: 'control',
    });
    const shareHash = created.data.createEntityAccess.shareHash;

    await call('PublicEntitySetCharacteristic', {
      shareHash, accessoryId: 'a1', characteristicType: 'power_state', value: 'false',
    });
    expect(communityRequest).toHaveBeenCalledWith('characteristic.set', expect.objectContaining({ value: false }));

    await call('PublicEntitySetServiceGroup', {
      shareHash, groupId: 'g1', characteristicType: 'brightness', value: '40',
    });
    expect(communityRequest).toHaveBeenCalledWith('serviceGroup.set', expect.objectContaining({ value: 40 }));
  });

  it('refuses group control on a view-only link', async () => {
    const created = await call('CreateEntityAccess', {
      entityType: 'home', entityId: HOME, accessType: 'public', role: 'view',
    });
    const res = await call('PublicEntitySetServiceGroup', {
      shareHash: created.data.createEntityAccess.shareHash,
      groupId: 'g1', characteristicType: 'power_state', value: 'false',
    });
    expect(res.data.publicEntitySetServiceGroup.success).toBe(false);
  });
});

describe('what a link gives, and what it does not', () => {
  const share = async (variables: Record<string, unknown>) =>
    (await call('CreateEntityAccess', { entityType: 'home', entityId: HOME, ...variables })).data.createEntityAccess.shareHash as string;
  const set = async (shareHash: string, extra: Record<string, unknown> = {}) =>
    (await call('PublicEntitySetCharacteristic', {
      shareHash, accessoryId: 'a1', characteristicType: 'power_state', value: 'false', ...extra,
    })).data.publicEntitySetCharacteristic.success as boolean;
  const accessories = async (shareHash: string, passcode?: string) =>
    (await call('GetPublicEntityAccessories', { shareHash, passcode })).data.publicEntityAccessories as string;

  it('gives nothing to someone without the passcode: not the name, the accessories or control', async () => {
    const hash = await share({ accessType: 'passcode', role: 'control', passcode: '1234', entityName: 'Our house' });
    for (const passcode of [undefined, '', '9999']) {
      const entity = (await call('GetPublicEntity', { shareHash: hash, passcode })).data.publicEntity;
      expect(entity).toMatchObject({ requiresPasscode: true, role: null, data: null });
      expect(JSON.stringify(entity)).not.toContain('Our house');
      expect(await accessories(hash, passcode)).toBe('[]');
      expect(await set(hash, { passcode })).toBe(false);
    }
    expect((await call('GetPublicEntity', { shareHash: hash, passcode: '1234' })).data.publicEntity)
      .toMatchObject({ requiresPasscode: false, role: 'control', entityName: 'Our house' });
    expect(await accessories(hash, '1234')).toContain('Lamp');
    expect(await set(hash, { passcode: '1234' })).toBe(true);
  });

  it('takes any of the passcodes set for the same thing, on its public link too', async () => {
    const open = await share({ accessType: 'public', role: 'view' });
    await share({ accessType: 'passcode', role: 'view', passcode: '1111' });
    await share({ accessType: 'passcode', role: 'control', passcode: '2222' });
    expect(await set(open)).toBe(false);
    expect(await set(open, { passcode: '1111' })).toBe(false);
    expect(await set(open, { passcode: '2222' })).toBe(true);
    expect((await call('GetPublicEntity', { shareHash: open })).data.publicEntity)
      .toMatchObject({ role: 'view', canUpgradeWithPasscode: true });
  });

  it('keeps a passcode link locked after a public one is made', async () => {
    const locked = await share({ accessType: 'passcode', role: 'view', passcode: '1234' });
    await share({ accessType: 'public', role: 'control' });
    expect(await accessories(locked)).toBe('[]');
    expect(await set(locked)).toBe(false);
  });

  it('does not take a passcode from something else that is shared', async () => {
    const hash = await share({ accessType: 'passcode', role: 'control', passcode: '1234' });
    await call('CreateEntityAccess', { entityType: 'room', entityId: 'other', accessType: 'passcode', role: 'control', passcode: '5678' });
    expect(await set(hash, { passcode: '5678' })).toBe(false);
  });

  it('changes only what is in the share', async () => {
    const hash = await share({ accessType: 'public', role: 'control' });
    expect(await set(hash)).toBe(true);
    expect(await set(hash, { accessoryId: 'front-door' })).toBe(false);
    const group = await call('PublicEntitySetServiceGroup', {
      shareHash: hash, groupId: 'other', characteristicType: 'power_state', value: 'false',
    });
    expect(group.data.publicEntitySetServiceGroup.success).toBe(false);
  });

  it('stops at the end of its schedule', async () => {
    const over = JSON.stringify({ expires_at: '2020-01-01T00:00:00Z' });
    const hash = await share({ accessType: 'passcode', role: 'control', passcode: '1234', accessSchedule: over });
    expect(await set(hash, { passcode: '1234' })).toBe(false);
    expect(await accessories(hash, '1234')).toBe('[]');
    const open = await share({ accessType: 'public', role: 'control', accessSchedule: over });
    expect(await set(open)).toBe(false);
  });
});
