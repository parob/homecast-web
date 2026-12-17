// @vitest-environment jsdom
//
// The demo's Agent makes a tile and the dashboard beside it shows it: the
// sandbox says "your tiles changed" the way a real home's server does.
import { beforeAll, describe, expect, it } from 'vitest';
import { demoAgent, setDemoAgentPace } from '../agent';
import { DEMO_TILES_CHANGED, demoGraphQL } from '../backend';

beforeAll(() => setDemoAgentPace(0));

describe('a tile the demo Agent makes', () => {
  it('tells the dashboard its tiles changed when it is made, and again when it is undone', async () => {
    let heard = 0;
    const listen = () => { heard += 1; };
    window.addEventListener(DEMO_TILES_CHANGED, listen);
    const { id } = await demoAgent.createConversation();
    await demoAgent.ask(id, 'tile-needs', () => undefined);
    expect(heard).toBe(1);
    const step = (await demoAgent.conversation(id)).messages.find((message) => (message as { tool?: string }).tool === 'create_tile')!;
    await demoAgent.undo(id, step.id, () => undefined);
    expect(heard).toBe(2);
    window.removeEventListener(DEMO_TILES_CHANGED, listen);
    demoGraphQL('DeleteTile', { tileId: 'demo-tile-needs' });
  });
});
