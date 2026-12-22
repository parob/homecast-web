// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const shareShows = vi.hoisted(() => vi.fn());
vi.mock('../local-graphql', () => ({ shareShows }));

import { broadcastRelayGroupWrite, broadcastRelayWrite } from '../local-broadcast';
import { authenticatedClients, setSignInRequired, shareViewers } from '../local-clients';

type Native = { __localserver_broadcast?: unknown; __localserver_respond?: unknown };

describe('who a live update is sent to', () => {
  const broadcast = vi.fn();
  const respond = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    (window as Native).__localserver_broadcast = broadcast;
    (window as Native).__localserver_respond = respond;
    authenticatedClients.set('person', { kind: 'user', id: 'u', role: 'view', homes: null });
    shareViewers.set('share', { shareHash: 'abc', passcode: undefined });
  });
  afterEach(() => {
    authenticatedClients.clear();
    shareViewers.clear();
    setSignInRequired(false);
    delete (window as Native).__localserver_broadcast;
    delete (window as Native).__localserver_respond;
  });

  it('is every connection, once, while sign-in is off', async () => {
    broadcastRelayWrite('acc', 'on', true, 'home');
    await new Promise(r => setTimeout(r));
    expect(broadcast.mock.calls[0]).toHaveLength(1);
    expect(respond).not.toHaveBeenCalled();
  });

  it('is the signed-in connections, and a share page for what its link shows', async () => {
    setSignInRequired(true);
    shareShows.mockImplementation(async (_hash, _passcode, id) => id === 'acc');
    broadcastRelayWrite('acc', 'on', true, 'home');
    await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1));
    expect(broadcast.mock.calls[0][1]).toEqual(['person']);
    expect(respond.mock.calls[0]).toEqual(['share', expect.objectContaining({ accessoryId: 'acc', value: true })]);

    broadcastRelayGroupWrite('group', 'on', true, 'home');
    await vi.waitFor(() => expect(shareShows).toHaveBeenCalledWith('abc', undefined, 'group'));
    await new Promise(r => setTimeout(r));
    expect(respond).toHaveBeenCalledTimes(1);
  });
});
