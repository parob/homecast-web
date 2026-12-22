// @vitest-environment jsdom
import { Component, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (message: string) => toastError(message) } }));

import { lazyDialog } from '../lazy-dialog';
import { isFetchingQuietly } from '../stale-bundle';

type Props = { open: boolean; onOpenChange: (open: boolean) => void };
const opens: boolean[] = [];
const Settings = ({ open }: Props) => { opens.push(open); return open ? <p>Settings</p> : null; };

class Caught extends Component<{ children: ReactNode }, { message: string }> {
  state = { message: '' };
  static getDerivedStateFromError(error: Error) { return { message: error.message }; }
  render() { return this.state.message ? <p>caught: {this.state.message}</p> : this.props.children; }
}

const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

afterEach(() => { cleanup(); vi.restoreAllMocks(); toastError.mockClear(); opens.length = 0; });

describe('a dialog fetched when it is wanted', () => {
  it('fetches nothing until it is opened, then once', async () => {
    const load = vi.fn(async () => Settings);
    const Dialog = lazyDialog(load);
    const { rerender } = render(<Dialog open={false} onOpenChange={() => {}} />);
    await settle();
    expect(load).not.toHaveBeenCalled();
    rerender(<Dialog open onOpenChange={() => {}} />);
    await settle();
    expect(screen.getByText('Settings')).toBeTruthy();
    // Mounted closed, then opened, as when it came with the page.
    expect(opens[0]).toBe(false);
    rerender(<Dialog open={false} onOpenChange={() => {}} />);
    rerender(<Dialog open onOpenChange={() => {}} />);
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('with no network, says so, closes, and can be tried again', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const load = vi.fn<() => Promise<typeof Settings>>().mockRejectedValueOnce(new Error('gone')).mockResolvedValue(Settings);
    const Dialog = lazyDialog(load);
    const onOpenChange = vi.fn();
    const { rerender } = render(<Dialog open onOpenChange={onOpenChange} />);
    await settle();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(toastError).toHaveBeenCalledTimes(1);
    online.mockReturnValue(true);
    rerender(<Dialog open={false} onOpenChange={onOpenChange} />);
    rerender(<Dialog open onOpenChange={onOpenChange} />);
    await settle();
    expect(screen.getByText('Settings')).toBeTruthy();
  });

  it('with a network, hands a missing chunk to the error screen that reloads', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Dialog = lazyDialog<Props>(async () => { throw new Error('Failed to fetch dynamically imported module'); });
    render(<Caught><Dialog open onOpenChange={() => {}} /></Caught>);
    await settle();
    expect(screen.getByText(/^caught: Failed to fetch/)).toBeTruthy();
  });

  it('a preload that fails is quiet, and opening it asks again', async () => {
    const quiet: boolean[] = [];
    const load = vi.fn(async (): Promise<typeof Settings> => {
      quiet.push(isFetchingQuietly());
      if (quiet.length === 1) throw new Error('gone');
      return Settings;
    });
    const Dialog = lazyDialog(load);
    await Dialog.preload();
    render(<Dialog open onOpenChange={() => {}} />);
    await settle();
    expect(screen.getByText('Settings')).toBeTruthy();
    expect(quiet).toEqual([true, false]);
    expect(toastError).not.toHaveBeenCalled();
  });
});
