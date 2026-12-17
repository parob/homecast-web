import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { PublicEntityAccessoriesData, SharedEntityData } from '@/lib/graphql/types';
import { ShareWebSocket } from '../socket';
import { SHARE_ONLY, openShare, shareBroadcast } from '../backend';

const HOME = 'AAAAAAAA-0000-0000-0000-000000000001';
const lamp = { id: 'lamp', name: 'Lamp', category: 'Lightbulb', isReachable: true, homeId: HOME, roomId: 'r1', roomName: 'Bedroom', services: [] };

async function open() {
  const socket = new ShareWebSocket();
  const received: Record<string, unknown>[] = [];
  const opened = vi.fn();
  socket.onopen = opened;
  socket.onmessage = (event) => { received.push(JSON.parse(event.data as string)); };
  await vi.advanceTimersByTimeAsync(10);
  return { socket, received, opened };
}

beforeEach(() => {
  vi.useFakeTimers();
  openShare(
    { entityType: 'home', entityId: HOME, entityName: 'George Street', role: 'view' } as SharedEntityData,
    { accessories: [lamp] } as unknown as PublicEntityAccessoriesData,
    { readAccessories: vi.fn(), setCharacteristic: vi.fn(), setServiceGroup: vi.fn(), readAutomations: vi.fn(), readHcAutomations: vi.fn() },
  );
});
afterEach(() => { vi.useRealTimers(); });

describe('ShareWebSocket', () => {
  it('opens and says connected, as the server does before anything else', async () => {
    const { socket, received, opened } = await open();
    expect(opened).toHaveBeenCalledTimes(1);
    expect(socket.readyState).toBe(ShareWebSocket.OPEN);
    expect(received[0]).toEqual({ type: 'connected', serverInstanceId: 'share' });
  });

  it('answers a request with the same id, from the share', async () => {
    const { socket, received } = await open();
    socket.send(JSON.stringify({ id: 'r1', type: 'request', action: 'homes.list', payload: {} }));
    await vi.advanceTimersByTimeAsync(10);
    const answer = received.find((message) => message.id === 'r1') as { type: string; action: string; payload: { homes: { id: string }[] } };
    expect(answer).toMatchObject({ type: 'response', action: 'homes.list' });
    expect(answer.payload.homes[0].id).toBe(HOME);
  });

  it('refuses the way the server refuses: an answer that says why', async () => {
    const { socket, received } = await open();
    socket.send(JSON.stringify({ id: 'r2', type: 'request', action: 'scene.execute', payload: {} }));
    socket.send(JSON.stringify({ id: 'r3', type: 'request', action: 'characteristic.set', payload: { accessoryId: 'lamp', characteristicType: 'power_state', value: true } }));
    await vi.advanceTimersByTimeAsync(10);
    expect(received.find((message) => message.id === 'r2')).toMatchObject({ type: 'response', error: { message: SHARE_ONLY } });
    expect(received.find((message) => message.id === 'r3')).toMatchObject({ type: 'response', error: { message: 'View-only access' } });
  });

  it('answers a ping', async () => {
    const { socket, received } = await open();
    socket.send(JSON.stringify({ type: 'ping' }));
    expect(received.at(-1)).toEqual({ type: 'pong' });
  });

  it("delivers what the share's own socket heard, until it is closed", async () => {
    const { socket, received } = await open();
    shareBroadcast({ type: 'reachability_update', accessoryId: 'LAMP', isReachable: false });
    expect(received.at(-1)).toEqual({ type: 'reachability_update', accessoryId: 'lamp', homeId: HOME, isReachable: false });

    const closed = vi.fn();
    socket.onclose = closed;
    socket.close();
    expect(closed).toHaveBeenCalledTimes(1);
    const before = received.length;
    shareBroadcast({ type: 'reachability_update', accessoryId: 'lamp', isReachable: true });
    expect(received).toHaveLength(before);
  });
});
