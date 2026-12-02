// @vitest-environment jsdom
//
// The Agent node in the editor, and the two ways the editor hands over to
// Agent. Everything here is gated on Agent existing for the account: a
// Community build, or a cloud account the server has not switched it on for,
// must look exactly as it did before.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

const agent = vi.hoisted(() => ({ available: false, launch: vi.fn((_launch: unknown) => true) }));
vi.mock('@/lib/agent-launch', () => ({
  useAgentAvailable: () => agent.available,
  isAgentAvailable: () => agent.available,
  launchAgent: (launch: unknown) => agent.launch(launch),
}));
vi.mock('../panels/VersionHistoryPanel', () => ({ VersionHistoryInline: () => null }));

import { automationToGraph } from '../serialization/automationToGraph';
import { graphToAutomation } from '../serialization/graphToAutomation';
import { ACTION_NODES, NODE_OUTPUT_SCHEMAS, isNodeConfigured } from '../constants';
import { getNodeIcon, NODE_ICONS } from '../icons';
import { NodePalette } from '../panels/NodePalette';
import { DescribeAutomation } from '../panels/DescribeAutomation';
import { TraceDetailInline, StepRow } from '../panels/ExecutionHistoryPanel';
import { describeAutomationPrompt, explainFailurePrompt } from '../agent-prompts';
import { EditorCloseContext } from '../editor-close';
import type { AgentAction, Automation } from '@/automation/types/automation';
import { AgentIcon } from '@/components/icons/AgentIcon';

beforeEach(() => { agent.available = false; agent.launch.mockClear(); agent.launch.mockReturnValue(true); });
afterEach(cleanup);

function automationWithAgent(overrides: Partial<AgentAction> = {}): Automation {
  return {
    id: 'auto-1',
    name: 'Night check',
    homeId: 'home-1',
    enabled: true,
    mode: 'single',
    triggers: [{ type: 'time', id: 'trig-1', at: '23:00' }],
    conditions: { operator: 'and', conditions: [] },
    actions: [
      { type: 'agent', id: 'agent-1', prompt: 'Is anything left on downstairs?', access: 'read', ...overrides } as AgentAction,
      { type: 'notify', id: 'notify-1', message: '{{ nodes["agent-1"].data.text }}' },
    ],
    metadata: { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', triggerCount: 0 },
  };
}

/** Open the automation in the editor and save it again, untouched. */
function roundTrip(automation: Automation): AgentAction {
  const { nodes, edges } = automationToGraph(automation);
  const saved = graphToAutomation(nodes, edges, automation.name, automation.homeId, automation.id);
  return saved.actions.find((a) => a.type === 'agent') as AgentAction;
}

describe('the Agent node survives the editor', () => {
  it('keeps its prompt and that it may only read', () => {
    expect(roundTrip(automationWithAgent())).toMatchObject({
      type: 'agent', id: 'agent-1', prompt: 'Is anything left on downstairs?', access: 'read',
    });
  });

  it('keeps that it may control', () => {
    expect(roundTrip(automationWithAgent({ access: 'control' })).access).toBe('control');
  });

  it('reads anything it does not recognise as read-only', () => {
    expect(roundTrip(automationWithAgent({ access: 'anything' as 'read' })).access).toBe('read');
  });

  it('shows on the canvas as an Agent node with its prompt for a subtitle', () => {
    const { nodes } = automationToGraph(automationWithAgent());
    const node = nodes.find((n) => n.id === 'agent-1')!;
    expect(node.data).toMatchObject({ nodeType: 'agent', category: 'action', label: 'Agent', icon: 'Agent', isConfigured: true });
    // Cut to the same 30 characters a Notify's message is.
    expect(node.data.subtitle).toBe('Is anything left on downstairs');
  });

  it('is not configured until it has something to ask', () => {
    expect(isNodeConfigured('agent', 'action', { prompt: '   ' })).toBe(false);
    expect(isNodeConfigured('agent', 'action', { prompt: 'Check the doors' })).toBe(true);
  });

  it('declares the output later nodes can pick from, and has its own icon', () => {
    expect(NODE_OUTPUT_SCHEMAS.agent.map((f) => f.field)).toEqual(['text', 'ok', 'skipped', 'changed']);
    expect(ACTION_NODES.find((d) => d.type === 'agent')?.icon).toBe('Agent');
    expect(getNodeIcon('Agent')).toBe(AgentIcon);
    // A graph saved when the node was drawn with a sparkle from the icon set still gets today's mark.
    expect(getNodeIcon('Sparkle')).toBe(AgentIcon);
    expect(getNodeIcon('Sparkles')).toBe(AgentIcon);
  });
});

describe('the palette', () => {
  it('does not offer the Agent node where there is no Agent', () => {
    render(<NodePalette onAddNode={() => {}} forceVisible />);
    expect(screen.getByText('Notify')).toBeTruthy();
    expect(screen.queryByText('Agent')).toBeNull();
  });

  it('offers it where there is one', () => {
    agent.available = true;
    const onAddNode = vi.fn();
    render(<NodePalette onAddNode={onAddNode} forceVisible />);
    fireEvent.click(screen.getByText('Agent'));
    expect(onAddNode).toHaveBeenCalledWith(expect.objectContaining({ type: 'agent' }));
  });
});

describe('"Describe what you want" on a new automation', () => {
  it('names the home and carries the description', () => {
    expect(describeAutomationPrompt('My Home', '  tell me if the garage is left open  '))
      .toBe('Create a Homecast automation in My Home: tell me if the garage is left open');
    expect(describeAutomationPrompt(undefined, 'lights off at midnight'))
      .toBe('Create a Homecast automation: lights off at midnight');
  });

  it('will not hand over nothing', () => {
    render(<DescribeAutomation homeName="My Home" onHandedOver={() => {}} onStartEmpty={() => {}} />);
    expect((screen.getByRole('button', { name: 'Draft it' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('sends the description to Agent and gets the editor out of the way', () => {
    const onHandedOver = vi.fn();
    render(<DescribeAutomation homeName="My Home" onHandedOver={onHandedOver} onStartEmpty={() => {}} />);
    fireEvent.change(screen.getByLabelText('Describe the automation'), { target: { value: 'porch light on at sunset' } });
    fireEvent.click(screen.getByRole('button', { name: 'Draft it' }));
    expect(agent.launch).toHaveBeenCalledWith({
      text: 'Create a Homecast automation in My Home: porch light on at sunset', send: true,
    });
    expect(onHandedOver).toHaveBeenCalled();
  });

  it('keeps the editor open if Agent could not be opened', () => {
    agent.launch.mockReturnValue(false);
    const onHandedOver = vi.fn();
    render(<DescribeAutomation homeName="My Home" onHandedOver={onHandedOver} onStartEmpty={() => {}} />);
    fireEvent.change(screen.getByLabelText('Describe the automation'), { target: { value: 'porch light on at sunset' } });
    fireEvent.click(screen.getByRole('button', { name: 'Draft it' }));
    expect(onHandedOver).not.toHaveBeenCalled();
  });

  it('steps aside for building by hand', () => {
    const onStartEmpty = vi.fn();
    render(<DescribeAutomation homeName="My Home" onHandedOver={() => {}} onStartEmpty={onStartEmpty} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start empty' }));
    expect(onStartEmpty).toHaveBeenCalled();
    expect(agent.launch).not.toHaveBeenCalled();
  });
});

describe('"Explain this failure" on a run', () => {
  const failed = {
    id: 't1', automationId: 'auto-1', automationName: 'Goodnight', status: 'error', error: 'No response',
    startedAt: '2026-11-30T23:00:00.000Z', finishedAt: '2026-11-30T23:00:10.000Z',
    triggerData: { triggerId: 'trig-1', triggerType: 'time', timestamp: 1 }, steps: [], variables: {},
  };

  it('is absent where there is no Agent', () => {
    render(<TraceDetailInline parsed={failed} />);
    expect(screen.queryByRole('button', { name: 'Explain this failure' })).toBeNull();
  });

  it('is absent on a run that worked', () => {
    agent.available = true;
    render(<TraceDetailInline parsed={{ ...failed, status: 'success', error: undefined }} />);
    expect(screen.queryByRole('button', { name: 'Explain this failure' })).toBeNull();
  });

  it.each(['error', 'timeout'])('asks Agent about a run that ended in %s, and closes the editor', (status) => {
    agent.available = true;
    const closeEditor = vi.fn();
    render(
      <EditorCloseContext.Provider value={closeEditor}>
        <TraceDetailInline parsed={{ ...failed, status }} />
      </EditorCloseContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Explain this failure' }));
    expect(agent.launch).toHaveBeenCalledWith({ text: explainFailurePrompt(failed), send: true });
    expect(closeEditor).toHaveBeenCalled();
  });

  it('asks by name and time, the way a person would', () => {
    const prompt = explainFailurePrompt(failed);
    expect(prompt.startsWith('Why did the automation "Goodnight" fail when it ran at ')).toBe(true);
    expect(prompt.endsWith('?')).toBe(true);
    expect(explainFailurePrompt({})).toBe('Why did this automation fail?');
  });
});

describe('a skipped Agent step in the run history', () => {
  const step = (output: Record<string, unknown>) => ({
    index: 1, type: 'action', nodeId: 'agent-1', nodeType: 'agent', nodeSummary: 'Agent: Is anything left on',
    startedAt: '2026-11-30T23:00:00.000Z', result: 'skipped', output,
  });

  it.each([
    ['allowance', 'Out of allowance'],
    ['rate_limit', 'Ran too often this hour'],
    ['disabled', 'Background Agent is off'],
    ['unavailable', 'Agent unavailable'],
  ])('says why it did nothing (%s)', (skipped, label) => {
    render(<StepRow step={step({ ok: false, text: '', skipped, changed: 0 })} />);
    expect(screen.getByText(label)).toBeTruthy();
  });
});
