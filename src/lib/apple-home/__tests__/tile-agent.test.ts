import { describe, expect, it } from 'vitest';
import { askAgentForTile, changePartsWithAgent, changeReadyMadeWithAgent, changeTileWithAgent } from '../tile-agent';

describe('opening Agent about a tile', () => {
  it('hands over a tile that exists, and words that name it for where it cannot be handed over', () => {
    expect(changeTileWithAgent({ id: 't1', name: 'Doors and locks' })).toEqual({
      text: 'About the tile "Doors and locks": ',
      about: { kind: 'tile', id: 't1', name: 'Doors and locks' },
    });
  });

  it('carries unsaved parts and styling into a design request without publishing a tile', () => {
    const draft = changePartsWithAgent([
      { type: 'reading', accessoryId: 'sensor1', characteristicType: 'current_temperature', label: 'Loft' },
      { type: 'summary', of: 'motion', roomId: 'room1' },
    ], 'Bedroom', { theme: 'blue' }, 'My tile');
    expect(draft.about).toEqual({
      kind: 'new_tile', room: 'Bedroom', name: 'My tile', appearance: { theme: 'blue' },
      parts: [{ type: 'reading', accessory: 'sensor1', characteristic: 'current_temperature', label: 'Loft' },
        { type: 'summary', of: 'motion', room: 'room1' }],
    });
  });

  it('hands over a ready-made tile picked for a new one, with the room it is for', () => {
    expect(changeReadyMadeWithAgent({ id: 'clock', name: 'Clock' }, 'Kitchen')).toEqual({
      text: 'Make a tile like the ready-made "Clock" for Kitchen, but ',
      about: { kind: 'ready_made', id: 'clock', name: 'Clock', room: 'Kitchen' },
    });
    expect(changeReadyMadeWithAgent({ id: 'clock', name: 'Clock' })).toEqual({
      text: 'Make a tile like the ready-made "Clock", but ',
      about: { kind: 'ready_made', id: 'clock', name: 'Clock' },
    });
  });

  it('asks for a new tile, for a room or for the home', () => {
    expect(askAgentForTile('Kitchen')).toEqual({ text: 'Make a tile for Kitchen that shows ', about: { kind: 'new_tile', room: 'Kitchen' } });
    expect(askAgentForTile()).toEqual({ text: 'Make a tile that shows ', about: { kind: 'new_tile' } });
  });

  it('takes what was already filled in for a ready-made tile with it, and nothing where nothing was', () => {
    const launch = changeReadyMadeWithAgent({ id: 'room-now', name: 'Room now' }, 'Kitchen', { room: { roomId: 'r1' }, limit: 25, note: '', unset: undefined, none: null });
    expect(launch.about).toEqual({ kind: 'ready_made', id: 'room-now', name: 'Room now', room: 'Kitchen', settings: { room: { roomId: 'r1' }, limit: 25 } });
    expect(changeReadyMadeWithAgent({ id: 'clock', name: 'Clock' }, undefined, {}).about).toEqual({ kind: 'ready_made', id: 'clock', name: 'Clock' });
    expect(changeReadyMadeWithAgent({ id: 'clock', name: 'Clock' }, undefined, { note: '' }).about).toEqual({ kind: 'ready_made', id: 'clock', name: 'Clock' });
  });

  it('never sends by itself: the person says what they want', () => {
    for (const launch of [changeTileWithAgent({ id: 't', name: 'T' }), changeReadyMadeWithAgent({ id: 'r', name: 'R' }), askAgentForTile()]) {
      expect(launch.send).toBeUndefined();
    }
  });
});
