// @vitest-environment jsdom
//
// A ready-made tile handed to Agent takes with it what was filled in on the
// sheet. Before, "Room now" set to the kitchen reached Agent as plain "Room
// now", and the tile it made was about whichever room came first.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AgentLaunch } from '@/lib/agent-launch';

vi.mock('@/tiles/program', async (real) => ({
  ...(await real<typeof import('@/tiles/program')>()),
  // What the engine reads from "Room now": a room to choose, and a number.
  manifestOf: async () => ({ settings: { room: { kind: 'room', label: 'Room' }, limit: { kind: 'number', label: 'Warn above', default: 25 } }, sources: {}, history: {} }),
}));
vi.mock('@/tiles/ProgramTilePicture', () => ({ ProgramTilePicture: () => null }));

import { onAgentLaunch, setAgentAvailable } from '@/lib/agent-launch';
import { TileDialog } from '../TileDialog';

const launched: AgentLaunch[] = [];
let stop = () => {};
beforeEach(() => { launched.length = 0; stop = onAgentLaunch((launch) => { launched.push(launch); }); setAgentAvailable(true); });
afterEach(() => { stop(); setAgentAvailable(false); cleanup(); });

describe('a ready-made tile handed to Agent', () => {
  it('takes the room and the number that were filled in, as a tile stores them', async () => {
    render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} rooms={[{ id: 'R-KITCHEN', name: 'Kitchen' }, { id: 'R-HALL', name: 'Hall' }]} tile={null} appleHomeOffered={false} onSave={vi.fn()} />);
    fireEvent.click(screen.getAllByTestId('tile-ready-made-choice').find((choice) => choice.textContent === 'Room now')!);
    const fields = await waitFor(() => { const found = screen.getAllByTestId('tile-setting'); expect(found).toHaveLength(2); return found; });
    fireEvent.change(within(fields[0]).getByRole('combobox'), { target: { value: 'R-KITCHEN' } });
    fireEvent.click(screen.getByText('Lagoon'));
    fireEvent.change(within(fields[1]).getByRole('spinbutton'), { target: { value: '28' } });
    fireEvent.click(screen.getByTestId('tile-change-with-agent'));
    expect(launched).toEqual([{
      text: 'Make a tile like the ready-made "Room now", but ',
      about: { kind: 'ready_made', id: 'room-now', name: 'Room now', appearance: { theme: 'lagoon' }, settings: { room: { roomId: 'R-KITCHEN' }, limit: 28 } },
    }]);
  });

  it('takes nothing where nothing was filled in', async () => {
    render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={null} appleHomeOffered={false} onSave={vi.fn()} />);
    fireEvent.click(screen.getAllByTestId('tile-ready-made-choice').find((choice) => choice.textContent === 'Room now')!);
    await waitFor(() => expect(screen.getAllByTestId('tile-setting')).toHaveLength(2));
    fireEvent.click(screen.getByTestId('tile-change-with-agent'));
    expect(launched[0].about).toEqual({ kind: 'ready_made', id: 'room-now', name: 'Room now' });
  });
});
