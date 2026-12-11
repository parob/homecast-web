// @vitest-environment jsdom
//
// "Ask Agent" in an accessory's expanded panel, behind its ⋯ like the panel's
// other actions. It names the accessory so the person can finish the sentence,
// and it takes the panel down first because Agent's pane sits underneath it.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import type { HomeKitAccessory } from '@/lib/graphql/types';

window.matchMedia = window.matchMedia || (((query: string) => ({
  matches: false, media: query, onchange: null,
  addListener: () => {}, removeListener: () => {},
  addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia);

const agent = vi.hoisted(() => ({ available: false, launch: vi.fn((_launch: unknown) => true), order: [] as string[] }));
vi.mock('@/lib/agent-launch', () => ({
  useAgentAvailable: () => agent.available,
  launchAgent: (launch: unknown) => { agent.order.push('launch'); return agent.launch(launch); },
}));
vi.mock('@/components/shared/ExpandedOverlay', () => ({
  dismissExpandedOverlays: () => { agent.order.push('dismiss'); },
  useExpandedOverlayWidth: () => {},
}));
vi.mock('@/lib/config', () => ({ isCommunity: false, config: { version: 'test', isStaging: false } }));
vi.mock('@/lib/accessoryRefresh', () => ({ requestAccessoryRefresh: vi.fn() }));
vi.mock('@/contexts/DealsContext', () => ({
  useDeals: () => ({ isTracked: () => false, openPriceHistory: vi.fn() }),
}));
vi.mock('@/contexts/HistoryContext', () => ({
  useHistory: () => ({
    historyAvailable: () => false, analyticsAvailable: false, analyticsAvailableFor: () => false,
    openHistory: vi.fn(), openGroupHistory: vi.fn(), openAnalytics: vi.fn(),
  }),
}));

import { WidgetCard } from '../WidgetCard';

const accessory = {
  id: 'ACC-1', name: 'Heating', roomName: 'Hallway', isReachable: true,
  services: [{
    id: 's', name: 'Heating', serviceType: 'switch',
    characteristics: [{ id: 'c', characteristicType: 'power_state', value: true, isReadable: true, isWritable: true }],
  }],
} as HomeKitAccessory;

beforeEach(() => { agent.available = false; agent.launch.mockClear(); agent.order.length = 0; });
afterEach(cleanup);

function renderPanel(target: HomeKitAccessory = accessory) {
  return render(
    <WidgetCard title={target.name} icon={<span />} accessory={target} expanded hero={<div>rocker</div>} />,
  );
}

/** Choose Ask Agent from the panel's ⋯. */
async function askAgent() {
  fireEvent.pointerDown(screen.getByRole('button', { name: 'More for Heating' }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Ask Agent' }));
}

describe('Ask Agent on an accessory', () => {
  it('is absent where there is no Agent', () => {
    renderPanel();
    // This accessory offers nothing else, so there is no ⋯ to hold it either.
    expect(screen.queryByRole('button', { name: 'More for Heating' })).toBeNull();
    expect(screen.queryByText('Ask Agent')).toBeNull();
  });

  it('opens Agent with the accessory named and the sentence left open', async () => {
    agent.available = true;
    renderPanel();
    await askAgent();
    expect(agent.launch).toHaveBeenCalledWith({ text: 'About Heating in Hallway: ', send: false });
  });

  it('takes the panel down before Agent opens, so Agent is not hidden under it', async () => {
    agent.available = true;
    renderPanel();
    await askAgent();
    expect(agent.order).toEqual(['dismiss', 'launch']);
  });

  it('leaves the room out when the accessory has none', async () => {
    agent.available = true;
    renderPanel({ ...accessory, roomName: undefined } as unknown as HomeKitAccessory);
    await askAgent();
    expect(agent.launch).toHaveBeenCalledWith({ text: 'About Heating: ', send: false });
  });
});

describe('a card that hands Agent the thing itself', () => {
  const launch = { text: 'About the tile "Doors and locks": ', about: { kind: 'tile' as const, id: 't1', name: 'Doors and locks' } };
  const panel = () => render(
    <WidgetCard title="Heating" icon={<span />} accessory={accessory} expanded hero={<div>picture</div>} agentAction={{ label: 'Change with Agent', launch }} />,
  );

  it('offers its own action in place of the words that name an accessory, and opens Agent with it', async () => {
    agent.available = true;
    panel();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More for Heating' }), { button: 0, ctrlKey: false });
    expect(screen.queryByRole('menuitem', { name: 'Ask Agent' })).toBeNull();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Change with Agent' }));
    expect(agent.launch).toHaveBeenCalledWith(launch);
    expect(agent.order).toEqual(['dismiss', 'launch']);
  });

  it('offers nothing where there is no Agent', () => {
    panel();
    expect(screen.queryByText('Change with Agent')).toBeNull();
  });
});
