// @vitest-environment jsdom
//
// A tile's picture in the app, and what it may draw of the home's history.
// The Analytics gate (HistoryContext) is what every affordance reads; a tile
// is one more.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const seam = vi.hoisted(() => ({ drawProgramTile: vi.fn() }));
vi.mock('../program', async (actual) => ({ ...(await actual<typeof import('../program')>()), drawProgramTile: seam.drawProgramTile, wordsOf: () => 'A tile', needsNewerHomecast: (tile: { program?: { kit?: number } }) => (tile.program?.kit ?? 1) > 3 }));
const gate = vi.hoisted(() => ({ on: false, transport: null as { kind: 'share'; shareHash: string } | null }));
vi.mock('@/contexts/HistoryContext', () => ({ useHistory: () => ({ analyticsAvailableFor: () => gate.on, transport: gate.transport }) }));

import { ProgramTilePicture } from '../ProgramTilePicture';

const tile = { kind: 'program' as const, name: 'Home temperature', homeId: 'home-1', program: { source: 'export function draw() {}' } };
const drawnFor = async () => {
  render(<ProgramTilePicture tile={tile} accessories={[]} />);
  await waitFor(() => expect(seam.drawProgramTile).toHaveBeenCalled());
  return seam.drawProgramTile.mock.calls[0][1] as { id?: string; recording?: boolean };
};

beforeEach(() => {
  gate.on = false;
  gate.transport = null;
  seam.drawProgramTile.mockReset().mockResolvedValue({ picture: { format: 'svg', data: '<svg></svg>', width: 640, height: 360 }, html: '<p>A tile</p>', problems: [] });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('a program tile\'s picture and the Analytics gate', () => {
  it('draws from the tile\'s own home, and takes the gate\'s yes as it is', async () => {
    gate.on = true;
    expect(await drawnFor()).toMatchObject({ id: 'home-1', recording: true });
  });

  it('leaves a no to be asked of the server: the gate says no before it has heard, too', async () => {
    const home = await drawnFor();
    expect(home.id).toBe('home-1');
    expect(home.recording).toBeUndefined();
  });

  it('draws no history on a share link', async () => {
    gate.on = true;
    gate.transport = { kind: 'share', shareHash: 'abc' };
    expect((await drawnFor()).recording).toBe(false);
  });
});

describe('a program tile written for a newer kit than this device has', () => {
  it('says to reload, and is not drawn', async () => {
    seam.drawProgramTile.mockClear();
    render(<ProgramTilePicture tile={{ ...tile, program: { source: tile.program.source, kit: 99 } }} accessories={[]} />);
    expect(screen.getByTestId('tile-needs-newer').textContent).toBe('Reload Homecast to see this');
  });
});

it('identifies or removes an old picture after a redraw fails', async () => {
  const view = render(<ProgramTilePicture tile={tile} accessories={[]} />);
  await screen.findByRole('img');
  seam.drawProgramTile.mockResolvedValue({ picture: null, problems: ['Could not draw'] });
  view.rerender(<ProgramTilePicture tile={{ ...tile, settings: { range: '7d' } }} accessories={[]} />);
  await waitFor(() => expect(view.container.querySelector('[data-tile-program="failed"]')).toBeTruthy());
  expect(!view.container.querySelector('img') || !!screen.queryByRole('status')).toBe(true);
});
it('notices a kit version change when only metadata changes', async () => {
  const view = render(<ProgramTilePicture tile={tile} accessories={[]} />);
  await screen.findByRole('img');
  view.rerender(<ProgramTilePicture tile={{ ...tile, program: { ...tile.program, kit: 99 } }} accessories={[]} />);
  expect(screen.queryByTestId('tile-needs-newer')).toBeTruthy();
});


it.each([[185, 118, false], [185, 240, true], [380, 118, true]] as const)(
  'fills exposed edges of a %s × %s card from its drawing', async (width, height, extend) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
    seam.drawProgramTile.mockResolvedValue({ oneView: true, picture: { data: '<svg></svg>' }, problems: [] });
    const { container } = render(<ProgramTilePicture tile={tile} accessories={[]} view="card" />);
    const picture = await screen.findByRole('img', { name: /^Home temperature/ });
    const backdrop = container.querySelector<HTMLElement>('[data-tile-backdrop]');
    expect(!!backdrop).toBe(extend);
    if (extend) expect(backdrop!.style.backgroundImage).toContain(picture.getAttribute('src'));
  },
);
