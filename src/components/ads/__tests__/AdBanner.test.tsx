// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

type AdWindow = Window & { adsbygoogle?: { push: (request: object) => void } };
const tags = () => document.head.querySelectorAll<HTMLScriptElement>('script[src*="googlesyndication"]');
let AdBanner: typeof import('../AdBanner').AdBanner;

beforeEach(async () => { vi.resetModules(); ({ AdBanner } = await import('../AdBanner')); });
afterEach(() => { cleanup(); tags().forEach((tag) => tag.remove()); delete (window as AdWindow).adsbygoogle; });

describe('the advert at the foot of the dashboard', () => {
  it('fetches the script when shown, and asks for one advert once it is here', async () => {
    expect(tags()).toHaveLength(0);
    render(<AdBanner onUpgrade={() => {}} />);
    expect(tags()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Dismiss ad' })).toBeNull();
    const push = vi.fn(() => expect(document.querySelector('ins.adsbygoogle')).toBeTruthy());
    (window as AdWindow).adsbygoogle = { push };
    await act(async () => { fireEvent.load(tags()[0]); });
    expect(push).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Dismiss ad' })).toBeTruthy();
  });

  it('leaves no empty bar when the script is blocked', async () => {
    const { container } = render(<AdBanner onUpgrade={() => {}} />);
    await act(async () => { fireEvent.error(tags()[0]); });
    expect(container.innerHTML).toBe('');
  });
});
