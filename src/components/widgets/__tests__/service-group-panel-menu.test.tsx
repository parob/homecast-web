// @vitest-environment jsdom
//
// A group's open panel keeps its actions behind the header's ⋯, like every
// other panel (Rob, 2026-12-05, option A of
// https://claude.ai/artifact/C8bzU7d8wTMWM3UQ66nMfe).
//
// They were a row of words at the end of the member tiles, inside the members'
// collapse — and a panel that is already the expansion (a pinned group, a
// Homecast scene's panel) opens with its members folded, so there the row was
// never seen at all: no Analytics, no Share, no About.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import { ServiceGroupWidget } from '../ServiceGroupWidget';

vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));

vi.mock('@/contexts/DealsContext', () => ({
  useDeals: () => ({ deals: [], isTracked: () => false, openPriceHistory: vi.fn() }),
}));

if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function bulb(id: string, on: boolean) {
  return {
    id,
    name: id,
    category: 'Lightbulb',
    isReachable: true,
    roomName: 'Kitchen',
    services: [{
      id: `${id}:svc`,
      name: id,
      serviceType: 'lightbulb',
      characteristics: [
        { id: `${id}:power`, characteristicType: 'power_state', value: on, isReadable: true, isWritable: true, __typename: 'HomeKitCharacteristic' },
      ],
      __typename: 'HomeKitService',
    }],
    __typename: 'HomeKitAccessory',
  };
}

function renderPanel(overrides: Record<string, unknown> = {}) {
  const accessories = [bulb('Pendant', true), bulb('Spots', false)];
  const props = {
    group: { id: 'grp-1', name: 'Kitchen Lights', serviceIds: [], accessoryIds: accessories.map(a => a.id) },
    accessories,
    onToggle: vi.fn(),
    onSlider: vi.fn(),
    getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
    compact: false,
    // Already the expansion, as a pinned group or a scene's panel is: members folded.
    expanded: true,
    ...overrides,
  };
  return render(
    <MockedProvider mocks={[]}>
      <ServiceGroupWidget {...(props as unknown as Parameters<typeof ServiceGroupWidget>[0])} />
    </MockedProvider>,
  );
}

async function openMenu() {
  fireEvent.pointerDown(screen.getByRole('button', { name: 'More for Kitchen Lights' }), { button: 0, ctrlKey: false });
  return screen.findByRole('menu');
}

describe('a group panel’s actions', () => {
  afterEach(cleanup);

  it('are behind ⋯ even with the members folded away', async () => {
    const share = vi.fn();
    renderPanel({ onShare: share });
    // Nothing at the foot: the words are gone.
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Share' }));
    expect(share).toHaveBeenCalledTimes(1);
  });

  it('carry the caller’s own actions in the same menu, after the group’s', async () => {
    const about = vi.fn();
    renderPanel({
      onShare: vi.fn(),
      extraActions: [{ key: 'about', icon: 'info', label: 'About', ariaLabel: 'About this scene', onClick: about }],
    });
    const items = within(await openMenu()).getAllByRole('menuitem').map(i => i.textContent?.trim());
    expect(items).toEqual(['Share', 'About this scene']);
  });

  it('leave the header to the name: Off | On is under it, not beside it', () => {
    renderPanel({ onShare: vi.fn() });
    const more = screen.getByRole('button', { name: 'More for Kitchen Lights' });
    const power = screen.getByRole('group', { name: 'Kitchen Lights' });
    // The power control comes after the header that holds the name and ⋯.
    const title = screen.getByText('Kitchen Lights');
    expect(title.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(more.compareDocumentPosition(power) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('show no ⋯ when there is nothing to offer', () => {
    renderPanel();
    expect(screen.queryByRole('button', { name: /^More for / })).toBeNull();
  });
});
