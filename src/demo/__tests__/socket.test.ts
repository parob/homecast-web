import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DemoWebSocket } from '../socket';
import { demoSetCharacteristic } from '../backend';
import { HOME_ID } from '../fixtures';

/** Opens a socket and collects what it delivers, parsed. */
async function open() {
  const socket = new DemoWebSocket();
  const received: Record<string, unknown>[] = [];
  const opened = vi.fn();
  socket.onopen = opened;
  socket.onmessage = (event) => { received.push(JSON.parse(event.data as string)); };
  await vi.advanceTimersByTimeAsync(50);
  return { socket, received, opened };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('DemoWebSocket', () => {
  it('opens and says connected, as the server does before anything else', async () => {
    const { socket, received, opened } = await open();
    expect(opened).toHaveBeenCalledTimes(1);
    expect(socket.readyState).toBe(DemoWebSocket.OPEN);
    expect(received[0]).toEqual({ type: 'connected', serverInstanceId: 'demo' });
  });

  it('answers a request with the same id, from the sandbox', async () => {
    const { socket, received } = await open();
    socket.send(JSON.stringify({ id: 'r1', type: 'request', action: 'homes.list', payload: {} }));
    await vi.advanceTimersByTimeAsync(100);
    const answer = received.find((m) => m.id === 'r1') as { type: string; action: string; payload: { homes: { id: string }[] } };
    expect(answer.type).toBe('response');
    expect(answer.action).toBe('homes.list');
    expect(answer.payload.homes[0].id).toBe(HOME_ID);
  });

  it('answers a ping', async () => {
    const { socket, received } = await open();
    socket.send(JSON.stringify({ type: 'ping' }));
    expect(received).toContainEqual({ type: 'pong' });
  });

  it('passes on what the sandbox broadcasts, until it is closed', async () => {
    const { socket, received } = await open();
    await vi.advanceTimersByTimeAsync(50);
    demoSetCharacteristic('acc-br-fan', 'rotation_speed', 75);
    expect(received.some((m) => m.type === 'characteristic_update' && m.value === 75)).toBe(true);

    const closed = vi.fn();
    socket.onclose = closed;
    socket.close();
    expect(closed).toHaveBeenCalledTimes(1);
    const count = received.length;
    demoSetCharacteristic('acc-br-fan', 'rotation_speed', 50);
    socket.send(JSON.stringify({ type: 'ping' }));
    expect(received).toHaveLength(count);
  });
});
