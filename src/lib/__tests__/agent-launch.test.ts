import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AGENT_DOCK_MIN_WIDTH, AGENT_PAGE_MIN_WIDTH, AGENT_PANE_NARROW_WIDTH, AGENT_PANE_WIDTH, AGENT_ROOMY_MIN_WIDTH, agentColumnWidth,
  AGENT_COLUMN_MAX_WIDTH, agentColumnWidthFor, agentPaneIsRoomy, describeAgentView, isAgentAvailable, launchAgent, onAgentLaunch, setAgentAvailable,
} from '@/lib/agent-launch';

afterEach(() => setAgentAvailable(false));

describe('opening Agent from elsewhere', () => {
  it('does nothing until Agent is available', () => {
    const open = vi.fn();
    const stop = onAgentLaunch(open);
    expect(launchAgent({ text: 'Why is this on?' })).toBe(false);
    expect(open).not.toHaveBeenCalled();
    stop();
  });

  it('hands the words to whoever owns the panel', () => {
    const open = vi.fn();
    const stop = onAgentLaunch(open);
    setAgentAvailable(true);
    expect(isAgentAvailable()).toBe(true);
    expect(launchAgent({ text: 'Why is this on?', send: true })).toBe(true);
    expect(open).toHaveBeenCalledWith({ text: 'Why is this on?', send: true });
    stop();
  });

  it('does nothing once the panel has gone', () => {
    const open = vi.fn();
    setAgentAvailable(true);
    onAgentLaunch(open)();
    expect(launchAgent({ text: 'Hello' })).toBe(false);
  });
});

describe("Agent's column beside the page", () => {
  it('is the panel plus its gutters, narrower where the window has less to spare', () => {
    expect(agentColumnWidth(true)).toBe(AGENT_PANE_WIDTH + 24);
    expect(agentColumnWidth(false)).toBe(AGENT_PANE_NARROW_WIDTH + 24);
  });

  it('still leaves the page a column of tiles at the narrowest window it docks on', () => {
    // 248px of menu, then the panel: what is left has to hold one ~200px tile.
    const left = (width: number, roomy: boolean) => width - 248 - agentColumnWidth(roomy);
    expect(left(AGENT_DOCK_MIN_WIDTH, false)).toBeGreaterThanOrEqual(260);
    expect(left(AGENT_ROOMY_MIN_WIDTH, true)).toBeGreaterThanOrEqual(400);
    // A Mac app window at its usual size docks; it used to get a sheet over the home.
    expect(920).toBeGreaterThanOrEqual(AGENT_DOCK_MIN_WIDTH);
  });
});

describe('what the person has open, as Agent is told it', () => {
  it('is the room, the group of rooms, the automations or the home they are on', () => {
    expect(describeAgentView({ homeName: 'George Street', roomName: 'Kitchen' }))
      .toEqual({ page: 'room', home: 'George Street', area: 'Kitchen' });
    expect(describeAgentView({ homeName: 'George Street', roomGroupName: 'Upstairs', roomName: 'Kitchen' }))
      .toEqual({ page: 'room_group', home: 'George Street', area: 'Upstairs' });
    expect(describeAgentView({ homeName: 'George Street', automations: true }))
      .toEqual({ page: 'automations', home: 'George Street' });
    expect(describeAgentView({ homeName: 'George Street' })).toEqual({ page: 'home', home: 'George Street' });
  });

  it('is the collection when one is open, whichever home was selected before', () => {
    expect(describeAgentView({ homeName: 'George Street', roomName: 'Kitchen', collectionName: 'All Lights' }))
      .toEqual({ page: 'collection', collection: 'All Lights' });
  });

  it('notes Analytics on top of wherever they are', () => {
    expect(describeAgentView({ homeName: 'George Street', analyticsOpen: true }))
      .toEqual({ page: 'home', home: 'George Street', analytics: true });
  });

  it('says nothing when there is nothing to say', () => {
    expect(describeAgentView({})).toBeUndefined();
    expect(describeAgentView({ homeName: null, roomName: 'Kitchen' })).toBeUndefined();
  });
});

describe('how wide the panel is', () => {
  it('is never the full width on a window too narrow for it', () => {
    expect(agentPaneIsRoomy({ windowRoomy: false, rowWidth: 4000, menuWidth: 0 })).toBe(false);
  });

  // The browser's page is capped at 1280px. With the menu showing (248px) the
  // full panel left 604px, twelve short of a third tile, and the grid fell from
  // five across to two.
  it('gives way in a 1280px layout with the menu showing', () => {
    expect(agentPaneIsRoomy({ windowRoomy: true, rowWidth: 1280, menuWidth: 248 })).toBe(false);
    // The narrow panel then leaves room for three.
    expect(1280 - 248 - agentColumnWidth(false)).toBeGreaterThanOrEqual(AGENT_PAGE_MIN_WIDTH);
  });

  it('takes its full width in the same layout once the menu is hidden', () => {
    expect(agentPaneIsRoomy({ windowRoomy: true, rowWidth: 1280, menuWidth: 0 })).toBe(true);
  });

  it('takes its full width on a wide layout, menu and all', () => {
    expect(agentPaneIsRoomy({ windowRoomy: true, rowWidth: 1600, menuWidth: 260 })).toBe(true);
  });

  it('turns exactly where the page would drop under three tiles', () => {
    const edge = 248 + agentColumnWidth(true) + AGENT_PAGE_MIN_WIDTH;
    expect(agentPaneIsRoomy({ windowRoomy: true, rowWidth: edge, menuWidth: 248 })).toBe(true);
    expect(agentPaneIsRoomy({ windowRoomy: true, rowWidth: edge - 1, menuWidth: 248 })).toBe(false);
  });

  it('assumes there is room until the layout has been measured', () => {
    expect(agentPaneIsRoomy({ windowRoomy: true, rowWidth: null, menuWidth: 0 })).toBe(true);
  });
});

describe('the column sized to the tiles', () => {
  it('takes whole tile-columns, so the tiles that remain keep their width', () => {
    // 186px tiles with a 10px gap, five across: two columns' worth holds the panel.
    const width = agentColumnWidthFor({ roomy: true, tile: { unit: 196, columns: 5 } });
    expect(width).toBe(392);
    expect(width % 196).toBe(0);
    expect(width).toBeGreaterThanOrEqual(agentColumnWidth(false));
  });

  it('takes one column when one is wide enough', () => {
    expect(agentColumnWidthFor({ roomy: true, tile: { unit: 400, columns: 4 } })).toBe(400);
  });

  it('never goes wider than a panel should be', () => {
    // Two 300px columns would be 600px.
    expect(agentColumnWidthFor({ roomy: true, tile: { unit: 300, columns: 6 } })).toBe(agentColumnWidth(true));
    expect(agentColumnWidthFor({ roomy: false, tile: { unit: 300, columns: 6 } })).toBe(agentColumnWidth(false));
    expect(AGENT_COLUMN_MAX_WIDTH).toBeGreaterThanOrEqual(agentColumnWidth(true));
  });

  it('never leaves the page fewer than two columns', () => {
    expect(agentColumnWidthFor({ roomy: false, tile: { unit: 196, columns: 3 } })).toBe(agentColumnWidth(false));
  });

  it('uses the fixed widths when there is no grid to measure', () => {
    expect(agentColumnWidthFor({ roomy: true, tile: null })).toBe(agentColumnWidth(true));
    expect(agentColumnWidthFor({ roomy: false, tile: { unit: 0, columns: 0 } })).toBe(agentColumnWidth(false));
  });
});
