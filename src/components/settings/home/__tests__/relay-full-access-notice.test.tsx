// @vitest-environment jsdom
//
// Letting Homecast edit a home's scenes and automations is optional — the home
// works without it — so it is offered where the fact is, not in a banner above
// the whole page: the "Apple Home access" fact says what the relay may do, and
// when it may only control, the way to allow editing sits beside it.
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

  it('says what the relay may do, in words, with the way to change it beside it', () => {
    renderHome();
    expect(screen.getByText('Apple Home access')).toBeTruthy();
    expect(screen.getByText('Control only')).toBeTruthy();
    // Not Apple's permission name: "View-only" read as "can't control anything".
    expect(screen.queryByText('View-only')).toBeNull();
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

  it('offers nothing to change when the relay can already edit', () => {
    renderHome({ ...VIEW_ONLY_HOME, isAdmin: true });
    expect(screen.getByText('Control and edit')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Allow editing' })).toBeNull();
  });

  it('says nothing about access a relay has never reported', () => {
    renderHome({ ...VIEW_ONLY_HOME, isAdmin: undefined });
    expect(screen.queryByText('Apple Home access')).toBeNull();
  });
});
