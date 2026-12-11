// @vitest-environment jsdom
//
// The plans as the site shows them: two cards, one line about a Mac of your
// own, and the rest behind "More details".
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const auth = vi.hoisted(() => ({ isAuthenticated: false }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

import { PlanSection } from '../PlanSection';
import { DETAILS, HOSTING, OWN_MAC, tierAction, tiers } from '../plans';

const PRICING = { standard: { amount: 7.99, symbol: '£', formatted: '£7.99' } };
const show = (props: { detailsOpen?: boolean } = {}) => render(<MemoryRouter><PlanSection pricing={PRICING} {...props} /></MemoryRouter>);

afterEach(() => { cleanup(); auth.isAuthenticated = false; });

describe('the plans', () => {
  it('are two cards: it works while the app is open, or all the time because we host it', () => {
    show();
    const basic = within(screen.getByTestId('plan-free'));
    // The free plan is shown as Standard and the paid one as Cloud: see lib/plan.ts.
    expect(basic.getByRole('heading').textContent).toBe('Standard');
    expect(basic.getByText('Free')).toBeTruthy();
    expect(basic.getByText('Works while the app is open.')).toBeTruthy();
    expect(basic.getByText('Up to 10 accessories. Shows ads.')).toBeTruthy();
    const standard = within(screen.getByTestId('plan-paid'));
    expect(standard.getByRole('heading').textContent).toBe('Cloud');
    expect(standard.getByText('£7.99')).toBeTruthy();
    expect(standard.getByText('Works all the time. We host it.')).toBeTruthy();
    expect(standard.getByText('Unlimited accessories. No ads.')).toBeTruthy();
    // Two and not three: Community is in the detail.
    expect(screen.queryByTestId('plan-community')).toBeNull();
    expect(tiers(PRICING).map((tier) => tier.id)).toEqual(['free', 'paid']);
  });

  it('say nothing a visitor has to be told twice, and nothing about hardware they need', () => {
    show({ detailsOpen: true });
    const said = document.body.textContent ?? '';
    for (const word of ['relay', 'Apple TV', 'HomePod', 'fair use', '24/7']) expect(said.toLowerCase()).not.toContain(word.toLowerCase());
    // No dashes in anything a visitor reads.
    expect(said).not.toMatch(/[—–]/);
  });

  it('send a visitor to sign up, with the plan chosen, and someone signed in straight to the app or to checkout', () => {
    show();
    expect(within(screen.getByTestId('plan-free')).getByRole('link', { name: 'Sign up free' }).getAttribute('href')).toBe('/signup');
    expect(within(screen.getByTestId('plan-paid')).getByRole('link', { name: 'Get Cloud' }).getAttribute('href')).toBe('/signup?plan=cloud');
    cleanup();
    auth.isAuthenticated = true;
    show();
    expect(within(screen.getByTestId('plan-free')).getByRole('link', { name: 'Open Homecast' }).getAttribute('href')).toBe('/portal');
    expect(within(screen.getByTestId('plan-paid')).getByRole('link', { name: 'Get Cloud' }).getAttribute('href')).toBe('/subscribe?plan=cloud');
  });
});

describe('more details', () => {
  it('are closed on the home page, behind one line about a Mac of your own and a button that says what it does', () => {
    show();
    expect(screen.getByText(OWN_MAC)).toBeTruthy();
    const toggle = screen.getByTestId('plan-details-toggle');
    expect(toggle.textContent).toBe('More details');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('plan-details')).toBeNull();
    // The button names the region it opens, and that region is there, hidden, for it to name.
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)!.hidden).toBe(true);
  });

  it('open to the three ways it can be hosted, side by side, and close again', () => {
    show();
    const toggle = screen.getByTestId('plan-details-toggle');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('Fewer details');
    const table = within(screen.getByTestId('plan-compare')).getByRole('table');
    // Each plan is named once, over the columns it covers: Standard over two, Cloud over one.
    expect([...table.querySelectorAll('thead th[data-plan]')].map((head) => [head.textContent, head.getAttribute('colspan')])).toEqual([['StandardFree', '2'], ['Cloud£7.99/month', '1']]);
    // Under them, only what differs: whether anything is left running, and whose it is.
    expect([...table.querySelectorAll('thead th[data-way]')].map((head) => head.textContent)).toEqual(['Just the appNothing left running', 'Plus your own MacLeft on at home', 'We host itNo Mac needed']);
    // Three groups, in the order a visitor needs them: what the app does alone, what needs hosting, the limits.
    expect([...table.querySelectorAll('tbody th[scope="colgroup"]')].map((head) => head.textContent)).toEqual(['With the app open', 'When the app is closed', 'Limits']);
    // With the app alone: everything above the line and nothing under it. With either Mac: all of it.
    const row = (label: string) => within(within(table).getByRole('rowheader', { name: label }).closest('tr')!).getAllByRole('cell').map((cell) => cell.querySelector('svg')?.getAttribute('aria-label') ?? cell.textContent);
    expect(row('Control accessories and scenes')).toEqual(['Yes', 'Yes', 'Yes']);
    for (const needs of ['Automations', 'Agent', 'Sharing with other people', 'Android, Windows and web', 'Home Assistant and APIs', 'History']) {
      expect(row(needs)).toEqual(['No', 'Yes', 'Yes']);
    }
    expect(row('Accessories')).toEqual(['10', '10', 'Unlimited']);
    expect(row('Ads')).toEqual(['Yes', 'Yes', 'None']);
    fireEvent.click(toggle);
    expect(screen.queryByTestId('plan-details')).toBeNull();
  });

  it('are the comparison and Community, with no second table to read first', () => {
    show({ detailsOpen: true });
    const details = within(screen.getByTestId('plan-details'));
    expect(details.getAllByRole('table')).toHaveLength(1);
    expect(screen.queryByText('Which plan is for you')).toBeNull();
    expect(screen.getByTestId('plan-community')).toBeTruthy();
  });

  it('include Community, which is not an account, with its own way in', () => {
    show({ detailsOpen: true });
    const community = within(screen.getByTestId('plan-community'));
    expect(community.getByText('Community.')).toBeTruthy();
    expect(community.getByText(/runs entirely on a Mac of your own, on your home network/)).toBeTruthy();
    const link = community.getByRole('link', { name: 'Download for Mac' });
    expect(link.getAttribute('href')).toBe(tierAction('community', false).href);
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('start open on the Plans page', () => {
    show({ detailsOpen: true });
    expect(screen.getByTestId('plan-details')).toBeTruthy();
    expect(screen.getByTestId('plan-details-toggle').getAttribute('aria-expanded')).toBe('true');
  });

  it('answer every row for every way of hosting', () => {
    for (const group of DETAILS) for (const row of group.rows) expect(Object.keys(row.is).sort()).toEqual(HOSTING.map((way) => way.id).sort());
  });
});
