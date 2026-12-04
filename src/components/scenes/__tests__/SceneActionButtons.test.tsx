// @vitest-environment jsdom
/**
 * The big button at the top of a scene's sheet, made for each kind of scene.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Lock, Power } from 'lucide-react';
import { SlideToAct, RoundAction, BlindsCard } from '../SceneActionButtons';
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

describe('BlindsCard', () => {
  it('shows the blind up at rest when closing, and down while it closes', () => {
    const { container, rerender } = render(
      <BlindsCard verb="Close" what="1 blind" runningLabel="Closing…" running={false} onAct={vi.fn()} colors={colors} />,
    );
    const blind = () => container.querySelector<HTMLElement>('.scene-blind')!;
    expect(blind().style.height).toBe('22%');
    rerender(<BlindsCard verb="Close" what="1 blind" runningLabel="Closing…" running onAct={vi.fn()} colors={colors} />);
    expect(blind().style.height).toBe('100%');
    expect(screen.getByText('Closing…')).toBeTruthy();
  });

  it('starts down and goes up when opening', () => {
    const { container } = render(
      <BlindsCard verb="Open" what="1 blind" runningLabel="Opening…" running={false} opening onAct={vi.fn()} colors={colors} />,
    );
    expect(container.querySelector<HTMLElement>('.scene-blind')!.style.height).toBe('100%');
    expect(screen.getByRole('button', { name: 'Open 1 blind' })).toBeTruthy();
  });
});
