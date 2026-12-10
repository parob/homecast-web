// @vitest-environment jsdom
/**
 * Which room a shown virtual accessory is in (choice E2).
 *
 * Once the server has followed a move made in the Home app, the room is Apple
 * Home's to decide, as it is for every real accessory: Homecast shows it and
 * says where it is set. Switched off again, it keeps that room and is
 * Homecast's to move.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { VirtualAccessoryEditorDialog } from '../VirtualAccessoryEditorDialog';
import type { VirtualAccessoryDefinition } from '@/automation/types/automation';

afterEach(cleanup);

const ROOMS = [{ id: 'ROOM-K', name: 'Kitchen' }, { id: 'ROOM-B', name: 'Bedroom 2' }];

function open(existing: VirtualAccessoryDefinition, onSave = vi.fn(async (_helper: VirtualAccessoryDefinition) => {})) {
  render(
    <VirtualAccessoryEditorDialog
      open onOpenChange={() => {}} homeId="HOME-1" homeName="County Hall" rooms={ROOMS}
      existing={existing} onSave={onSave} appleHomeOffered
    />,
  );
  return onSave;
}

const shown = {
  id: 'va-1', name: 'Test', type: 'input_boolean', homeId: 'HOME-1', roomId: 'ROOM-B', appleHome: true, roomFromAppleHome: true,
} as VirtualAccessoryDefinition;

describe('the room of a virtual accessory shown in Apple Home', () => {
  it('is shown, cannot be changed here, and says where it is set', () => {
    open(shown);
    const room = screen.getByTestId('helper-room') as HTMLSelectElement;
    expect(room.value).toBe('ROOM-B');
    expect(room.disabled).toBe(true);
    expect(screen.getByTestId('helper-room-apple-home').textContent).toBe('Set in Apple Home');
  });

  it('is Homecast\'s to choose while Apple Home has not been followed yet', () => {
    // Shown, and the server has not said the room came from Apple Home.
    open({ ...shown, roomFromAppleHome: undefined });
    expect((screen.getByTestId('helper-room') as HTMLSelectElement).disabled).toBe(false);
    expect(screen.queryByTestId('helper-room-apple-home')).toBeNull();
  });

  it('keeps its room and can be moved again once it is no longer shown', async () => {
    const onSave = open(shown);
    fireEvent.click(screen.getByTestId('helper-apple-home'));
    const room = screen.getByTestId('helper-room') as HTMLSelectElement;
    expect(room.disabled).toBe(false);
    expect(room.value).toBe('ROOM-B');
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const saved = onSave.mock.calls[0][0];
    expect(saved).toMatchObject({ appleHome: false, roomId: 'ROOM-B' });
    expect(saved.roomFromAppleHome).toBeUndefined();
  });
});

describe('the name of a virtual accessory shown in Apple Home', () => {
  // Rob, 2026-12-10: once it is in Apple Home, that is where its name is
  // defined going forward.
  const named = { ...shown, nameFromAppleHome: true } as VirtualAccessoryDefinition;

  it('is shown, cannot be changed here, and says where it is set', () => {
    open(named);
    const name = screen.getByTestId('helper-name') as HTMLInputElement;
    expect(name.value).toBe('Test');
    expect(name.disabled).toBe(true);
    expect(screen.getByTestId('helper-name-apple-home').textContent).toBe('Set in Apple Home');
  });

  it('is Homecast\'s to change until Apple Home has said what it calls it', () => {
    open(shown);
    expect((screen.getByTestId('helper-name') as HTMLInputElement).disabled).toBe(false);
    expect(screen.queryByTestId('helper-name-apple-home')).toBeNull();
  });

  it('keeps its name and can be renamed again once it is no longer shown', async () => {
    const onSave = open(named);
    fireEvent.click(screen.getByTestId('helper-apple-home'));
    expect((screen.getByTestId('helper-name') as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const saved = onSave.mock.calls[0][0];
    expect(saved).toMatchObject({ appleHome: false, name: 'Test' });
    expect(saved.nameFromAppleHome).toBeUndefined();
  });
});
