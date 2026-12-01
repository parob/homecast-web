import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AGENT_DOCK_MIN_WIDTH, AGENT_PANE_NARROW_WIDTH, AGENT_PANE_WIDTH, AGENT_ROOMY_MIN_WIDTH, agentColumnWidth, describeAgentView,
  isAgentAvailable, launchAgent, onAgentLaunch, setAgentAvailable,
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
