/**
 * get_hc_automation_runs — what an automation did, and why a run stopped.
 *
 * The mirror of homecast-cloud's tests/test_homes_hc_automation_runs.py: the
 * same run, described the same way, from IndexedDB here and Postgres there.
 */
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { uniqueKey } from '@/lib/slug';

const HOME_ID = '11111111-1111-1111-1111-111111111111';
const HOME_KEY = uniqueKey('George Street', HOME_ID);
const AUTOMATION_ID = 'goodnight-1';

const automationRows: { id: string; homeId: string; data: string }[] = [];
const traceRows: { id: string; automationId: string; startedAt: string; traceJson: string }[] = [];

vi.mock('@/relay/local-handler', () => ({
  executeHomeKitAction: vi.fn(async (action: string) =>
    action === 'homes.list' ? { homes: [{ id: HOME_ID, name: 'George Street' }] } : {}),
}));
vi.mock('@/server/connection', () => ({
  communityRequest: vi.fn().mockResolvedValue(null),
  serverConnection: { emitBroadcast: vi.fn() },
}));
vi.mock('@/server/local-auth', () => ({
  verifyToken: vi.fn().mockResolvedValue(null),
  verifyTokenFull: vi.fn().mockResolvedValue(null),
  generateCustomToken: vi.fn().mockResolvedValue('mock-token'),
}));
vi.mock('@/server/local-db', () => ({
  getHcAutomations: vi.fn(async (homeId?: string) => automationRows.filter((r) => !homeId || r.homeId === homeId)),
  getVirtualAccessories: vi.fn(async () => []),
  getExecutionTraces: vi.fn(async (automationId: string, limit = 50) =>
    traceRows
      .filter((t) => t.automationId === automationId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, limit)),
  getSetting: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/server/community-automation', () => ({
  reloadCommunityAutomations: vi.fn().mockResolvedValue(undefined),
  reloadCommunityVirtualAccessories: vi.fn().mockResolvedValue(undefined),
}));

import { describeRun, handleGetHcAutomationRuns } from '@/server/local-hc-automations';

function trace(id: string, startedAt: string, extra: Record<string, unknown> = {}) {
  return {
    id, automationId: AUTOMATION_ID, automationName: 'Goodnight', startedAt, finishedAt: startedAt,
    status: 'success',
    triggerData: { triggerType: 'time', at: '23:00', payload: { big: 'x'.repeat(5000) } },
    steps: [], variables: { secret: 'not for the reader' },
    ...extra,
  };
}

function save(t: ReturnType<typeof trace>, automationId = AUTOMATION_ID) {
  traceRows.push({ id: t.id, automationId, startedAt: t.startedAt, traceJson: JSON.stringify(t) });
}

const FAILED_STEPS = [
  { index: 0, type: 'trigger', nodeId: 't1', nodeType: 'time', nodeSummary: 'At 23:00', result: 'passed' },
  {
    index: 1, type: 'action', nodeId: 'a1', nodeType: 'set_characteristic', nodeSummary: 'Set Hall Lights off',
    result: 'executed', durationMs: 310, input: { huge: 'y'.repeat(5000) },
  },
  {
    index: 2, type: 'action', nodeId: 'a2', nodeType: 'set_characteristic',
    nodeSummary: 'Set Bedroom Blinds closed', result: 'error', error: 'No response after 10s',
  },
];

beforeEach(() => {
  automationRows.length = 0;
  traceRows.length = 0;
  automationRows.push({
    id: AUTOMATION_ID, homeId: HOME_ID,
    data: JSON.stringify({ id: AUTOMATION_ID, name: 'Goodnight', enabled: true }),
  });
});

describe('describeRun', () => {
  it('tells a run without the payloads it carried', () => {
    const run = describeRun(trace('t1', '2026-11-30T23:00:00Z', {
      status: 'error', steps: FAILED_STEPS, error: 'Step 2 failed',
    })) as { status: string; error: string; triggered_by: unknown; steps: unknown[] };
    expect(run.status).toBe('error');
    expect(run.error).toBe('Step 2 failed');
    expect(run.triggered_by).toEqual({ triggerType: 'time', at: '23:00' });
    // Each step names its id, so an answer can point at the step that failed —
    // the id get_hc_automations shows and {{ nodes.<id> }} uses.
    expect(run.steps[1]).toEqual({ id: 'a1', kind: 'action', what: 'Set Hall Lights off', result: 'executed', duration_ms: 310 });
    expect(run.steps[2]).toEqual({
      id: 'a2', kind: 'action', what: 'Set Bedroom Blinds closed', result: 'error', error: 'No response after 10s',
    });
    expect(JSON.stringify(run).length).toBeLessThan(1000);
    expect(JSON.stringify(run)).not.toContain('secret');
  });

  it('keeps the simple values a step produced, so an Agent answer can be read back', () => {
    const run = describeRun(trace('t3', '2026-11-30T23:00:00Z', {
      steps: [{
        index: 0, type: 'action', nodeId: 'check', nodeType: 'agent', nodeSummary: 'Ask Agent',
        result: 'executed', parentNodeId: 'branch', branch: 'then',
        output: { text: 'All quiet downstairs.', ok: true, body: { nested: 'dropped' }, long: 'z'.repeat(900) },
      }],
    })) as { steps: Array<Record<string, any>> };
    expect(run.steps[0]).toMatchObject({ id: 'check', parent: 'branch', branch: 'then' });
    expect(run.steps[0].output.text).toBe('All quiet downstairs.');
    expect(run.steps[0].output.ok).toBe(true);
    expect(run.steps[0].output.body).toBeUndefined();
    expect(run.steps[0].output.long.length).toBeLessThan(510);
  });

  it('says why a run never started', () => {
    const run = describeRun(trace('t2', '2026-11-30T23:00:00Z', { status: 'stopped', blockedReason: 'disabled' }));
    expect(run.blocked_reason).toBe('disabled');
    expect(run.steps).toEqual([]);
  });
});

describe('get_hc_automation_runs', () => {
  it('returns runs newest first, limited', async () => {
    for (let day = 1; day <= 7; day++) save(trace(`t${day}`, `2026-11-0${day}T23:00:00Z`));
    const result = await handleGetHcAutomationRuns({ home: HOME_KEY, id: AUTOMATION_ID, limit: 3 });
    expect(result.automation).toEqual({ id: AUTOMATION_ID, name: 'Goodnight', enabled: true });
    expect(result.runs.map((r) => String(r.started_at).slice(0, 10))).toEqual(['2026-11-07', '2026-11-06', '2026-11-05']);
    expect(result._meta.message).toBe('3 recent runs');
  });

  it('accepts the automation name in place of its id', async () => {
    save(trace('t1', '2026-11-30T23:00:00Z'));
    const result = await handleGetHcAutomationRuns({ home: HOME_KEY, id: 'goodnight' });
    expect(result.runs).toHaveLength(1);
  });

  it('gives an empty list for an automation that has not run', async () => {
    const result = await handleGetHcAutomationRuns({ home: HOME_KEY, id: AUTOMATION_ID });
    expect(result.runs).toEqual([]);
    expect(result._meta.message).toBe('0 recent runs');
  });

  it("never returns another automation's runs", async () => {
    save(trace('other', '2026-11-30T23:00:00Z'), 'some-other-automation');
    expect((await handleGetHcAutomationRuns({ home: HOME_KEY, id: AUTOMATION_ID })).runs).toEqual([]);
  });

  it('holds the limit between 1 and 20', async () => {
    for (let n = 0; n < 25; n++) save(trace(`t${n}`, `2026-11-01T${String(n % 24).padStart(2, '0')}:00:${String(n).padStart(2, '0')}Z`));
    expect((await handleGetHcAutomationRuns({ home: HOME_KEY, id: AUTOMATION_ID, limit: 500 })).runs).toHaveLength(20);
    expect((await handleGetHcAutomationRuns({ home: HOME_KEY, id: AUTOMATION_ID, limit: 0 })).runs).toHaveLength(1);
  });

  it('answers for last night, past the runs that stopped at their conditions since', async () => {
    const armed = [{ type: 'trigger' }, { type: 'action', nodeId: 'arm', result: 'executed' }];
    const night = (minute: number) => `2026-11-02T02:${String(minute).padStart(2, '0')}:00Z`;
    for (let i = 0; i < 6; i++) save(trace(`n${i}`, night(i * 5), { steps: armed, ...(i === 0 && { status: 'error' }) }));
    for (let i = 0; i < 30; i++) save(trace(`d${i}`, `2026-11-02T10:${String(i).padStart(2, '0')}:00Z`, { status: 'stopped' }));

    const ask = (extra: object) => handleGetHcAutomationRuns({ home: HOME_KEY, id: AUTOMATION_ID, ...extra });
    const lastNight = await ask({ start: '2026-11-02T00:00:00Z', end: '2026-11-02T03:00:00+01:00', limit: 2 });
    expect(lastNight.runs).toHaveLength(0);
    const asked = await ask({ start: '2026-11-02T02:00:00Z', end: '2026-11-02T06:00:00Z', limit: 2 });
    expect(asked.runs.map((run) => run.started_at)).toEqual([night(25), night(20)]);
    expect(asked.summary).toEqual({
      runs: 6, acted: 6, did_nothing: 0, failed: 1, first: night(0), last: night(25), oldest_kept: night(0),
    });

    expect((await ask({})).summary).toMatchObject({ runs: 36, acted: 6, did_nothing: 30 });
    expect((await ask({ acted_only: true, limit: 1 })).runs[0].started_at).toBe(night(25));
    await expect(ask({ start: 'last night' })).rejects.toThrow(/start is not an ISO 8601 time/);
    await expect(ask({ start: night(5), end: night(0) })).rejects.toThrow(/start must be before end/);
  });

  it('says what to do when the automation is unknown', async () => {
    await expect(handleGetHcAutomationRuns({ home: HOME_KEY, id: 'nope' })).rejects.toThrow(/get_hc_automations/);
  });
});
