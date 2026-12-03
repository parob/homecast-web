// @vitest-environment jsdom
//
// Choosing what to add. The same words and groups on a phone (a sheet of
// tiles) and a desktop (a panel with a line about each): it asks in terms of
// what the step does, and says where the step will land.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';

const agent = vi.hoisted(() => ({ available: true }));
vi.mock('@/lib/agent-launch', () => ({ useAgentAvailable: () => agent.available }));

import { StepPicker, offeredTypes } from '../panels/StepPicker';
import { ALL_NODE_DEFINITIONS } from '../constants';

afterEach(() => { cleanup(); agent.available = true; });

describe.each(['sheet', 'panel'] as const)('the add-a-step picker (%s)', (layout) => {
  it('offers steps in groups, in words, and says where the step goes', () => {
    render(<StepPicker kind="step" layout={layout} where="Under If yes" onPick={() => {}} onClose={() => {}} />);
    const picker = screen.getByTestId('step-picker');
    expect(within(picker).getByRole('heading', { name: 'Add a step' })).toBeTruthy();
    expect(within(picker).getByText('Under If yes')).toBeTruthy();
    for (const heading of ['Do something', 'Wait', 'Decide', 'Together and again', 'More']) {
      expect(within(picker).getByRole('heading', { name: heading })).toBeTruthy();
    }
    expect(within(picker).getByText('Set an accessory')).toBeTruthy();
    expect(within(picker).getByText('Choose one path')).toBeTruthy();
    expect(within(picker).getByText('Do things at the same time')).toBeTruthy();
    // No engine names: a person is asked what the step does.
    expect(picker.textContent).not.toMatch(/Device Changed|Set Device|HTTP Request|Sub-workflow|Merge|Sticky/);
  });

  it('hands back the step to add', () => {
    const onPick = vi.fn();
    render(<StepPicker kind="step" layout={layout} onPick={onPick} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('pick-notify'));
    expect(onPick.mock.calls[0][0]).toMatchObject({ type: 'notify', category: 'action' });
    fireEvent.click(screen.getByTestId('pick-choose'));
    expect(onPick.mock.calls[1][0]).toMatchObject({ type: 'choose', category: 'logic' });
  });

  it('finds a step by what it says', () => {
    render(<StepPicker kind="step" layout={layout} onPick={() => {}} onClose={() => {}} />);
    fireEvent.change(screen.getByTestId('picker-search'), { target: { value: 'scene' } });
    expect(screen.getByTestId('pick-run_scene')).toBeTruthy();
    expect(screen.queryByTestId('pick-notify')).toBeNull();
  });

  it('offers only triggers when adding a trigger, under one heading', () => {
    const onPick = vi.fn();
    render(<StepPicker kind="trigger" layout={layout} onPick={onPick} onClose={() => {}} />);
    const picker = screen.getByTestId('step-picker');
    expect(within(picker).getByRole('heading', { name: 'Add a trigger' })).toBeTruthy();
    expect(within(picker).getByText('An accessory changes')).toBeTruthy();
    expect(screen.queryByTestId('pick-notify')).toBeNull();
    expect(within(picker).queryByRole('heading', { name: 'When' })).toBeNull();
    fireEvent.click(screen.getByTestId('pick-device_changed'));
    expect(onPick.mock.calls[0][0]).toMatchObject({ type: 'device_changed', category: 'trigger' });
  });

  it('offers conditions when adding to Only if', () => {
    const onPick = vi.fn();
    render(<StepPicker kind="condition" layout={layout} onPick={onPick} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('pick-sun'));
    expect(onPick.mock.calls[0][0]).toMatchObject({ type: 'sun', category: 'condition' });
    expect(screen.getByTestId('pick-time')).toBeTruthy();
  });

  it('offers the Agent only where there is an Agent to ask', () => {
    agent.available = false;
    render(<StepPicker kind="step" layout={layout} onPick={() => {}} onClose={() => {}} />);
    expect(screen.queryByTestId('pick-agent')).toBeNull();
  });

  it('closes', () => {
    const onClose = vi.fn();
    render(<StepPicker kind="step" layout={layout} onPick={() => {}} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('what the picker offers', () => {
  it('is all things the editor can build, and nothing it only keeps', () => {
    const steps = offeredTypes('step');
    expect(steps).toEqual(expect.arrayContaining(['if', 'choose', 'parallel', 'repeat', 'wait', 'delay', 'stop', 'notify']));
    expect(steps).not.toContain('merge');
    expect(steps).not.toContain('sticky_note');
    for (const type of [...steps, ...offeredTypes('trigger')]) {
      expect(ALL_NODE_DEFINITIONS.some((d) => d.type === type), type).toBe(true);
    }
  });
});
