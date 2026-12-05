// @vitest-environment jsdom
//
// Saving an edit sends only what the user changed. The dialog used to send
// name, trigger and actions on every save, and relays before the in-place
// update rebuilt the whole automation whenever a trigger arrived — a rename
// that failed half-way deleted the automation.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';

// config.ts reads localStorage at module scope, which jsdom doesn't provide here.
vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  getRelayAddress: () => null,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));

import { AutomationFormDialog } from '../AutomationFormDialog';
import { GET_ACCESSORIES, GET_HOMES } from '@/lib/graphql/queries';
import { UPDATE_AUTOMATION } from '@/lib/graphql/mutations';
import type { HomeKitAutomation } from '@/lib/graphql/types';

const HOME_ID = 'HOME-1111';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const automation = {
  id: 'AUTO-1',
  name: 'Evening lights',
  isEnabled: true,
  trigger: { type: 'event', events: [{ type: 'significantTime', significantEvent: 'sunset' }] },
  actions: [{ accessoryId: 'ACC-1', accessoryName: 'Lamp', characteristicType: 'brightness', targetValue: '50' }],
} as unknown as HomeKitAutomation;

describe('AutomationFormDialog save', () => {
  beforeEach(() => {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  });

  afterEach(() => cleanup());

  it('sends only the name for a rename — no trigger, no actions', async () => {
    const updated = vi.fn(() => ({
      data: {
        updateAutomation: {
          id: 'AUTO-1', name: 'Dusk lights', isEnabled: true, lastFireDate: null, homeId: HOME_ID,
          trigger: {
            type: 'event', fireDate: null, recurrence: null, timeZone: null, executeOnce: false,
            events: [{
              type: 'significantTime', significantEvent: 'sunset', offsetMinutes: null,
              accessoryId: null, accessoryName: null, characteristicType: null, triggerValue: null,
            }],
          },
          actions: automation.actions,
        },
      },
    }));
    const mocks = [
      {
        request: { query: GET_ACCESSORIES, variables: { homeId: HOME_ID } },
        result: { data: { accessories: [] } },
      },
      {
        request: { query: GET_HOMES },
        result: { data: { homes: [{ id: HOME_ID, name: 'Test Home', isPrimary: true, isAdmin: true }] } },
      },
      {
        // Exact variables: a save that also carried trigger or actions would not match
        request: { query: UPDATE_AUTOMATION, variables: { automationId: 'AUTO-1', homeId: HOME_ID, name: 'Dusk lights' } },
        result: updated,
      },
    ];
    const onOpenChange = vi.fn();

    render(
      <MockedProvider mocks={mocks}>
        <AutomationFormDialog open onOpenChange={onOpenChange} homeId={HOME_ID} automation={automation} />
      </MockedProvider>,
    );

    const nameInput = await screen.findByDisplayValue('Evening lights');
    // Let the dialog take its opening snapshot before editing
    await new Promise((resolve) => setTimeout(resolve, 10));
    fireEvent.change(nameInput, { target: { value: 'Dusk lights' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updated).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});

// Conditions the rows can't show used to be dropped on save, and "any of" was
// saved as "all of". Now they are kept exactly, and a trigger whose conditions
// can't be sent back unchanged is not sent at all.
describe('AutomationFormDialog conditions', () => {
  beforeEach(() => {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  });

  afterEach(() => cleanup());

  const HOME_STATE = {
    type: 'characteristic', accessoryId: 'ALARM', accessoryName: 'Alarm',
    characteristicType: 'security_system_current_state', operator: 'equalTo', value: 0,
  };
  const OFF_STATE = { ...HOME_STATE, value: 3 };
  const encoded = (c: typeof HOME_STATE) => ({ ...c, value: JSON.stringify(c.value) });

  const updateResult = () => ({
    data: {
      updateAutomation: {
        id: 'AUTO-1', name: 'Evening lights', isEnabled: true, lastFireDate: null, homeId: HOME_ID,
        trigger: {
          type: 'event', fireDate: null, recurrence: null, timeZone: null, executeOnce: false,
          events: [{
            type: 'significantTime', significantEvent: 'sunrise', offsetMinutes: null,
            accessoryId: null, accessoryName: null, characteristicType: null, triggerValue: null,
          }],
        },
        actions: automation.actions,
      },
    },
  });

  function renderWith(trigger: Record<string, unknown>, update: { variables: (v: Record<string, unknown>) => boolean; result: () => unknown }) {
    const mocks = [
      { request: { query: GET_ACCESSORIES, variables: { homeId: HOME_ID } }, result: { data: { accessories: [] } } },
      {
        request: { query: GET_HOMES },
        result: { data: { homes: [{ id: HOME_ID, name: 'Test Home', isPrimary: true, isAdmin: true }] } },
      },
      { request: { query: UPDATE_AUTOMATION, variables: update.variables }, result: update.result },
    ];
    const onOpenChange = vi.fn();
    render(
      <MockedProvider mocks={mocks}>
        <AutomationFormDialog
          open onOpenChange={onOpenChange} homeId={HOME_ID}
          automation={{ ...automation, trigger } as unknown as HomeKitAutomation}
        />
      </MockedProvider>,
    );
    return onOpenChange;
  }

  it('keeps an "any of" group exactly when the trigger changes', async () => {
    const group = { type: 'group', operator: 'or', conditions: JSON.stringify([HOME_STATE, OFF_STATE]) };
    let sent: Record<string, unknown> | null = null;
    const result = vi.fn(updateResult);
    const onOpenChange = renderWith(
      { type: 'event', events: [{ type: 'significantTime', significantEvent: 'sunset' }], conditions: [group], conditionGroups: true },
      { variables: (v) => { sent = v; return true; }, result },
    );

    expect(await screen.findByText('Any of')).toBeTruthy();
    expect(screen.queryByTestId('home-add-condition')).toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 10));
    fireEvent.click(screen.getByTestId('home-when-row'));
    fireEvent.click(await screen.findByText('Sunrise'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));

    await waitFor(() => expect(result).toHaveBeenCalledTimes(1));
    const trigger = JSON.parse(String(sent!.trigger));
    expect(trigger.events).toEqual([{ type: 'significantTime', significantEvent: 'sunrise' }]);
    expect(trigger.conditions).toEqual([{ type: 'group', operator: 'or', conditions: [HOME_STATE, OFF_STATE] }]);
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("does not touch the trigger of an older relay's list it can't tell all-of from any-of", async () => {
    let sent: Record<string, unknown> | null = null;
    const result = vi.fn(updateResult);
    renderWith(
      // No conditionGroups: the relay flattened whatever this was into a list.
      { type: 'event', events: [{ type: 'significantTime', significantEvent: 'sunset' }], conditions: [encoded(HOME_STATE), encoded(OFF_STATE)] },
      { variables: (v) => { sent = v; return true; }, result },
    );

    expect(await screen.findByText("Can't be changed here")).toBeTruthy();
    expect(screen.getByTestId('home-conditions-kept').getAttribute('data-mode')).toBe('locked');
    await new Promise((resolve) => setTimeout(resolve, 10));
    fireEvent.click(screen.getByTestId('home-when-row'));
    expect(screen.queryByText('Sunrise')).toBeNull();

    fireEvent.change(screen.getByDisplayValue('Evening lights'), { target: { value: 'Dusk lights' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await waitFor(() => expect(result).toHaveBeenCalledTimes(1));
    expect(sent).toEqual({ automationId: 'AUTO-1', homeId: HOME_ID, name: 'Dusk lights' });
  });

  it('saves an above/below row with the comparison the relay builds', async () => {
    let sent: Record<string, unknown> | null = null;
    const result = vi.fn(updateResult);
    const above = { ...HOME_STATE, characteristicType: 'current_temperature', operator: 'greaterThan', value: 20 };
    renderWith(
      { type: 'event', events: [{ type: 'significantTime', significantEvent: 'sunset' }], conditions: [encoded(above)], conditionGroups: true },
      { variables: (v) => { sent = v; return true; }, result },
    );

    expect(await screen.findByTestId('home-condition-row')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 10));
    fireEvent.click(screen.getByTestId('home-when-row'));
    fireEvent.click(await screen.findByText('Sunrise'));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));

    await waitFor(() => expect(result).toHaveBeenCalledTimes(1));
    const trigger = JSON.parse(String(sent!.trigger));
    expect(trigger.conditions).toEqual([{
      type: 'characteristic', accessoryId: 'ALARM', characteristicType: 'current_temperature', operator: 'greaterThan', value: 20,
    }]);
  });
});
