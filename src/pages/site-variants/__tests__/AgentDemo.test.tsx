// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AgentPane } from '../AgentDemo';
import { useHomeState, type Home } from '@/components/marketing/landing/demos/home-state';

// The pane and this test share one home, the way the pane and the dashboard do.
let home!: Home;
function Harness() {
  home = useHomeState();
  return <AgentPane home={home} />;
}

const settle = () => act(() => { vi.advanceTimersByTime(1000); });
/** Tap a suggestion on the first-open screen. */
const tap = (request: RegExp) => { fireEvent.click(screen.getByRole('button', { name: request })); settle(); };
/** Send the message the box already holds. */
const send = () => { fireEvent.click(screen.getByRole('button', { name: 'Send' })); settle(); };
const box = () => screen.getByLabelText('Message Agent') as HTMLInputElement;
const sendDisabled = () => (screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('AgentPane', () => {
  it("opens on the panel's first-open screen, with its own four suggestions and nothing to send", () => {
    render(<Harness />);
    expect(screen.getByText('Ask about your home, or tell it what to do.')).toBeTruthy();
    for (const suggestion of ["What's on right now?", 'Is anything unlocked or left open?', 'How warm is it at home?', 'Help me set up an automation']) {
      expect(screen.getByRole('button', { name: suggestion })).toBeTruthy();
    }
    expect(box().value).toBe('');
    expect(sendDisabled()).toBe(true);
  });

  it('answers from the home as it is, not from a fixed line', () => {
    render(<Harness />);
    act(() => home.patch({ lights: { ...home.s.lights, on: false }, fan: { ...home.s.fan, on: false }, kitchenLights: false, gardenLights: false }));
    tap(/What's on right now/);
    expect(screen.getByText('Looked at 9 accessories')).toBeTruthy();
    expect(screen.getByText('Nothing is on.')).toBeTruthy();
  });

  it('writes the next request into the box itself, and takes no typing', () => {
    render(<Harness />);
    tap(/How warm is it/);
    // The box cannot be typed in: nothing here reads free text.
    expect(box().readOnly).toBe(true);
    expect(box().value).toBe('Make the bedroom ready for sleep');
  });

  it('changes the shared home, shows each change as from → to in one block, and undoes it', () => {
    render(<Harness />);
    const before = { lights: home.s.lights, blinds: home.s.blinds, fan: home.s.fan };
    tap(/What's on right now/);
    send();
    expect(home.s.lights.on).toBe(false);
    expect(home.s.blinds).toBe(0);
    expect(home.s.fan).toEqual({ on: true, speed: 25 });
    // One line for the run of things it did, as the panel groups them.
    expect(screen.getByText('Changed 3 accessories', { exact: false }).parentElement!.textContent).toBe('Looked at 5 accessories · Changed 3 accessories');
    expect(screen.getByText(`Was ${before.lights.brightness}%, now off`)).toBeTruthy();
    expect(screen.getByText('Puts all 3 back as they were')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(home.s.lights).toEqual(before.lights);
    expect(home.s.blinds).toBe(before.blinds);
    expect(home.s.fan).toEqual(before.fan);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.getByText('Put back as it was')).toBeTruthy();
  });

  it('does not unlock until the card is tapped, then says so in one line', () => {
    render(<Harness />);
    tap(/What's on right now/);
    send(); // bedroom
    send(); // unlock
    expect(screen.getByRole('group', { name: 'Unlock Lock?' })).toBeTruthy();
    expect(screen.getByText('Demo Home · Front Door')).toBeTruthy();
    expect(screen.getByText('Nothing happens until you tap Unlock. This request expires in 5 minutes.')).toBeTruthy();
    expect(home.s.locked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(home.s.locked).toBe(false);
    expect(screen.getByText('Unlocked Lock')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Unlock Lock?' })).toBeNull();
  });

  it('holds the next message back while a card is waiting, and changes nothing on Cancel', () => {
    render(<Harness />);
    tap(/What's on right now/);
    send();
    send();
    expect(box().value).toBe('');
    expect(sendDisabled()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(home.s.locked).toBe(true);
    expect(screen.getByText('Cancelled. Nothing was changed.')).toBeTruthy();
    expect(box().value).toMatch(/^Every night at 11/);
  });

  it('follows "Help me set up an automation" with the automation, created only on a tap', () => {
    render(<Harness />);
    tap(/Help me set up an automation/);
    expect(box().value).toMatch(/^Every night at 11/);
    send();
    expect(screen.getByRole('group', { name: 'Create automation “Nightly check”?' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByText('Created automation “Nightly check”')).toBeTruthy();
  });

  it('starts over from the first-open screen', () => {
    render(<Harness />);
    tap(/Is anything unlocked/);
    expect(screen.getByText('No. The front door is locked and nothing is open.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New conversation' }));
    expect(screen.getByText('Ask about your home, or tell it what to do.')).toBeTruthy();
  });
});
