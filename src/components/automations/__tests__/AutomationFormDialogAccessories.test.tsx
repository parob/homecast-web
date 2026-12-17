// @vitest-environment jsdom
//
// The Apple Home editor builds a row's controls from the accessory it names,
// looked up in the home's accessory list. When that lookup failed — the list
// in one id space, the automation in another — every Do row opened on an empty
// property menu with nothing under it. A row now says what is wrong instead,
// and a trigger read before the list arrived is settled once it does.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';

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
import type { HomeKitAutomation } from '@/lib/graphql/types';

const HOME_ID = 'HOME-1111';
const AC_ID = 'DA7662B5-8E44-48A0-A5FA-B1933EE2193E';
const DOOR_ID = '0F97A556-C370-4824-9296-2705D3F79489';

class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }

const char = (id: string, characteristicType: string, value: unknown, writable: boolean) => ({
  __typename: 'HomeKitCharacteristic', id, characteristicType, value: JSON.stringify(value),
  isReadable: true, isWritable: writable, validValues: null, minValue: null, maxValue: null, stepValue: null,
});

const airConditioner = {
  __typename: 'HomeKitAccessory', id: AC_ID, name: 'Bedroom 1 Air Conditioner', homeId: HOME_ID,
  category: 'air_conditioner', isReachable: true, roomId: 'ROOM-1', roomName: 'Bedroom 1',
  services: [{
    __typename: 'HomeKitService', id: 'SVC-AC', name: 'Air Conditioner', serviceType: 'heater_cooler',
    characteristics: [char('C-ACTIVE', 'active', 0, true), char('C-TEMP', 'current_temperature', 18, false)],
  }],
};

const frontDoor = {
  __typename: 'HomeKitAccessory', id: DOOR_ID, name: 'Front Door', homeId: HOME_ID,
  category: 'sensor', isReachable: true, roomId: 'ROOM-2', roomName: 'Hallway',
  services: [{
    __typename: 'HomeKitService', id: 'SVC-DOOR', name: 'Front Door', serviceType: 'contact_sensor',
    characteristics: [char('C-CONTACT', 'contact_state', 0, false)],
  }],
};

const turnOff = {
  id: 'AUTO-1', name: 'Aircon Off', isEnabled: true,
  trigger: { type: 'event', events: [{ type: 'significantTime', significantEvent: 'sunset' }] },
  actions: [{ accessoryId: AC_ID, accessoryName: 'Bedroom 1 Air Conditioner', characteristicType: 'active', targetValue: '0' }],
} as unknown as HomeKitAutomation;

function mocks(accessories: unknown[], delay = 0) {
  return [
    { request: { query: GET_ACCESSORIES, variables: { homeId: HOME_ID } }, result: { data: { accessories } }, delay },
    {
      request: { query: GET_HOMES },
      result: { data: { homes: [{ __typename: 'HomeKitHome', id: HOME_ID, name: 'Test Home', isPrimary: true, isAdmin: true, roomCount: 2, accessoryCount: 2, role: 'owner' }] } },
    },
  ];
}

function open(automation: HomeKitAutomation, accessories: unknown[], delay = 0) {
  render(
    <MockedProvider mocks={mocks(accessories, delay)}>
      <AutomationFormDialog open onOpenChange={() => {}} homeId={HOME_ID} automation={automation} />
    </MockedProvider>,
  );
}

describe('the Apple Home editor and the accessories it names', () => {
  beforeEach(() => {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  });
  afterEach(() => cleanup());

  it('opens a Do row on its accessory’s room, property and value', async () => {
    open(turnOff, [airConditioner]);
    const row = await screen.findByTestId('home-action-row');
    await waitFor(() => expect(row.textContent).toContain('Bedroom 1'));
    fireEvent.click(row);
    const doSection = screen.getByTestId('home-automation-do');
    expect(within(doSection).getByRole('combobox').textContent).toContain('Power State');
    expect(within(doSection).getByRole('button', { name: 'Off' })).toBeTruthy();
    expect(within(doSection).queryByTestId('accessory-not-here')).toBeNull();
  });

  it('says the accessory has gone rather than opening an empty menu', async () => {
    open(turnOff, [frontDoor]);
    const row = await screen.findByTestId('home-action-row');
    // Wait for the list, so this is "gone" and not "still loading".
    await waitFor(() => expect(screen.queryByText('Loading this accessory…')).toBeNull());
    fireEvent.click(row);
    const doSection = screen.getByTestId('home-automation-do');
    await waitFor(() => expect(within(doSection).getByTestId('accessory-not-here').textContent).toContain('no longer in the home'));
    expect(within(doSection).queryByRole('combobox')).toBeNull();
    expect(within(doSection).getByRole('button', { name: 'Remove this accessory' })).toBeTruthy();
  });

  it('says it is loading while the list is on its way', async () => {
    open(turnOff, [airConditioner], 200);
    fireEvent.click(await screen.findByTestId('home-action-row'));
    expect(screen.getByTestId('accessory-not-here').textContent).toBe('Loading this accessory…');
    await waitFor(() => expect(screen.queryByTestId('accessory-not-here')).toBeNull());
    expect(within(screen.getByTestId('home-automation-do')).getByRole('combobox')).toBeTruthy();
  });

  it('settles a sensor trigger read before the list arrived, without counting it as an edit', async () => {
    const whenTheDoorOpens = {
      ...turnOff,
      trigger: { type: 'event', events: [{ type: 'characteristic', accessoryId: DOOR_ID, accessoryName: 'Front Door', characteristicType: 'contact_state', triggerValue: '1' }] },
    } as unknown as HomeKitAutomation;
    open(whenTheDoorOpens, [airConditioner, frontDoor], 100);

    fireEvent.click(await screen.findByTestId('home-when-row'));
    const when = screen.getByTestId('home-automation-when');
    // Read as a sensor once the list is here: its choices are its readings.
    await waitFor(() => expect(within(when).getByRole('combobox').textContent).toMatch(/Contact/));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
