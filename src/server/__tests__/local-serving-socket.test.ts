// @vitest-environment jsdom
//
// The gate in the socket: a request from the server.
//
// A device that is not the relay refuses one ("not the active relay"). A
// phone reaching its own home answers it instead, for itself, with the
// executor a relay runs and the ids it was sent, and without becoming a relay.
import { afterEach, describe, expect, it, vi } from 'vitest';

const executed = vi.hoisted(() => ({ calls: [] as Array<[string, unknown, string]> }));
vi.mock('../../native/homekit-bridge', async (orig) => {
  const real = await orig<typeof import('../../native/homekit-bridge')>();
  // An iPhone: its own HomeKit, never a relay.
  return { ...real, isRelayCapable: () => false, isRelayEnabled: () => false, isLocalCapable: () => true };
});
vi.mock('../../relay/local-handler', () => ({
  executeHomeKitAction: vi.fn(async (action: string, payload: unknown, origin: string) => {
    executed.calls.push([action, payload, origin]);
    return { accessories: [{ id: 'ACC-1' }] };
  }),
  setAccessoryLimit: vi.fn(),
  isAccessoryAllowed: () => true,
}));
const duties = vi.hoisted(() => ({ engine: 0 }));
vi.mock('../../automation', async (orig) => {
  const real = await orig<typeof import('../../automation')>();
  return { ...real, initAutomationEngine: vi.fn(async () => { duties.engine++; return {}; }), teardownAutomationEngine: vi.fn() };
});

import ServerWebSocket from '../websocket';
import { setLocalServingSource } from '../local-serving';

type Internals = { handleMessage(e: { data: string }): void; send: (message: unknown) => void };

function phone() {
  const ws = new ServerWebSocket({ token: 't', deviceId: 'web_test', deviceName: 'test' }) as unknown as Internals;
  const sent: Array<Record<string, unknown>> = [];
  ws.send = (message) => { sent.push(message as Record<string, unknown>); };
  const ask = async (action: string, payload: Record<string, unknown>) => {
    ws.handleMessage({ data: JSON.stringify({ id: 'r1', type: 'request', action, payload }) });
    await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0));
    return sent[sent.length - 1];
  };
  return { ask, sent };
}

afterEach(() => { setLocalServingSource(null); executed.calls.length = 0; duties.engine = 0; });

describe('a request from the server, on a phone', () => {
  it('is refused when the phone is not serving the home itself', async () => {
    const { ask } = phone();
    const reply = await ask('accessories.list', { homeId: 'LIVE-A' });
    expect(reply).toMatchObject({ id: 'r1', type: 'response', error: { code: 'NOT_ACTIVE_RELAY' } });
    expect(executed.calls).toEqual([]);
  });

  it('is answered when it is, as a relay answers: the same executor, the ids as sent', async () => {
    setLocalServingSource(() => [{ id: 'LIVE-A', name: 'My Home', stableId: 'HC-A' }]);
    const { ask } = phone();
    const reply = await ask('accessories.list', { homeId: 'LIVE-A', includeValues: true });
    expect(executed.calls).toEqual([['accessories.list', { homeId: 'LIVE-A', includeValues: true }, 'cloud']]);
    expect(reply).toMatchObject({ id: 'r1', type: 'response', action: 'accessories.list', payload: { accessories: [{ id: 'ACC-1' }] } });
  });

  it('is still refused for another home, and for anything but reading, changing and running a scene', async () => {
    setLocalServingSource(() => [{ id: 'LIVE-A', name: 'My Home' }]);
    const { ask } = phone();
    expect(await ask('accessories.list', { homeId: 'LIVE-B' })).toMatchObject({ error: { code: 'NOT_ACTIVE_RELAY' } });
    expect(await ask('automations.list', { homeId: 'LIVE-A' })).toMatchObject({ error: { code: 'NOT_ACTIVE_RELAY' } });
    expect(await ask('homes.list', {})).toMatchObject({ error: { code: 'NOT_ACTIVE_RELAY' } });
    expect(executed.calls).toEqual([]);
  });

  it('does not make the phone a relay: answering starts no automation engine', async () => {
    setLocalServingSource(() => [{ id: 'LIVE-A', name: 'My Home' }]);
    const { ask } = phone();
    await ask('state.set', { homeId: 'LIVE-A', state: { hall: { lamp_0001: { on: false } } } });
    expect(executed.calls.map((call) => call[0])).toEqual(['state.set']);
    expect(duties.engine).toBe(0);
  });
});
