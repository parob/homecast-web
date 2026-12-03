// @vitest-environment jsdom
//
// A hidden tile on show in Edit carries a dashed edge, as the edit mockups draw
// it. Only while editing — outside Edit a hidden tile is not on screen, and a
// visible tile never has one. The edge is an inset outline because the wrapper
// has paint containment, which would clip anything drawn outside its box.

import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { WidgetWrapper } from '../WidgetWrapper';
import { LayoutEditProvider } from '@/contexts/LayoutEditContext';

afterEach(cleanup);

function wrapper(hiddenItem: boolean, editMode: boolean) {
  const { container } = render(
    <LayoutEditProvider value={{ touchMode: false, editMode }}>
      <WidgetWrapper iconStyle="colourful" hiddenItem={hiddenItem}>
        <h3>Ceiling Fan</h3>
      </WidgetWrapper>
    </LayoutEditProvider>,
  );
  return container.firstElementChild as HTMLElement;
}

describe('WidgetWrapper hidden edge', () => {
  it('draws a dashed, inset edge on a hidden tile while editing', () => {
    const root = wrapper(true, true);
    expect(root.className).toContain('outline-dashed');
    expect(root.className).toContain('-outline-offset-[1.5px]');
  });

  it('draws nothing on a visible tile while editing', () => {
    expect(wrapper(false, true).className).not.toContain('outline-dashed');
  });

  it('draws nothing outside Edit', () => {
    expect(wrapper(true, false).className).not.toContain('outline-dashed');
  });

  it('keeps paint containment', () => {
    expect(wrapper(true, true).style.contain).toBe('layout style paint');
  });
});
