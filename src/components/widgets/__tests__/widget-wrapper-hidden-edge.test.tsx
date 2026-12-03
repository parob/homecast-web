// @vitest-environment jsdom
//
// A hidden tile on show in Edit carries a dashed edge, as the edit mockups draw
// it. Only while editing — outside Edit a hidden tile is not on screen, and a
// visible tile never has one. The edge is an inset outline because the wrapper
// has paint containment, which would clip anything drawn outside its box. It is
// in the tile's ink (a colour-mix of it), which jsdom does not parse, so the
// colour is checked in the browser, not here.

import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { WidgetWrapper } from '../WidgetWrapper';
import { LayoutEditProvider } from '@/contexts/LayoutEditContext';

afterEach(cleanup);

function wrapper(hiddenItem: boolean, editMode: boolean, isOn = false) {
  const { container } = render(
    <LayoutEditProvider value={{ touchMode: false, editMode }}>
      <WidgetWrapper iconStyle="colourful" tint="#fef08a" isOn={isOn} hiddenItem={hiddenItem}>
        <h3>Ceiling Fan</h3>
      </WidgetWrapper>
    </LayoutEditProvider>,
  );
  return container.firstElementChild as HTMLElement;
}

describe('WidgetWrapper hidden edge', () => {
  it('draws a dashed, inset edge on a hidden tile while editing', () => {
    const root = wrapper(true, true);
    expect(root.style.outlineStyle).toBe('dashed');
    expect(root.style.outlineWidth).toBe('2px');
    expect(root.style.outlineOffset).toBe('-2px');
  });

  it('draws nothing on a visible tile while editing', () => {
    expect(wrapper(false, true).style.outlineStyle).toBe('');
  });

  it('draws nothing outside Edit', () => {
    expect(wrapper(true, false).style.outlineStyle).toBe('');
  });

  it('paints a hidden tile as an empty slot: glass faded, fill as if off', () => {
    const hidden = wrapper(true, true, true);
    const shown = wrapper(false, true, true);
    const glass = (root: HTMLElement) => root.querySelector<HTMLElement>('.backdrop-blur-xl')!;
    expect(glass(hidden).className).toContain('opacity-50');
    expect(glass(shown).className).not.toContain('opacity-50');
    // A lit tile keeps its tint; the same tile hidden does not.
    expect(glass(hidden).style.backgroundColor).not.toBe(glass(shown).style.backgroundColor);
  });

  it('keeps paint containment', () => {
    expect(wrapper(true, true).style.contain).toBe('layout style paint');
  });
});
