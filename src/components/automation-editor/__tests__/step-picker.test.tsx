// @vitest-environment jsdom
//
// Choosing what to add, on a phone. It asks in terms of what the step does,
// grouped by what you are trying to do, and says where the step will land.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';

const agent = vi.hoisted(() => ({ available: true }));
vi.mock('@/lib/agent-launch', () => ({ useAgentAvailable: () => agent.available }));

import { StepPicker } from '../panels/StepPicker';

afterEach(() => { cleanup(); agent.available = true; });

describe('the add-a-step picker', () => {
  it('offers steps in groups, in words, and says where the step goes', () => {
    render(<StepPicker kind="step" where="Under If yes" onPick={() => {}} onClose={() => {}} />);
    const picker = screen.getByTestId('step-picker');
    expect(within(picker).getByRole('heading', { name: 'Add a step' })).toBeTruthy();
    expect(within(picker).getByText('Under If yes')).toBeTruthy();
    for (const heading of ['Do something', 'Wait', 'Decide', 'More']) {
      expect(within(picker).getByRole('heading', { name: heading })).toBeTruthy();
    }
    expect(within(picker).getByText('Set an accessory')).toBeTruthy();
    expect(within(picker).getByText('If, otherwise')).toBeTruthy();
    // No engine names: a person is asked what the step does.
    expect(picker.textContent).not.toMatch(/Device Changed|Set Device|HTTP Request|Sub-workflow/);
  });

  it('hands back the node to add', () => {
    const onPick = vi.fn();
    render(<StepPicker kind="step" onPick={onPick} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('pick-notify'));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0][0]).toMatchObject({ type: 'notify', category: 'action' });

    fireEvent.click(screen.getByTestId('pick-if'));
    expect(onPick.mock.calls[1][0]).toMatchObject({ type: 'if', category: 'logic' });
  });

  it('offers only triggers when adding a trigger, under one heading', () => {
    const onPick = vi.fn();
    render(<StepPicker kind="trigger" onPick={onPick} onClose={() => {}} />);
    const picker = screen.getByTestId('step-picker');
    expect(within(picker).getByRole('heading', { name: 'Add a trigger' })).toBeTruthy();
    expect(within(picker).getByText('An accessory changes')).toBeTruthy();
    expect(within(picker).getByText('A time of day')).toBeTruthy();
    expect(screen.queryByTestId('pick-notify')).toBeNull();
    // One group: its heading would only repeat the sheet's own.
    expect(within(picker).queryByRole('heading', { name: 'When' })).toBeNull();
    fireEvent.click(screen.getByTestId('pick-device_changed'));
    expect(onPick.mock.calls[0][0]).toMatchObject({ type: 'device_changed', category: 'trigger' });
  });

  it('offers the Agent only where there is an Agent to ask', () => {
    agent.available = false;
    render(<StepPicker kind="step" onPick={() => {}} onClose={() => {}} />);
    expect(screen.queryByTestId('pick-agent')).toBeNull();
    cleanup();
    agent.available = true;
    render(<StepPicker kind="step" onPick={() => {}} onClose={() => {}} />);
    expect(screen.getByTestId('pick-agent')).toBeTruthy();
  });

  it('closes', () => {
    const onClose = vi.fn();
    render(<StepPicker kind="step" onPick={() => {}} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
