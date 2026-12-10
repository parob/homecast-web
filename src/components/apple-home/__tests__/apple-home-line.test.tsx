// @vitest-environment jsdom
//
// The one line a home says about Apple Home (choice D): nothing while it
// works, nothing for an absence that has only just begun, one line once it
// has lasted, and a way to see why.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AppleHomeInfo } from '@/lib/apple-home/types';
import { AppleHomeLine } from '../AppleHomeLine';

afterEach(cleanup);

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const info = (over: Partial<AppleHomeInfo>): AppleHomeInfo => ({ available: true, state: 'connected', canManage: true, events: [], ...over });

describe('AppleHomeLine', () => {
  it('says nothing while all is well', () => {
    const { container } = render(<AppleHomeLine info={info({})} />);
    expect(container.innerHTML).toBe('');
  });

  it('says nothing for the second a hub drops when what is shown changes', () => {
    const { container } = render(<AppleHomeLine info={info({ state: 'disconnected', since: ago(2_000) })} />);
    expect(container.innerHTML).toBe('');
  });

  it('says so, with what to do, once it has been five minutes', () => {
    const why = vi.fn();
    render(<AppleHomeLine info={info({ state: 'disconnected', since: ago(6 * 60_000) })} onWhy={why} />);
    const line = screen.getByRole('status');
    expect(line.textContent).toContain('Not showing in Apple Home');
    expect(line.textContent).toContain('Open Homecast at home to reconnect');
    fireEvent.click(screen.getByRole('button', { name: 'Why' }));
    expect(why).toHaveBeenCalledTimes(1);
  });
});
