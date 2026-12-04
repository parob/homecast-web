// @vitest-environment jsdom
/**
 * Off | On: both commands in words, the state as which one is picked.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { trackWrite, accessoryKey, SHOW_DELAY_MS, __resetPendingWrites } from '@/lib/pending-writes';
import { PowerSegments } from '../power-segments';

afterEach(() => { cleanup(); vi.useRealTimers(); __resetPendingWrites(); });

const word = (which: 'Off' | 'On') => screen.getByRole('button', { name: which });
const picked = (which: 'Off' | 'On') => word(which).getAttribute('aria-pressed');

describe('PowerSegments', () => {
  it('picks the end the group is at, and neither word when some are on', () => {
    const { rerender } = render(<PowerSegments state="off" onCheckedChange={vi.fn()} label="Kitchen" />);
    expect([picked('Off'), picked('On')]).toEqual(['true', 'false']);
    rerender(<PowerSegments state="on" onCheckedChange={vi.fn()} label="Kitchen" />);
    expect([picked('Off'), picked('On')]).toEqual(['false', 'true']);
    rerender(<PowerSegments state="mixed" onCheckedChange={vi.fn()} label="Kitchen" />);
    expect([picked('Off'), picked('On')]).toEqual(['false', 'false']);
  });

  it('says the direction of each press, and writes nothing for the end it is already at', () => {
    const onCheckedChange = vi.fn();
    render(<PowerSegments state="on" onCheckedChange={onCheckedChange} />);
    fireEvent.click(word('On'));
    expect(onCheckedChange).not.toHaveBeenCalled();
    fireEvent.click(word('Off'));
    expect(onCheckedChange).toHaveBeenCalledWith(false);
  });

  it('offers both ends when some are on', () => {
    const onCheckedChange = vi.fn();
    render(<PowerSegments state="mixed" onCheckedChange={onCheckedChange} />);
    fireEvent.click(word('On'));
    fireEvent.click(word('Off'));
    expect(onCheckedChange.mock.calls).toEqual([[true], [false]]);
  });

  it('is the two words and nothing else, even when some are on', () => {
    // The count is said beside the control, not inside it.
    const { container } = render(<PowerSegments state="mixed" onCheckedChange={vi.fn()} />);
    expect(container.textContent).toBe('OffOn');
  });

  it('is named for what it switches, and described by the count', () => {
    render(<PowerSegments state="mixed" onCheckedChange={vi.fn()} label="Kitchen lights" description="3 of 8 on" />);
    const group = screen.getByRole('group', { name: 'Kitchen lights' });
    expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent).toBe('3 of 8 on');
  });

  it('does nothing while disabled', () => {
    const onCheckedChange = vi.fn();
    render(<PowerSegments state="off" onCheckedChange={onCheckedChange} disabled />);
    fireEvent.click(word('On'));
    expect(onCheckedChange).not.toHaveBeenCalled();
  });

  it('keeps a press from reaching the card underneath', () => {
    const onCard = vi.fn();
    render(<div onClick={onCard}><PowerSegments state="off" onCheckedChange={vi.fn()} /></div>);
    fireEvent.click(word('On'));
    expect(onCard).not.toHaveBeenCalled();
  });

  it('runs an arc round the control while its write is on its way, with the icon ring', async () => {
    vi.useFakeTimers();
    let settle: () => void = () => {};
    const { container } = render(<PowerSegments state="off" onCheckedChange={vi.fn()} pendingKey={accessoryKey('lamp')} />);
    const ring = () => container.querySelector('[data-power-ring]');
    expect(ring()).toBeNull();

    act(() => { void trackWrite(accessoryKey('lamp'), new Promise<void>(r => { settle = r; })); });
    // Not for a quick answer: the same delay as the icon ring, so nothing flickers.
    expect(ring()).toBeNull();
    await act(async () => { vi.advanceTimersByTime(SHOW_DELAY_MS); });
    expect(ring()).not.toBeNull();
    expect(screen.getByRole('group').getAttribute('aria-busy')).toBe('true');

    await act(async () => { settle(); await vi.runAllTimersAsync(); });
    expect(ring()).toBeNull();
  });

  it('runs the arc when told outright, without the registry', () => {
    const { container } = render(<PowerSegments state="on" onCheckedChange={vi.fn()} pending />);
    expect(container.querySelector('[data-power-ring]')).not.toBeNull();
  });
});
