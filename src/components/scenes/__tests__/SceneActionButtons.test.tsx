// @vitest-environment jsdom
/**
 * The big button at the top of a scene's sheet, made for each kind of scene.
 */
import type React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Lock, Power } from 'lucide-react';
import { SlideToAct, RoundAction, WindowCard } from '../SceneActionButtons';
import { getIconColor } from '@/components/widgets/iconColors';

afterEach(cleanup);
const colors = getIconColor('lock');

describe('SlideToAct', () => {
  const renderSlide = (onAct = vi.fn(), running = false) => {
    render(
      <SlideToAct label="Lock 1 door" hint="Slide to lock 1 door" runningLabel="Locking…" running={running} onAct={onAct} colors={colors} Icon={Lock} />,
    );
    return onAct;
  };

  it('does not run from a tap: a brush of the screen must not lock the house', () => {
    const onAct = renderSlide();
    const thumb = screen.getByRole('button', { name: 'Lock 1 door' });
    fireEvent.pointerDown(thumb, { clientX: 10, pointerId: 1 });
    fireEvent.pointerUp(thumb, { clientX: 10, pointerId: 1 });
    fireEvent.click(thumb, { detail: 1 });
    expect(onAct).not.toHaveBeenCalled();
  });

  it('leaves nothing running when the sheet closes inside a tap’s nudge', () => {
    // The nudge back used to outlive the thumb, and set state on it 260ms
    // later — in a test run, after jsdom's window was gone (main, 2026-12-05).
    vi.useFakeTimers();
    try {
      const { unmount } = render(
        <SlideToAct label="Lock 1 door" hint="Slide to lock 1 door" runningLabel="Locking…" running={false} onAct={vi.fn()} colors={colors} Icon={Lock} />,
      );
      const thumb = screen.getByRole('button', { name: 'Lock 1 door' });
      fireEvent.pointerDown(thumb, { clientX: 10, pointerId: 1 });
      fireEvent.pointerUp(thumb, { clientX: 10, pointerId: 1 });
      expect(vi.getTimerCount()).toBe(1);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('runs from the keyboard or a screen reader, which cannot slide', () => {
    const onAct = renderSlide();
    fireEvent.click(screen.getByRole('button', { name: 'Lock 1 door' }), { detail: 0 });
    expect(onAct).toHaveBeenCalledTimes(1);
  });

  it('says what it is doing while it works, and cannot be pressed again', () => {
    const onAct = renderSlide(vi.fn(), true);
    expect(screen.getByText('Locking…')).toBeTruthy();
    const thumb = screen.getByRole('button', { name: 'Lock 1 door' }) as HTMLButtonElement;
    expect(thumb.disabled).toBe(true);
    fireEvent.click(thumb, { detail: 0 });
    expect(onAct).not.toHaveBeenCalled();
  });
});

describe('RoundAction', () => {
  it('is one press, named for what it does', () => {
    const onAct = vi.fn();
    render(<RoundAction label="Turn off 4 accessories" runningLabel="Turning off…" running={false} onAct={onAct} colors={colors} Icon={Power} />);
    fireEvent.click(screen.getByRole('button', { name: 'Turn off 4 accessories' }));
    expect(onAct).toHaveBeenCalledTimes(1);
  });
});

describe('WindowCard', () => {
  const card = (props: Partial<React.ComponentProps<typeof WindowCard>> = {}) => (
    <WindowCard
      label="Close 1 blind" runningLabel="Closing…" running={false} onAct={vi.fn()} colors={colors}
      closed={7} total={8} down={87.5} note="Bedroom 1 is open" {...props}
    />
  );

  it('draws the blind where they are now, and says how many are closed and which is not', () => {
    const { container } = render(card());
    expect(container.querySelector<HTMLElement>('.scene-window-blind')!.style.height).toBe('87.5%');
    expect(screen.getByText('7 of 8 closed')).toBeTruthy();
    expect(screen.getByText('Bedroom 1 is open')).toBeTruthy();
  });

  it('brings it the rest of the way down while it closes, and up while it opens', () => {
    const { container, rerender } = render(card({ running: true }));
    const blind = () => container.querySelector<HTMLElement>('.scene-window-blind')!;
    expect(blind().style.height).toBe('100%');
    rerender(card({ running: true, opening: true }));
    expect(blind().style.height).toBe('0%');
  });

  it('is one press, named for what it does', () => {
    const onAct = vi.fn();
    render(card({ onAct }));
    fireEvent.click(screen.getByRole('button', { name: 'Close 1 blind' }));
    expect(onAct).toHaveBeenCalledTimes(1);
  });
});
