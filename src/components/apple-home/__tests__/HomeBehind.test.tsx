// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomeBehind, homeShapes } from '../HomeBehind';

const box = (x: number, y: number, width: number, height: number) => ({ left: x, top: y, right: x + width, bottom: y + height, width, height }) as DOMRect;

describe('HomeBehind', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

  it('takes the painted tiles in the window, and nothing small, clear or off it', () => {
    document.body.innerHTML = `<div class="room-list">
      <div data-box="236,100,151,54" style="background-color: rgb(255, 255, 255); border-radius: 18px"></div>
      <div data-box="236,200,151,54"></div>
      <div data-box="236,300,20,20" style="background-color: rgb(255, 0, 0)"></div>
      <div data-box="236,9000,151,54" style="background-color: rgb(0, 0, 0)"></div>
    </div>`;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const at = this.getAttribute('data-box');
      return at ? box(...at.split(',').map(Number) as [number, number, number, number]) : box(0, 0, 0, 0);
    });
    expect(homeShapes()).toEqual([expect.objectContaining({ x: 236, y: 100, width: 151, height: 54, color: 'rgb(255, 255, 255)' })]);
  });

  it('is only ever scenery', () => {
    const picture = document.createElement('canvas');
    render(<HomeBehind shapes={[{ x: 1, y: 2, width: 90, height: 50, picture }]} />);
    const behind = screen.getByTestId('home-behind');
    expect(behind.getAttribute('aria-hidden')).toBe('true');
    expect(behind.className).toContain('pointer-events-none');
    expect(behind.contains(picture)).toBe(true);
  });
});
