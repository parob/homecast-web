// @vitest-environment jsdom
/**
 * A two-way Homecast scene (All lights) as a button in the home's Scenes row.
 *
 * It sat in Whole home as "a switch, not a run" for a day; asked, these are
 * scenes and should look and feel like the others (Rob, 2026-12-04). So in the
 * Scenes row it is the same button: a press opens its details, as it does on
 * every scene beside it, the switch where the ▶ would be is what acts, and it
 * is never drawn lit, as no button in that row is.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { LayoutEditProvider } from '@/contexts/LayoutEditContext';
import { PinnedTabsProvider } from '@/contexts/PinnedTabsContext';
import { ActionCard } from '../ActionCard';
import { deriveHomeActions, type HomeAction } from '../catalog';
import type { HomeKitAccessory } from '@/native/homekit-bridge';

afterEach(cleanup);

function light(id: string, on: boolean): HomeKitAccessory {
  return {
    id, name: id, category: 'Lightbulb', isReachable: true, homeId: 'home-1', roomName: 'Living Room',
    services: [{
      id: `${id}-s`, name: id, serviceType: 'lightbulb',
      characteristics: [{ id: `${id}-on`, characteristicType: 'power_state', value: JSON.stringify(on), isReadable: true, isWritable: true }],
    }],
  } as unknown as HomeKitAccessory;
}

function lightsAction(): HomeAction {
  const action = deriveHomeActions([light('a', true), light('b', false)]).find(a => a.id === 'lights');
  if (!action) throw new Error('no lights action');
  return action;
}

function renderButton(action: HomeAction, onDetails = vi.fn(), onRun = vi.fn()) {
  const pins = { enabled: false, isPinned: () => false, isFull: false, toggle: () => {} };
  render(
    <PinnedTabsProvider value={pins as never}>
      <LayoutEditProvider value={{ touchMode: true, editMode: false } as never}>
        <ActionCard
          action={action}
          homeId="home-1"
          pill
          tile
          editMode={false}
          touchMode
          running={false}
          elapsed={null}
          runningTextOf={() => ''}
          onPress={vi.fn()}
          onRun={onRun}
          onDetails={onDetails}
          renderPanel={() => <div data-testid="group-panel" />}
        />
      </LayoutEditProvider>
    </PinnedTabsProvider>,
  );
  return { onDetails, onRun };
}

describe('a two-way scene as a Scenes-row button', () => {
  it('opens its details on a press, not the group panel', () => {
    const { onDetails } = renderButton(lightsAction());
    const card = screen.getByTestId('action-lights');
    const body = card.querySelector<HTMLElement>('[data-scene-press]')!;
    expect(body.getAttribute('aria-label')).toBe('Lights details');

    fireEvent.click(body);

    expect(onDetails).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('group-panel')).toBeNull();
  });

  it('keeps Off | On in the corner, where the ▶ is on the others', () => {
    const { onRun } = renderButton(lightsAction());
    const card = screen.getByTestId('action-lights');
    // One on, one off: neither word picked, and either is a press.
    const on = within(card).getByRole('button', { name: 'On' });
    expect(on.getAttribute('aria-pressed')).toBe('false');
    expect(card.querySelector('[data-scene-play]')).toBeNull();
    fireEvent.click(on);
    expect(onRun).toHaveBeenCalledWith(expect.objectContaining({ id: 'lights' }), true);
  });
});
