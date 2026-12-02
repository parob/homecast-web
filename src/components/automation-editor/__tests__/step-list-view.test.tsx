// @vitest-environment jsdom
//
// The automation as a list of steps, as a phone shows it: When, then what to do
// in order, an If's two paths indented under it, and what follows the If back
// at the outer level because it runs either way.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import type { Edge, Node } from '@xyflow/react';
import { ReactFlowProvider } from '@xyflow/react';
import { StepList } from '../panels/StepList';
import { StepNamesContext } from '../step-names-context';
import { buildStepTree, type StepTree } from '../step-list';
import type { FlowNodeData, NodeCategory } from '../constants';
import type { StepNames } from '../step-text';

afterEach(() => cleanup());

let y = 0;
const node = (id: string, category: NodeCategory, nodeType: string, config: Record<string, unknown> = {}, enabled = true): Node<FlowNodeData> => ({
  id, type: 'automationNode', position: { x: 300, y: (y += 100) },
  data: { category, nodeType, label: nodeType, icon: 'Zap', config, isConfigured: true, enabled },
});
const edge = (source: string, target: string, sourceHandle = 'output'): Edge =>
  ({ id: `${source}-${target}-${sourceHandle}`, source, target, sourceHandle, type: 'controlFlow' });

const names: StepNames = {
  accessories: [
    { id: 'door', name: 'Front Door', roomName: 'Hallway' },
    { id: 'lamp', name: 'Hall Lamp', roomName: 'Hallway' },
  ],
  ready: true,
};

// When the door opens: if yes → notify; otherwise nothing; either way → lamp off.
function forked(): StepTree {
  return buildStepTree({
    nodes: [
      node('t', 'trigger', 'device_changed', { accessoryId: 'door', characteristicType: 'contact_state', filterMode: 'value', to: 1 }),
      node('if', 'logic', 'if'),
      node('notify', 'action', 'notify', { title: 'Front door opened', message: 'The front door has opened.' }),
      node('off', 'action', 'set_device', { accessoryId: 'lamp', characteristicType: 'on', value: false }),
    ],
    edges: [edge('t', 'if'), edge('if', 'notify', 'true'), edge('notify', 'off'), edge('if', 'off', 'false')],
  });
}

function renderList(tree: StepTree, props: Partial<React.ComponentProps<typeof StepList>> = {}) {
  const handlers = {
    onOpenStep: vi.fn(), onAddTrigger: vi.fn(), onAddStep: vi.fn(), onViewFlow: vi.fn(),
    onNameChange: vi.fn(), onEnabledChange: vi.fn(),
  };
  render(
    <ReactFlowProvider>
      <StepNamesContext.Provider value={names}>
        <StepList tree={tree} name="Door watch" enabled {...handlers} {...props} />
      </StepNamesContext.Provider>
    </ReactFlowProvider>,
  );
  return handlers;
}

describe('the step list', () => {
  it('reads as sentences under When and Do', () => {
    renderList(forked());
    expect(within(screen.getByTestId('steps-when')).getByText('Front Door opens')).toBeTruthy();
    const doSection = screen.getByTestId('steps-do');
    expect(within(doSection).getByText('Front door opened')).toBeTruthy();
    expect(within(doSection).getByText('Turn off Hall Lamp')).toBeTruthy();
    expect(screen.getByTestId('steps-do').textContent).not.toMatch(/Set Device|Device Changed/);
  });

  it('indents an If’s paths, says an empty one carries on, and marks what follows', () => {
    renderList(forked());
    const yes = screen.getByTestId('path-yes');
    const otherwise = screen.getByTestId('path-otherwise');
    expect(within(yes).getByText('Front door opened')).toBeTruthy();
    expect(within(otherwise).getByText(/Nothing yet\. The automation carries on below\./)).toBeTruthy();
    // The step after the block is on neither path.
    expect(within(yes).queryByText('Turn off Hall Lamp')).toBeNull();
    expect(screen.getByTestId('step-off').textContent).toContain('Runs either way');
  });

  it('folds a path away and back', () => {
    renderList(forked());
    const yes = screen.getByTestId('path-yes');
    const toggle = within(yes).getByRole('button', { name: /If yes/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(within(yes).getByText('1 step, folded away')).toBeTruthy();
    expect(within(yes).queryByText('Front door opened')).toBeNull();
    fireEvent.click(toggle);
    expect(within(yes).getByText('Front door opened')).toBeTruthy();
  });

  it('adds at the end, or at the end of one path, and says where', () => {
    const handlers = renderList(forked());
    fireEvent.click(screen.getByTestId('add-step'));
    expect(handlers.onAddStep).toHaveBeenLastCalledWith(expect.objectContaining({
      where: 'At the end', owners: [{ id: 't' }],
    }));

    fireEvent.click(within(screen.getByTestId('path-otherwise')).getByTestId('add-step-in-path'));
    const target = handlers.onAddStep.mock.calls.at(-1)![0];
    expect(target.owners).toEqual([{ id: 'if', handle: 'false' }]);
    expect(target.items).toEqual([]);
    expect(target.where).toMatch(/^Otherwise, under/);
  });

  it('opens a step, adds a trigger and switches to the flow', () => {
    const handlers = renderList(forked());
    fireEvent.click(screen.getByTestId('step-notify'));
    expect(handlers.onOpenStep).toHaveBeenCalledWith('notify');
    fireEvent.click(screen.getByTestId('add-trigger'));
    expect(handlers.onAddTrigger).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('add-trigger').textContent).toContain('Add another trigger');
    fireEvent.click(screen.getByTestId('view-as-flow'));
    expect(handlers.onViewFlow).toHaveBeenCalledTimes(1);
  });

  it('carries the name and the on/off switch', () => {
    const handlers = renderList(forked());
    const input = screen.getByLabelText('Automation name') as HTMLInputElement;
    expect(input.value).toBe('Door watch');
    fireEvent.change(input, { target: { value: 'Front door' } });
    expect(handlers.onNameChange).toHaveBeenCalledWith('Front door');
    fireEvent.click(screen.getByRole('switch', { name: 'Automation on' }));
    expect(handlers.onEnabledChange).toHaveBeenCalledWith(false);
  });

  it('offers run history, Delete and Test now where they apply', () => {
    const onRunHistory = vi.fn(); const onDelete = vi.fn(); const onTest = vi.fn();
    renderList(forked(), { status: 'Ran today at 07:00', onRunHistory, onDelete, onTest });
    const history = screen.getByTestId('open-run-history');
    expect(history.textContent).toContain('Ran today at 07:00');
    fireEvent.click(history);
    fireEvent.click(screen.getByTestId('delete-automation'));
    fireEvent.click(screen.getByTestId('test-now'));
    expect(onRunHistory).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onTest).toHaveBeenCalledTimes(1);
  });

  it('leaves out what a new automation does not have yet', () => {
    renderList(buildStepTree({ nodes: [], edges: [] }));
    expect(screen.queryByTestId('open-run-history')).toBeNull();
    expect(screen.queryByTestId('delete-automation')).toBeNull();
    expect(screen.getByTestId('add-trigger').textContent).toContain('Add a trigger');
    expect(screen.getByTestId('steps-when').textContent).toBe('WhenAdd a trigger');
  });

  it('says a step whose accessory has gone, and shows loose steps and conditions', () => {
    const tree = buildStepTree({
      nodes: [
        node('t1', 'trigger', 'schedule', { scheduleMode: 'time', at: '07:00' }),
        node('t2', 'trigger', 'schedule', { scheduleMode: 'sun', event: 'sunset' }),
        node('c', 'condition', 'time', { after: '06:00', before: '22:00' }),
        node('gone', 'action', 'set_device', { accessoryId: 'missing', characteristicType: 'on', value: true }),
        node('off', 'action', 'delay', { minutes: 5 }, false),
        node('stray', 'action', 'notify', { message: 'Hello' }),
      ],
      edges: [edge('t1', 'c'), edge('t2', 'c'), edge('c', 'gone'), edge('gone', 'off')],
    });
    renderList(tree);
    expect(screen.getByTestId('steps-when').textContent).toContain('When any of these happens');
    expect(within(screen.getByTestId('steps-only-if')).getByText('Between 06:00 and 22:00')).toBeTruthy();
    expect(screen.getByTestId('step-gone').textContent).toContain('This accessory is no longer in the home');
    // A step switched off is still listed, dimmed.
    expect(screen.getByTestId('step-off').className).toContain('opacity-45');
    expect(within(screen.getByTestId('steps-loose')).getByText('Send a notification')).toBeTruthy();
    expect(screen.getByTestId('steps-loose').textContent).toContain('they never run');
  });

  it('shows what it is given above the sections', () => {
    render(
      <ReactFlowProvider>
        <StepNamesContext.Provider value={names}>
          <StepList
            tree={buildStepTree({ nodes: [], edges: [] })}
            name="" enabled onNameChange={() => {}} onEnabledChange={() => {}}
            onOpenStep={() => {}} onAddTrigger={() => {}} onAddStep={() => {}} onViewFlow={() => {}}
          >
            <p>Describe it to the Agent</p>
          </StepList>
        </StepNamesContext.Provider>
      </ReactFlowProvider>,
    );
    expect(screen.getByText('Describe it to the Agent')).toBeTruthy();
  });
});
