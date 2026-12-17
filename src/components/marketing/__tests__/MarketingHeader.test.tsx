// @vitest-environment jsdom
//
// The website's header keeps clear of the status bar, and takes the page
// with it.
//
// The bar is `fixed` at the top of a page laid out edge to edge, and Support
// and Delete Account are reachable inside the apps — where that put the logo
// underneath the clock. Every page below it offsets itself by the bar's 64px
// and nothing more, so the bar growing alone would have slid it over their
// headings instead: the spacer is the other half of the same fix.
//
// jsdom does no layout and resolves no `env()`, so the assertions are on what
// the header asks for; the pixels were checked in a browser.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('@/components/layout/StagingBanner', () => ({ StagingSyncLabel: () => null }));

import MarketingHeader from '../MarketingHeader';

describe('MarketingHeader top inset', () => {
  afterEach(cleanup);

  it('pads the bar by the safe area', () => {
    render(<MemoryRouter><MarketingHeader /></MemoryRouter>);
    const bar = screen.getByTestId('marketing-header');
    expect(bar.className).toContain('safe-area-top');
    expect(bar.className).toContain('safe-area-x');
  });

  it('moves the page down by the same amount', () => {
    render(<MemoryRouter><MarketingHeader /></MemoryRouter>);
    const spacer = screen.getByTestId('marketing-header-spacer');
    expect(spacer.style.height).toBe('var(--safe-area-top, 0px)');
    // In the flow, after the bar — a spacer inside the fixed bar moves nothing.
    expect(spacer.parentElement).toBe(screen.getByTestId('marketing-header').parentElement);
  });
});
