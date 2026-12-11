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
import { AT_HOME, DETAILS, HOSTING, OWN_MAC, WHICH, tierAction, tiers } from '../plans';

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
    expect([...table.querySelectorAll('thead th[scope="col"]')].map((head) => head.textContent)).toEqual(['Just the appStandard, free', 'Your own MacStandard, free', 'We host itCloud, £7.99/month']);
    // Three groups, in the order a visitor needs them: what the app does alone, what needs hosting, the limits.
    expect([...table.querySelectorAll('th[scope="colgroup"]')].map((head) => head.textContent)).toEqual(['With the app open', 'When the app is closed', 'Limits']);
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

  it('say first which plan fits, from what someone has at home and what they want', () => {
    show({ detailsOpen: true });
    const which = within(screen.getByTestId('plan-which'));
    // What they have at home is across the top: the one thing there that changes the answer.
    expect(which.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['You want', 'No Mac at home', 'A Mac you can leave on']);
    const row = (want: string) => within(which.getByRole('rowheader', { name: want }).closest('tr')!).getAllByRole('cell').map((cell) => cell.textContent);
    expect(row('Control your home from your iPhone or iPad')).toEqual(['StandardWhile the app is open', 'StandardWhile the app is open']);
    // With no Mac, anything that has to keep running is ours to host. With one, the Mac does it, free.
    expect(row('Automations, Agent or sharing')).toEqual(['CloudWe host it', 'StandardYour Mac hosts it']);
    expect(row('Android, Windows or the web')).toEqual(['CloudWe host it', 'StandardYour Mac hosts it']);
    expect(row('More than 10 accessories, or no ads')).toEqual(['CloudWe host it', 'CloudOn your Mac, or we host it']);
    // Community cannot be had without a Mac, and the table says so and names no plan there.
    expect(row('No account, and nothing in the cloud')).toEqual(['Needs a Mac', 'CommunityOn your Mac, at home']);
    expect(screen.getByText('More than one row fits? Cloud covers them all.')).toBeTruthy();
    // It comes before the comparison: the answer, then the reasons.
    const tables = within(screen.getByTestId('plan-details')).getAllByRole('table');
    expect(tables[0].closest('[data-testid]')!.getAttribute('data-testid')).toBe('plan-which');
    expect(tables[1].closest('[data-testid]')!.getAttribute('data-testid')).toBe('plan-compare');
  });

  it('answers every want for everything someone might have at home', () => {
    for (const row of WHICH) expect(Object.keys(row.fits).sort()).toEqual(AT_HOME.map((have) => have.id).sort());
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
