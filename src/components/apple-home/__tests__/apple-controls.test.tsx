// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppleChips } from '@/components/apple-home/AppleChips';
import { AppleMenuSection, AppleSideMenu } from '@/components/apple-home/AppleSideMenu';
import { AppleDial } from '@/components/widgets/shared/AppleDial';
import { AppleModeMenu } from '@/components/widgets/shared/AppleModeMenu';

afterEach(cleanup);

describe('the chips', () => {
  const chips = [{ category: 'climate' as const, label: 'Climate' }, { category: 'lights' as const, label: 'Lights', value: '2 On' }];
  it('opens another category, and closes the one that is open', () => {
    const onOpen = vi.fn(); const onClose = vi.fn();
    render(<AppleChips chips={chips} selected="lights" onOpen={onOpen} onClose={onClose} />);
    expect(screen.getByRole('button', { name: /lights/i, pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /climate/i }));
    expect(onOpen).toHaveBeenCalledWith('climate');
    fireEvent.click(screen.getByRole('button', { name: /lights/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe('the dial', () => {
  const dial = (props = {}) => {
    const onChange = vi.fn();
    render(<AppleDial value={21} min={10} max={30} onChange={onChange} label="Heat to" color="#f90" {...props} />);
    return { onChange, slider: screen.getByRole('slider') };
  };
  it('moves half a degree at a time and says where it is', () => {
    const { onChange, slider } = dial();
    expect(slider.getAttribute('aria-valuetext')).toBe('Heat to 21°');
    fireEvent.keyDown(slider, { key: 'ArrowUp' });
    fireEvent.keyDown(slider, { key: 'ArrowDown' });
    expect(onChange.mock.calls).toEqual([[21.5], [20.5]]);
  });
  it('writes nothing past its end', () => {
    const { onChange, slider } = dial({ value: 30 });
    fireEvent.keyDown(slider, { key: 'ArrowUp' });
    expect(onChange).not.toHaveBeenCalled();
  });
  it('is inert when disabled', () => {
    const { onChange, slider } = dial({ disabled: true });
    fireEvent.keyDown(slider, { key: 'ArrowUp' });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('the mode menu', () => {
  it('runs the mode that was picked', () => {
    const heat = vi.fn(); const off = vi.fn();
    render(<AppleModeMenu modes={[{ key: 'off', label: 'Off', isSelected: false, onClick: off }, { key: 'heat', label: 'Heat', isSelected: true, onClick: heat }]} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Mode: Heat' }), { key: 'Enter' });
    expect(screen.getByRole('menuitemradio', { name: 'Heat' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Off' }));
    expect(off).toHaveBeenCalledTimes(1);
    expect(heat).not.toHaveBeenCalled();
  });
});

describe('a side menu section', () => {
  afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

  it('keeps its rows while they slide away, then drops them, and remembers', () => {
    vi.useFakeTimers();
    render(<AppleMenuSection id="rooms" title="Rooms"><p>Bedroom</p></AppleMenuSection>);
    const heading = screen.getByRole('button', { name: 'Rooms' });
    fireEvent.click(heading);
    expect(heading.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Bedroom')).not.toBeNull();
    act(() => { vi.advanceTimersByTime(450); });
    expect(screen.queryByText('Bedroom')).toBeNull();
    expect(localStorage.getItem('homecast-apple-menu-rooms')).toBe('closed');
    fireEvent.click(heading);
    expect(screen.queryByText('Bedroom')).not.toBeNull();
  });
});

describe('the side menu', () => {
  it('marks itself as in use from a press in it to a press outside it', () => {
    render(<><AppleSideMenu homeSelected onHome={() => {}} categories={[]} category={null} onCategory={() => {}} rooms={null} /><p>The page</p></>);
    const menu = screen.getByRole('navigation', { name: 'Home' });
    expect(menu.hasAttribute('data-active')).toBe(false);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Home' }));
    expect(menu.hasAttribute('data-active')).toBe(true);
    fireEvent.pointerDown(screen.getByText('The page'));
    expect(menu.hasAttribute('data-active')).toBe(false);
  });
});
