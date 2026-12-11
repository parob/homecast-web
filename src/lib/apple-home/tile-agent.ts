/**
 * Opening Agent about a tile: one already made, a ready-made one picked for a
 * new tile, or a new tile with nothing chosen yet.
 *
 * Each says what it is about twice: as `about`, which Agent's panel shows as
 * a chip and sends with the message, and as words for the message box, used
 * only where `about` cannot be taken (an older panel or server). Pure.
 */
import type { AgentLaunch } from '@/lib/agent-launch';

/** Change a tile that exists, whatever it is made of. */
export function changeTileWithAgent(tile: { id: string; name: string }): AgentLaunch {
  return { text: `About the tile "${tile.name}": `, about: { kind: 'tile', id: tile.id, name: tile.name } };
}

/**
 * Make a tile like a ready-made one, with something changed. What was already
 * filled in on the sheet (the room it is about, a limit, a few words) goes
 * with it, as a tile stores it, so the tile Agent makes starts from what the
 * person chose and not from the ready-made tile's own defaults.
 */
export function changeReadyMadeWithAgent(readyMade: { id: string; name: string }, roomName?: string, settings?: Record<string, unknown>): AgentLaunch {
  const chosen = Object.fromEntries(Object.entries(settings ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== ''));
  return {
    text: `Make a tile like the ready-made "${readyMade.name}"${roomName ? ` for ${roomName}` : ''}, but `,
    about: {
      kind: 'ready_made', id: readyMade.id, name: readyMade.name,
      ...(roomName ? { room: roomName } : {}),
      ...(Object.keys(chosen).length ? { settings: chosen } : {}),
    },
  };
}

/** Make a new tile from a description. */
export function askAgentForTile(roomName?: string): AgentLaunch {
  return {
    text: roomName ? `Make a tile for ${roomName} that shows ` : 'Make a tile that shows ',
    about: { kind: 'new_tile', ...(roomName ? { room: roomName } : {}) },
  };
}
