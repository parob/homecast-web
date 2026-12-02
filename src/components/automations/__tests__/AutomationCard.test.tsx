// @vitest-environment jsdom
//
// Automation names are descriptive sentences ("Turn the heating off when a
// window opens"), but the card rendered them with Tailwind's `truncate`, which
// forces one line and ellipses the rest — so most names were unreadable in the
// list. They now wrap instead.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import { AutomationCard } from '../AutomationCard';
import type { Automation } from '@/automation/types/automation';
import type { HomeKitAutomation } from '@/lib/graphql/types';
import { GET_EXECUTION_HISTORY } from '@/lib/graphql/queries';

vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  getRelayAddress: () => null,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));

const LONG_NAME = 'Turn off the upstairs heating when any bedroom window has been open for five minutes';

function hcAutomation(name: string): Automation {
  return {
    id: 'auto-1', name, homeId: 'home-1', enabled: true, mode: 'single',
    triggers: [], conditions: { operator: 'and', conditions: [] }, actions: [],
    metadata: { createdAt: '', updatedAt: '', triggerCount: 0 },
  };
}

function renderCard(name: string) {
  return render(
    <MockedProvider mocks={[]} addTypename={false}>
      <AutomationCard hcAutomation={hcAutomation(name)} onClick={() => {}} />
    </MockedProvider>,
  );
}

afterEach(() => cleanup());

describe('AutomationCard name rendering', () => {
  it('renders a long automation name in full', () => {
    renderCard(LONG_NAME);

    expect(screen.getByText(LONG_NAME)).toBeTruthy();
  });

  it('does not clip the name to a single ellipsed line', () => {
    renderCard(LONG_NAME);
    const nameEl = screen.getByText(LONG_NAME);

    // `truncate` is white-space:nowrap + overflow:hidden + text-overflow:ellipsis
    expect(nameEl.className).not.toMatch(/\btruncate\b/);
    expect(nameEl.className).not.toMatch(/\bwhitespace-nowrap\b/);
  });

  it('allows the name to wrap onto multiple lines', () => {
    renderCard(LONG_NAME);

    expect(screen.getByText(LONG_NAME).className).toMatch(/\bbreak-words\b/);
  });

  it('exposes the full name as a tooltip', () => {
    renderCard(LONG_NAME);

    expect(screen.getByText(LONG_NAME).getAttribute('title')).toBe(LONG_NAME);
  });

  it('still renders a short name normally', () => {
    renderCard('Goodnight');

    expect(screen.getByText('Goodnight')).toBeTruthy();
  });
});

// The row leads with when the automation runs and ends with when it last did.
// Which engine owns it is a word, not the picture.
describe('what an automation row says', () => {
  const homeKit = (over: Partial<HomeKitAutomation> = {}): HomeKitAutomation => ({
    id: 'hk-1', name: 'Lights on at sunset', isEnabled: true, homeId: 'home-1',
    trigger: { type: 'event', events: [{ type: 'significantTime', significantEvent: 'sunset', offsetMinutes: -15 }] },
    actions: [],
    ...over,
  });

  const row = (automation: HomeKitAutomation) => render(
    <MockedProvider mocks={[]}>
      <AutomationCard automation={automation} onClick={() => {}} />
    </MockedProvider>,
  );

  it('reads its trigger as a sentence, with a picture of the same thing', () => {
    row(homeKit());
    expect(screen.getByText('15 minutes before sunset')).toBeTruthy();
    expect(document.querySelector('[data-glyph]')!.getAttribute('data-glyph')).toBe('sunset');
  });

  it('names the engine in words', () => {
    row(homeKit());
    expect(screen.getAllByText(/Apple Home/).length).toBeGreaterThan(0);
    cleanup();
    renderCard('Goodnight');
    expect(screen.getAllByText(/Homecast/).length).toBeGreaterThan(0);
  });

  it('says paused rather than when it last ran, once switched off', () => {
    row(homeKit({ isEnabled: false, lastFireDate: '2026-12-01T15:38:00Z' }));
    expect(screen.getByTestId('automation-run-status').textContent).toBe('Paused');
  });

  it('says when an Apple Home automation last fired', () => {
    row(homeKit({ lastFireDate: '2020-03-03T09:00:00Z' }));
    expect(screen.getByTestId('automation-run-status').textContent).toMatch(/^Ran on (3 March 2020|March 3, 2020)$/);
  });

  it('says a Homecast automation failed, from its newest run', async () => {
    const trace = { id: 'tr-1', automationId: 'auto-1', startedAt: '2020-03-03T09:00:00Z', status: 'error' };
    render(
      <MockedProvider
        mocks={[{
          request: { query: GET_EXECUTION_HISTORY, variables: { automationId: 'auto-1', limit: 1 } },
          result: { data: { hcExecutionTraces: [{ id: 'e1', entityId: 'tr-1', dataJson: JSON.stringify(trace), updatedAt: trace.startedAt }] } },
        }]}
      >
        <AutomationCard hcAutomation={hcAutomation('Heating off if a window opens')} onClick={() => {}} />
      </MockedProvider>,
    );
    expect(screen.getByTestId('automation-run-status').textContent).toBe('Not run yet');
    await waitFor(() => expect(screen.getByTestId('automation-run-status').textContent).toMatch(/^Failed on (3 March 2020|March 3, 2020)$/));
  });

  it('never shows an id where an accessory it cannot name belongs', () => {
    const automation = {
      ...hcAutomation('Notify when front door opens'),
      triggers: [{ id: 't1', type: 'state', accessoryId: '84541D39-03A7-5F29-B324-308D33B3BCC5', characteristicType: 'contact_state', to: 1 }],
    } as Automation;
    render(
      <MockedProvider mocks={[]}>
        <AutomationCard hcAutomation={automation} onClick={() => {}} entityNames={{ accessories: [], serviceGroups: [] }} />
      </MockedProvider>,
    );
    expect(screen.getByText('When an accessory opens')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/84541D39/);
  });
});
