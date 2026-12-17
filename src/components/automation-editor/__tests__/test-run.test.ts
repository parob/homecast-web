// One way to start a test run, shared by the step settings and the editor's
// header. On a relay the engine is in this window; anywhere else the request
// goes to the relay that serves the home, by home — see test-run.ts.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const engine = vi.hoisted(() => ({ current: null as null | { manualTrigger: ReturnType<typeof vi.fn> } }));
const server = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock('@/automation', () => ({ getAutomationEngine: () => engine.current }));
vi.mock('@/server/connection', () => ({ serverConnection: server }));

import { requestTestRun } from '../test-run';

const triggerData = { triggerId: 't1', triggerType: 'device_changed', eventType: 'manual_trigger' };

beforeEach(() => {
  engine.current = null;
  server.request.mockReset();
});

describe('requestTestRun', () => {
  it('runs it in this window when the engine is here', async () => {
    const trace = { id: 'tr-1', status: 'success' };
    engine.current = { manualTrigger: vi.fn().mockResolvedValue(trace) };
    await expect(requestTestRun({ automationId: 'a1', homeId: 'h1', triggerData })).resolves.toBe(trace);
    expect(engine.current.manualTrigger).toHaveBeenCalledWith('a1', { triggerData });
    expect(server.request).not.toHaveBeenCalled();
  });

  it('asks the relay that serves the home otherwise, naming the home', async () => {
    const trace = { id: 'tr-2', status: 'error' };
    server.request.mockResolvedValue({ trace });
    await expect(requestTestRun({ automationId: 'a1', homeId: 'h1', triggerData })).resolves.toBe(trace);
    expect(server.request).toHaveBeenCalledWith('automation.test', { automationId: 'a1', homeId: 'h1', triggerData });
  });

  it('passes a failure on to the caller, which says it', async () => {
    server.request.mockRejectedValue(new Error('No relay device connected'));
    await expect(requestTestRun({ automationId: 'a1', homeId: 'h1', triggerData })).rejects.toThrow('No relay device');
  });
});
