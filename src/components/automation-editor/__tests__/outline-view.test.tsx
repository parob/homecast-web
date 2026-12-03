// @vitest-environment jsdom
/**
 * The outline: the editor's view of an automation on every screen.
 *
 * Steps read as sentences; a block holds its paths, each with its own way to
 * add a step; a run is marked on the steps themselves; and nothing shows an
 * accessory's id where its name belongs.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import type { Automation } from '@/automation/types/automation';
import { OutlineView } from '../panels/OutlineView';
import { StepNamesContext } from '../step-names-context';
import type { StepNames } from '../step-text';
import { automationToOutline } from '../outline/convert';
import type { Outline } from '../outline/model';
import type { NodeRunState } from '../run-view';
import { layoutOutline } from '../outline/layout';
import { pathLabel } from '../outline/labels';

afterEach(() => cleanup());

const automation = {
  id: 'a', name: 'Evening arrival', homeId: 'h', enabled: true, mode: 'single',
  triggers: [{ type: 'state', id: 't1', accessoryId: 'door', characteristicType: 'contact_state', to: 1 }],
  conditions: { operator: 'and', conditions: [{ type: 'sun', id: 'c1', after: 'sunset' }] },
  actions: [
    {
      type: 'choose', id: 'ch',
      choices: [{ conditions: { operator: 'and', conditions: [{ type: 'state', id: 'k', accessoryId: 'tv', characteristicType: 'active', value: 1 }] }, actions: [{ type: 'execute_scene', id: 's1', sceneId: 'movie' }] }],
      default: [{ type: 'execute_scene', id: 's2', sceneId: 'welcome' }],
    },
    {
      type: 'wait_for_trigger', id: 'w',
      triggers: [{ type: 'state', id: 'wt', accessoryId: 'door', characteristicType: 'contact_state', to: 0 }],
      timeout: { minutes: 10 },
      onTimeout: [{ type: 'notify', id: 'n1', message: 'Front door is still open' }],
    },
    { type: 'set_characteristic', id: 'gone', accessoryId: '84541D39-03A7-5F29-B324-308D33B3BCC5', characteristicType: 'on', value: true },
  ],
  metadata: { createdAt: '', updatedAt: '', triggerCount: 0 },
} as unknown as Automation;

const names: StepNames = {
  accessories: [
    { id: 'door', name: 'Front Door', roomName: 'Hallway' },
    { id: 'tv', name: 'Living Room TV', roomName: 'Living Room' },
  ],
  scenes: [{ id: 'movie', name: 'Movie Night' }, { id: 'welcome', name: 'Welcome Home' }],
  ready: true,
};

function show(outline: Outline, props: Partial<React.ComponentProps<typeof OutlineView>> = {}, stepNames: StepNames = names) {
  const onAdd = vi.fn();
  const onOpenStep = vi.fn();
  render(
    <StepNamesContext.Provider value={stepNames}>
      <OutlineView
        outline={outline}
        variant="desktop"
        onOpenStep={onOpenStep}
        onAdd={onAdd}
        onConditionLogic={() => {}}
        labels={{ names: { accessories: stepNames.accessories as never } }}
        {...props}
      />
    </StepNamesContext.Provider>,
  );
  return { onAdd, onOpenStep };
}

describe('the outline', () => {
  it('reads as sentences: When, Only if, and the steps in order', () => {
    show(automationToOutline(automation));
    expect(within(screen.getByTestId('steps-when')).getByText('Front Door opens')).toBeTruthy();
    expect(within(screen.getByTestId('steps-only-if')).getByText("It's after sunset")).toBeTruthy();
    expect(screen.getByText('Choose one path')).toBeTruthy();
    expect(screen.getByText('Run Movie Night')).toBeTruthy();
    expect(screen.getByText('Wait until Front Door closes')).toBeTruthy();
  });

  it('holds each path under its block, named for what it is', () => {
    show(automationToOutline(automation));
    expect(screen.getByText('If Living Room TV · Active is On')).toBeTruthy();
    expect(screen.getAllByText('Otherwise').length).toBeGreaterThan(0);
    expect(screen.getByText('If it times out')).toBeTruthy();
    expect(screen.getByText('Front door is still open')).toBeTruthy();
  });

  it('adds a step to a path, or at the end, saying where', () => {
    const { onAdd } = show(automationToOutline(automation));
    fireEvent.click(screen.getByRole('button', { name: 'Add a step to If it times out' }));
    expect(onAdd).toHaveBeenLastCalledWith({ kind: 'step', place: { pathId: 'w:timeout' }, where: 'If it times out, under “Wait until Front Door closes”' });
    fireEvent.click(screen.getByTestId('add-step'));
    expect(onAdd).toHaveBeenLastCalledWith({ kind: 'step', place: { pathId: null }, where: 'At the end' });
    fireEvent.click(screen.getByTestId('add-condition'));
    expect(onAdd).toHaveBeenLastCalledWith({ kind: 'condition' });
  });

  it('opens a step’s settings when it is chosen', () => {
    const { onOpenStep } = show(automationToOutline(automation));
    fireEvent.click(screen.getByTestId('step-s1'));
    expect(onOpenStep).toHaveBeenCalledWith('s1');
  });

  it('says an accessory has gone instead of showing its id', () => {
    show(automationToOutline(automation));
    const row = screen.getByTestId('step-gone');
    expect(row.textContent).toContain('This accessory is no longer in the home');
    expect(document.body.textContent).not.toMatch(/84541D39/);
  });

  it('does not call an accessory gone before the home has loaded', () => {
    show(automationToOutline(automation), {}, { ready: false });
    expect(screen.getByTestId('step-gone').textContent).not.toContain('no longer');
    expect(document.body.textContent).not.toMatch(/84541D39/);
  });

  it('marks a run on the steps: what ran, what failed and why, which paths were not taken', () => {
    const states = new Map<string, NodeRunState>([
      ['t1', { executionState: 'completed' }],
      ['ch', { executionState: 'completed' }],
      ['s2', { executionState: 'completed', executionTime: 400 }],
      ['w', { executionState: 'completed' }],
      ['gone', { executionState: 'failed', executionError: 'Accessory did not respond' }],
    ]);
    show(automationToOutline(automation), { run: { states } });
    expect(screen.getByTestId('step-error-gone').textContent).toBe('Accessory did not respond');
    const choicePath = screen.getAllByTestId('path-choice')[0];
    expect(within(choicePath).getByText('Not taken')).toBeTruthy();
    // No adding while a run is shown.
    expect(screen.queryByTestId('add-step')).toBeNull();
  });

  it('shows a skipped step as skipped', () => {
    const outline = automationToOutline({ ...automation, actions: [{ type: 'notify', id: 'q', message: 'Hi', enabled: false }] } as Automation);
    show(outline);
    expect(screen.getByTestId('step-q').textContent).toContain('Skipped');
  });

  it('on a phone, carries the name, History, the Flow view, Delete and Test', () => {
    const onViewFlow = vi.fn();
    render(
      <StepNamesContext.Provider value={names}>
        <OutlineView
          outline={automationToOutline(automation)}
          variant="phone"
          onOpenStep={() => {}}
          onAdd={() => {}}
          onConditionLogic={() => {}}
          labels={{}}
          phone={{ name: 'Evening arrival', onNameChange: () => {}, enabled: true, onEnabledChange: () => {}, onViewFlow, onHistory: () => {}, onDelete: () => {}, onTest: () => {} }}
        />
      </StepNamesContext.Provider>,
    );
    expect((screen.getByTestId('automation-name-input') as HTMLInputElement).value).toBe('Evening arrival');
    fireEvent.click(screen.getByTestId('view-as-flow'));
    expect(onViewFlow).toHaveBeenCalled();
    expect(screen.getByTestId('open-run-history')).toBeTruthy();
    expect(screen.getByTestId('test-now')).toBeTruthy();
  });
});

describe('the Flow view’s layout', () => {
  const outline = automationToOutline(automation);
  const layout = layoutOutline(outline, (path, i, block) => pathLabel(path, i, block));

  it('draws every step once, laid out for you', () => {
    const steps = layout.nodes.filter((n) => n.type === 'step').map((n) => n.id).sort();
    expect(steps).toEqual(['c1', 'ch', 'gone', 'n1', 's1', 's2', 't1', 'w'].sort());
    expect(layout.nodes.every((n) => n.draggable === false && n.connectable === false)).toBe(true);
  });

  it('labels the connector into each path', () => {
    const labels = layout.edges.map((e) => e.data?.label).filter(Boolean);
    expect(labels).toEqual(expect.arrayContaining(['Otherwise', 'If it times out']));
  });

  it('knows where a step added on each connector goes', () => {
    const into = (target: string) => layout.edges.find((e) => e.target === target)?.data?.place;
    // The step after the Choose comes back at the top level, after it.
    expect(into('w')).toEqual({ pathId: null, index: 1 });
    expect(into('gone')).toEqual({ pathId: null, index: 2 });
  });

  it('puts the paths of a block side by side, under it', () => {
    const at = (id: string) => layout.nodes.find((n) => n.id === id)!.position;
    expect(at('s1').y).toBe(at('s2').y);
    expect(at('s1').x).toBeLessThan(at('s2').x);
    expect(at('s1').y).toBeGreaterThan(at('ch').y);
    expect(at('w').y).toBeGreaterThan(at('s1').y);
  });
});
