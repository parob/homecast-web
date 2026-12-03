// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

let demo = true;
let framed = false;
let mobile = false;
let nativeHeader = false;
const leaveDemoHome = vi.fn();

vi.mock('@/demo/mode', () => ({ get isDemo() { return demo; } }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => mobile }));
vi.mock('@/hooks/useNativeHeader', () => ({ useNativeHeaderActive: () => nativeHeader }));
vi.mock('@/demo/entry', async (original) => ({
  ...(await original<typeof import('@/demo/entry')>()),
  isFramed: () => framed,
  leaveDemoHome: () => leaveDemoHome(),
}));

const { DemoHomeBar } = await import('../DemoHomeBar');

function slots() {
  render(<><DemoHomeBar placement="header" /><DemoHomeBar placement="page" /></>);
  return screen.queryAllByTestId('demo-home-bar').map(el => el.getAttribute('data-placement'));
}

afterEach(() => {
  cleanup();
  demo = true; framed = false; mobile = false; nativeHeader = false;
  leaveDemoHome.mockClear();
});

describe('DemoHomeBar', () => {
  it('draws "Demo home" and "Connect yours" once, in the header on a desktop', () => {
    expect(slots()).toEqual(['header']);
    expect(screen.getByTestId('demo-home-pill').textContent).toBe('Demo home');
    expect(screen.getByRole('button', { name: 'Connect yours' })).toBeTruthy();
  });

  it('draws them at the top of the page on a phone, and under the iOS native header', () => {
    mobile = true;
    expect(slots()).toEqual(['page']);
    cleanup();
    mobile = false; nativeHeader = true;
    expect(slots()).toEqual(['page']);
  });

  it('leaves the demo from Connect yours', () => {
    slots();
    fireEvent.click(screen.getByRole('button', { name: 'Connect yours' }));
    expect(leaveDemoHome).toHaveBeenCalledTimes(1);
  });

  it('draws nothing outside the demo, or in the home page\'s frame of it', () => {
    demo = false;
    expect(slots()).toEqual([]);
    cleanup();
    demo = true; framed = true;
    expect(slots()).toEqual([]);
  });
});
