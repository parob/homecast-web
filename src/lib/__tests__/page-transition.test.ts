// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pageTransition } from '@/lib/page-transition';

type Doc = { startViewTransition?: unknown };
const settle = () => new Promise(r => setTimeout(r, 0));

describe('pageTransition', () => {
  afterEach(() => { delete (document as unknown as Doc).startViewTransition; delete document.documentElement.dataset.ahNav; vi.unstubAllGlobals(); });

  it('simply changes the page where the browser has no transitions', () => {
    const change = vi.fn();
    pageTransition(change, 'chip');
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('simply changes the page when motion is to be reduced', () => {
    const start = vi.fn();
    (document as unknown as Doc).startViewTransition = start;
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const change = vi.fn();
    pageTransition(change, 'chip');
    expect(change).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
  });

  it('says which way it is going for as long as the last transition runs', async () => {
    const finish: Array<() => void> = [];
    (document as unknown as Doc).startViewTransition = (run: () => void) => {
      run();
      return { ready: Promise.resolve(), finished: new Promise<void>(r => finish.push(r)) };
    };
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const change = vi.fn();
    pageTransition(change, 'chip');
    pageTransition(change, 'home');
    expect(change).toHaveBeenCalledTimes(2);
    finish[0](); await settle();
    expect(document.documentElement.dataset.ahNav).toBe('home');
    finish[1](); await settle();
    expect(document.documentElement.dataset.ahNav).toBeUndefined();
  });

  it('comes back to where the page it left had been scrolled to', async () => {
    const scroller = document.createElement('div');
    scroller.setAttribute('data-app-scroller', '');
    document.body.append(scroller);
    vi.stubGlobal('scrollTo', vi.fn());
    scroller.scrollTop = 640;
    pageTransition(() => { scroller.scrollTop = 0; }, 'push');
    expect(scroller.scrollTop).toBe(0);
    pageTransition(() => {}, 'pop');
    await settle(); await settle();
    expect(scroller.scrollTop).toBe(640);
    scroller.remove();
  });
});
