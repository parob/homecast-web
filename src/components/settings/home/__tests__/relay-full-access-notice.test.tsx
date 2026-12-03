// @vitest-environment jsdom
//
// Letting Homecast edit a home's scenes and automations is optional — the home
// works without it — so it is offered where the fact is, not in a banner above
// the whole page: "Can add and edit accessories" answers Yes or No, and beside
// a No is the way to allow editing.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';

// config.ts reads localStorage at module scope, which jsdom doesn't provide here.
vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ quality: 'good' }) }));

import { HomeOverviewSection } from '../HomeOverviewSection';
import type { HomeKitHome } from '@/lib/graphql/types';

// This environment's localStorage is a stub with no methods.
const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() { return store.size; },
  },
});

const VIEW_ONLY_HOME: HomeKitHome = {
  id: 'HOME-ABCD',
  name: 'Beach House',
  isPrimary: true,
  roomCount: 3,
  accessoryCount: 12,
  isAdmin: false,
  relayConnected: true,
};

function renderHome(home: HomeKitHome = VIEW_ONLY_HOME) {
  return render(
    <MockedProvider mocks={[]}>
      <HomeOverviewSection home={home} />
    </MockedProvider>,
  );
}

describe('allowing Homecast to edit a home', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('says whether Homecast can add and edit accessories, with the way to change it beside a No', () => {
    renderHome();
    expect(screen.getByText('Can add and edit accessories')).toBeTruthy();
    expect(screen.getByTestId('home-can-edit').textContent).toBe('No');
    // Not Apple's permission name: "View-only" read as "can't control anything".
    expect(screen.queryByText('View-only')).toBeNull();
    // And not the mechanism's: the word "relay" is for Advanced.
    expect(screen.queryByText(/relay/i)).toBeNull();
    // The steps are not on the page until asked for.
    expect(screen.queryByText(/Add & Edit Accessories/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Allow editing' }));
    expect(screen.getByRole('dialog', { name: 'Allow editing' })).toBeTruthy();
    expect(screen.getByText(/Add & Edit Accessories/)).toBeTruthy();
    expect(screen.getByText(/Under People/)).toBeTruthy();
  });

  it('puts no banner above the page', () => {
    renderHome();
    expect(screen.queryByText(/Let Homecast edit scenes and automations/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
  });

  it('offers nothing to change when Homecast can already edit', () => {
    renderHome({ ...VIEW_ONLY_HOME, isAdmin: true });
    expect(screen.getByTestId('home-can-edit').textContent).toBe('Yes');
    expect(screen.queryByRole('button', { name: 'Allow editing' })).toBeNull();
  });

  it('says nothing about access a Mac has never reported', () => {
    renderHome({ ...VIEW_ONLY_HOME, isAdmin: undefined });
    expect(screen.queryByText('Can add and edit accessories')).toBeNull();
  });
});
