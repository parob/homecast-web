// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAppleMac } from '@/hooks/useAppleMac';

const pointer = (fine: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: fine, addEventListener: vi.fn(), removeEventListener: vi.fn() }));

describe('useAppleMac', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('is the Apple Home theme worked with a mouse, and nothing else', () => {
    pointer(true);
    expect(renderHook(() => useAppleMac('apple-home')).result.current).toBe(true);
    expect(renderHook(() => useAppleMac('homecast')).result.current).toBe(false);
    expect(renderHook(() => useAppleMac()).result.current).toBe(false);
    pointer(false);
    expect(renderHook(() => useAppleMac('apple-home')).result.current).toBe(false);
  });
});
