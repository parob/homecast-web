// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createRef } from 'react';

import { AgentIcon } from '@/components/icons/AgentIcon';

afterEach(cleanup);

describe("Agent's mark", () => {
  it('is two stars: a large one with a small one at its shoulder', () => {
    const { container } = render(<AgentIcon />);
    const stars = container.querySelectorAll('svg > path');
    expect(stars).toHaveLength(2);
    expect(stars[0].getAttribute('d')).toBe(stars[1].getAttribute('d'));
    expect([...stars].map((star) => star.getAttribute('transform'))).toEqual(['translate(1 4) scale(.72)', 'translate(13.5 .5) scale(.36)']);
  });

  it('stands wherever an icon from the set does: sized by class or size, coloured by the text, and takes a ref', () => {
    const ref = createRef<SVGSVGElement>();
    const { container } = render(<AgentIcon ref={ref} className="h-5 w-5" aria-hidden />);
    const svg = container.querySelector('svg')!;
    expect(ref.current).toBe(svg);
    expect(svg.getAttribute('class')).toBe('h-5 w-5');
    expect(svg.getAttribute('fill')).toBe('currentColor');
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    // Props that only mean something to a stroked icon are not passed on as attributes.
    const sized = render(<AgentIcon size={16} strokeWidth={3} absoluteStrokeWidth />).container.querySelector('svg')!;
    expect(sized.getAttribute('width')).toBe('16');
    expect(sized.hasAttribute('stroke-width')).toBe(false);
    expect(sized.hasAttribute('absolutestrokewidth')).toBe(false);
  });
});
