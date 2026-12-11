import { beforeAll, describe, expect, it } from 'vitest';
import { demoAgent, setDemoAgentPace } from '../agent';
import { demoGraphQL, demoSandbox } from '../backend';
import { HOME_ID } from '../fixtures';

type Json = Record<string, unknown>;
type Message = Json & { id: string; kind: string };

/** Run one request in a new conversation and hand back what it wrote. */
async function start() {
  const { id } = await demoAgent.createConversation();
  const events: Json[] = [];
  const ask = async (requestId: string) => {
    await demoAgent.ask(id, requestId, (event) => events.push(event));
    return (await demoAgent.conversation(id)).messages as Message[];
  };
  return { id, events, ask };
}

const on = (accessoryId: string) => demoSandbox.get(accessoryId, 'power_state') === 'true';
const said = (messages: Message[]) => messages.filter((m) => m.kind === 'assistant').map((m) => String(m.text)).join(' ');
const labels = (id: string | null) => demoAgent.requests(id).map((r) => r.label);

beforeAll(() => setDemoAgentPace(0));

describe("the demo home's Agent", () => {
  it("opens with the panel's own four suggestions", () => {
    expect(labels(null)).toEqual([
      "What's on right now?",
      'Is anything unlocked or left open?',
      'How warm is it at home?',
      'Help me set up an automation',
    ]);
  });

  it('answers from the home as it stands, not from a fixed line', async () => {
    const first = await start();
    expect(said(await first.ask('whats-on'))).toContain('Ceiling Light');

    demoSandbox.set('acc-lr-ceiling', 'power_state', false);
    const second = await start();
    expect(said(await second.ask('whats-on'))).not.toContain('Ceiling Light');
    demoSandbox.set('acc-lr-ceiling', 'power_state', true);
  });

  it('writes a turn in the order the server does: the question, what it did, then what it says', async () => {
    const { ask, events } = await start();
    const messages = await ask('whats-on');
    expect(messages.map((m) => m.kind)).toEqual(['user', 'activity', 'assistant']);
    expect(messages[0].text).toBe("What's on right now?");
    expect(messages[1]).toMatchObject({ tool: 'get_state', ok: true });
    // The reply is written out before it arrives whole, and the turn says when it is over.
    expect(events.some((e) => e.type === 'delta')).toBe(true);
    expect(events[events.length - 1]).toEqual({ type: 'done' });
  });

  it('changes the home the app is showing, and puts it back on Undo', async () => {
    expect(on('acc-lr-ceiling')).toBe(true);
    const { id, ask } = await start();
    const messages = await ask('bedtime');
    const change = messages.find((m) => m.tool === 'set_state')!;
    expect(on('acc-lr-ceiling')).toBe(false);
    expect(demoSandbox.get('acc-br-blinds', 'current_position')).toBe('100'); // these blinds count how far down
    expect((change.changes as Json[]).map((c) => c.name)).toContain('Bedroom Blinds');
    expect(change.undoUpdates).not.toHaveLength(0);

    await demoAgent.undo(id, change.id, () => {});
    expect(on('acc-lr-ceiling')).toBe(true);
    expect(demoSandbox.get('acc-br-blinds', 'current_position')).toBe('60');
    const after = (await demoAgent.conversation(id)).messages as Message[];
    expect(after.find((m) => m.id === change.id)!.undone).toBe(true);
    // Once is all an Undo is good for.
    await expect(demoAgent.undo(id, change.id, () => {})).rejects.toThrow();
  });

  it('does not unlock until the card is confirmed', async () => {
    const { id, ask } = await start();
    const messages = await ask('unlock');
    const card = messages.find((m) => m.kind === 'confirm')!.action as Json;
    expect(card).toMatchObject({ kind: 'unlock', status: 'pending' });
    expect(demoSandbox.get('acc-fd-lock', 'lock_current_state')).toBe('1');
    // Nothing else is offered while the card waits on an answer.
    expect(demoAgent.requests(id)).toEqual([]);

    await demoAgent.resolve(String(card.id), 'confirm', () => {});
    expect(demoSandbox.get('acc-fd-lock', 'lock_current_state')).toBe('0');
    const after = (await demoAgent.conversation(id)).messages as Message[];
    expect(after.slice(-3).map((m) => m.kind)).toEqual(['activity', 'resolved', 'assistant']);
    expect(after.find((m) => m.kind === 'resolved')).toMatchObject({ actionId: card.id, outcome: 'confirmed', ok: true });
    expect(demoAgent.requests(id)).not.toEqual([]);

    // Undo on an unlock is a lock.
    await demoAgent.undo(id, after.find((m) => m.tool === 'set_state')!.id, () => {});
    expect(demoSandbox.get('acc-fd-lock', 'lock_current_state')).toBe('1');
  });

  it('leaves the home alone when a card is cancelled', async () => {
    const { id, ask } = await start();
    const card = (await ask('unlock')).find((m) => m.kind === 'confirm')!.action as Json;
    await demoAgent.resolve(String(card.id), 'cancel', () => {});
    expect(demoSandbox.get('acc-fd-lock', 'lock_current_state')).toBe('1');
    const after = (await demoAgent.conversation(id)).messages as Message[];
    expect(after[after.length - 1]).toMatchObject({ kind: 'resolved', outcome: 'cancelled' });
    // A card answers once.
    await expect(demoAgent.resolve(String(card.id), 'confirm', () => {})).rejects.toThrow();
  });

  it('saves the automation it offers, where the app will find it', async () => {
    const names = () => (demoGraphQL('HcAutomations', { homeId: HOME_ID })!.hcAutomations as { dataJson: string }[])
      .map((row) => JSON.parse(row.dataJson).name);
    expect(names()).not.toContain('Nightly check');
    const { ask } = await start();
    const card = (await ask('nightly')).find((m) => m.kind === 'confirm')!.action as Json;
    expect(card).toMatchObject({ kind: 'save', tool: 'create_hc_automation' });
    expect(names()).not.toContain('Nightly check');
    await demoAgent.resolve(String(card.id), 'confirm', () => {});
    expect(names()).toContain('Nightly check');
  });

  it('draws a history read from what the home recorded', async () => {
    const { ask } = await start();
    const messages = await ask('warm-today');
    const chart = messages.find((m) => m.tool === 'get_history')!.chart as { points: [number, number][]; low: { value: number }; high: { value: number } };
    expect(chart.points.length).toBeGreaterThan(1);
    expect(chart.low.value).toBe(Math.min(...chart.points.map((p) => p[1])));
    expect(chart.high.value).toBe(Math.max(...chart.points.map((p) => p[1])));
  });

  it('offers what follows from the last answer first, and never what has been asked', async () => {
    const { id, ask } = await start();
    await ask('automation');
    const next = demoAgent.requests(id);
    expect(next).toHaveLength(3);
    expect(next[0].id).toBe('nightly');
    expect(next.map((r) => r.id)).not.toContain('automation');
  });

  it('refuses an id it does not know, rather than guessing', async () => {
    const { id } = await start();
    await expect(demoAgent.ask(id, 'turn everything on', () => {})).rejects.toThrow();
    expect((await demoAgent.conversation(id)).messages).toEqual([]);
  });
});

describe("the demo home's Agent makes and changes tiles", () => {
  const tilesOf = () => ((demoGraphQL('Tiles', { homeId: HOME_ID }) as Json).tiles as Json[]).map((row) => JSON.parse(String(row.dataJson)) as Json);
  const tile = (id: string) => tilesOf().find((entry) => entry.id === id);

  it('hears "your tiles changed" under the name the app listens for', async () => {
    const { DEMO_TILES_CHANGED } = await import('../backend');
    // Read from the file, not imported: the app's connection is not something a test of the sandbox should start.
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../../server/websocket.ts', import.meta.url), 'utf8');
    expect(/export const APPLE_HOME_UPDATE_EVENT = '([^']+)'/.exec(source)?.[1]).toBe(DEMO_TILES_CHANGED);
  });

  it('makes a tile drawn by a program, shows it on a card with Undo, and takes it away again on Undo', async () => {
    const before = tilesOf().length;
    const { id, ask } = await start();
    const messages = await ask('tile-needs');
    const step = messages.find((m) => m.tool === 'create_tile')!;
    expect(step).toMatchObject({ ok: true, undoCall: { tool: 'delete_tile' }, thing: { kind: 'tile', id: 'demo-tile-needs', name: 'What needs me', did: 'made', appleHome: 'shown', homeId: HOME_ID } });
    // The tile on the card is the tile on the home: the ready-made program, unaltered.
    const made = tile('demo-tile-needs')!;
    expect(made).toMatchObject({ kind: 'program', name: 'What needs me', appleHome: true, program: { readyMade: 'what-needs-me' } });
    expect(String((made.program as Json).source)).toContain('export function draw');
    expect((step.thing as Json).tile).toMatchObject({ id: 'demo-tile-needs', kind: 'program' });
    expect(tilesOf()).toHaveLength(before + 1);
    expect(said(messages)).toMatch(/on your home and in Apple Home/);
    // What it leads to is something that changes what the tile says.
    expect(labels(id)[0]).toBe('Unlock the front door for a delivery');

    await demoAgent.undo(id, step.id, () => undefined);
    expect(tile('demo-tile-needs')).toBeUndefined();
    expect(tilesOf()).toHaveLength(before);
  });

  it('starts with a graph on the home, drawn by a program', () => {
    const graph = tile('tile-home')!;
    expect(graph).toMatchObject({ name: 'Home temperature', kind: 'program', appleHome: true, program: { readyMade: 'home-temperature' } });
    expect(String((graph.program as Json).source)).toContain("span: '24 h'");
  });

  it('changes the home\'s graph from a day to a week, as the same tile, and Undo puts the day back', async () => {
    const before = tilesOf().length;
    const { id, ask } = await start();
    const messages = await ask('tile-week');
    // The tile was there already, so it is changed and nothing is made.
    expect(messages.find((m) => m.tool === 'create_tile')).toBeUndefined();
    const step = messages.find((m) => m.tool === 'update_tile')!;
    expect(step).toMatchObject({ ok: true, undoCall: { tool: 'update_tile' }, thing: { id: 'tile-home', name: 'Home temperature', did: 'changed' } });
    const week = tile('tile-home')!;
    // The same tile, altered: it says what it started from and is no longer that ready-made tile.
    expect(week.program).toMatchObject({ basedOn: 'home-temperature' });
    expect((week.program as Json).readyMade).toBeUndefined();
    expect(String((week.program as Json).source)).toContain("span: '7 days'");
    expect(String((week.program as Json).source)).toContain("right: '7 days'");
    expect(String((week.program as Json).source)).not.toContain('24 h');
    expect(tilesOf()).toHaveLength(before);

    // Asked again, it says so and changes nothing.
    const again = await start();
    const repeat = await again.ask('tile-week');
    expect(repeat.some((m) => m.kind === 'activity')).toBe(false);
    expect(said(repeat)).toBe('It already shows the last 7 days.');

    await demoAgent.undo(id, step.id, () => undefined);
    expect(String((tile('tile-home')!.program as Json).source)).toContain("span: '24 h'");
    expect(tile('tile-home')!.program).toMatchObject({ readyMade: 'home-temperature' });
  });

  it('makes a second graph tile, of one reading with its day behind it, and leads on to changing the first', async () => {
    const before = tilesOf().length;
    const { id, ask } = await start();
    const messages = await ask('tile-reading');
    expect(messages.find((m) => m.tool === 'create_tile')).toMatchObject({ thing: { id: 'demo-tile-reading', name: 'Living Room temperature', did: 'made' } });
    expect(tile('demo-tile-reading')).toMatchObject({ kind: 'program', program: { readyMade: 'reading-with-its-day' } });
    expect(tilesOf()).toHaveLength(before + 1);
    expect(labels(id)[0]).toBe('Change the Home temperature tile to show the last week');
    const twice = await start();
    expect(said(await twice.ask('tile-reading'))).toContain('already have that tile');
    expect(tilesOf()).toHaveLength(before + 1);
    demoGraphQL('DeleteTile', { tileId: 'demo-tile-reading' });
  });

});
