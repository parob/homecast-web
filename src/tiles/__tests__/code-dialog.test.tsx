// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const engine = { draw: vi.fn(), check: vi.fn(), close: vi.fn() };
vi.mock('@/tile-engine', async (real) => ({ ...(await real<typeof import('@/tile-engine')>()), tileEngine: () => engine }));

import { ProgramCodeDialog, mayKeep, problemLine } from '../ProgramCodeDialog';

const GOOD = { picture: { format: 'svg' as const, data: '<svg></svg>', width: 640, height: 360 }, html: '<p>ok</p>', problems: [] };
const tile = { name: 'Clock', homeId: 'H1', program: { source: 'export function draw() { return 1; }' }, settings: {} };

beforeEach(() => {
  vi.useFakeTimers();
  engine.check.mockReset().mockResolvedValue({ manifest: { settings: {}, sources: {} }, problems: [] });
  engine.draw.mockReset().mockResolvedValue(GOOD);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const type = async (text: string) => {
  fireEvent.change(screen.getByTestId('tile-code'), { target: { value: text } });
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
};

describe('what may be kept', () => {
  it('is a program that ran and drew, whatever it was warned about', () => {
    expect(mayKeep(GOOD)).toBe(true);
    expect(mayKeep({ ...GOOD, problems: [{ kind: 'does_not_fit', message: 'x' }] })).toBe(true);
    expect(mayKeep({ problems: [{ kind: 'error', message: 'x' }] })).toBe(false);
    expect(mayKeep({ ...GOOD, problems: [{ kind: 'too_slow', message: 'x' }] })).toBe(false);
    expect(mayKeep(null)).toBe(false);
  });

  it('names the line where one is known', () => {
    expect(problemLine({ kind: 'error', message: 'TypeError: no', line: 3 })).toBe('Line 3: TypeError: no');
    expect(problemLine({ kind: 'too_small', message: 'Too small' })).toBe('Too small');
  });
});

describe('the code view', () => {
  it('cannot keep a program that has not changed', async () => {
    render(<ProgramCodeDialog open onOpenChange={() => undefined} tile={tile} accessories={[]} onKeep={vi.fn()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(screen.getByTestId('tile-code-keep')).toHaveProperty('disabled', true);
  });

  it('tries a changed program once typing settles, and keeps it when it runs', async () => {
    const onKeep = vi.fn();
    render(<ProgramCodeDialog open onOpenChange={() => undefined} tile={tile} accessories={[]} onKeep={onKeep} />);
    fireEvent.change(screen.getByTestId('tile-code'), { target: { value: 'export function draw() { return 2; }' } });
    expect(screen.getByTestId('tile-code-problems').textContent).toContain('Trying it');
    expect(screen.getByTestId('tile-code-keep')).toHaveProperty('disabled', true);
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(screen.getByTestId('tile-code-problems').textContent).toContain('Runs, and everything fits');
    fireEvent.click(screen.getByTestId('tile-code-keep'));
    expect(onKeep).toHaveBeenCalledWith('export function draw() { return 2; }');
  });

  it('says what is wrong with the line it is on, and will not keep a program that does not run', async () => {
    engine.draw.mockResolvedValue({ problems: [{ kind: 'error', message: 'SyntaxError: unexpected token', line: 2 }] });
    render(<ProgramCodeDialog open onOpenChange={() => undefined} tile={tile} accessories={[]} onKeep={vi.fn()} />);
    await type('export function draw( {');
    expect(screen.getByTestId('tile-code-problems').textContent).toContain('Line 2: SyntaxError: unexpected token');
    expect(screen.getByTestId('tile-code-keep')).toHaveProperty('disabled', true);
  });

  it('keeps a program that runs but was warned, and shows the warning', async () => {
    engine.draw.mockResolvedValue({ ...GOOD, problems: [{ kind: 'does_not_fit', message: 'Does not fit in the tile: "x".' }] });
    render(<ProgramCodeDialog open onOpenChange={() => undefined} tile={tile} accessories={[]} onKeep={vi.fn()} />);
    await type('export function draw() { return 3; }');
    expect(screen.getByTestId('tile-code-problems').textContent).toContain('Does not fit in the tile');
    expect(screen.getByTestId('tile-code-keep')).toHaveProperty('disabled', false);
  });

  it('will not keep an empty program', async () => {
    render(<ProgramCodeDialog open onOpenChange={() => undefined} tile={tile} accessories={[]} onKeep={vi.fn()} />);
    await type('   ');
    expect(screen.getByTestId('tile-code-keep')).toHaveProperty('disabled', true);
  });

  it('is read only, with nothing to keep, for someone who may only look', async () => {
    render(<ProgramCodeDialog open onOpenChange={() => undefined} tile={tile} accessories={[]} />);
    expect(screen.getByTestId('tile-code')).toHaveProperty('readOnly', true);
    expect(screen.queryByTestId('tile-code-keep')).toBeNull();
  });
});
