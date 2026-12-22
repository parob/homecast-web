// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppleSettingsSheet } from '@/components/widgets/AppleSettingsSheet';
import { AppleCameraView } from '@/components/widgets/AppleCameraView';
import { AppleToggle } from '@/components/widgets/shared/AppleToggle';
import { colourToField, fieldToColour, miredCss, sameColour } from '@/components/widgets/shared/appleColour';
import { HomeAccessoriesProvider } from '@/contexts/HomeAccessoriesContext';
import type { HomeKitAccessory } from '@/lib/graphql/types';

window.matchMedia ??= ((media: string) => ({
  media, matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
})) as unknown as typeof window.matchMedia;

afterEach(cleanup);

describe('the light colours', () => {
  it('finds a colour in the field where it was put', () => {
    for (const colour of [{ h: 30, s: 58 }, { h: 253, s: 64 }, { h: 0, s: 100 }]) {
      const { dx, dy } = colourToField(colour, 120);
      expect(sameColour(fieldToColour(dx, dy, 120), colour)).toBe(true);
    }
  });
  it('is full colour from the edge of the wheel out', () => {
    expect(fieldToColour(300, 0, 120).s).toBe(100);
  });
  it('knows a colour that came back rounded, across red too', () => {
    expect(sameColour({ h: 359, s: 60 }, { h: 1, s: 62 })).toBe(true);
    expect(sameColour({ h: 30, s: 58 }, { h: 33, s: 43 })).toBe(false);
  });
  it('is warm at the high end of the mireds', () => {
    expect(miredCss(500, 140, 500)).toBe('rgb(243 172 101)');
    expect(miredCss(140, 140, 500)).toBe('rgb(230 240 255)');
  });
});

describe('the slab switch', () => {
  it('asks for the other state', () => {
    const onChange = vi.fn();
    const { rerender } = render(<AppleToggle label="Power" state="off" onChange={onChange} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Power' }));
    rerender(<AppleToggle label="Power" state="on" onChange={onChange} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Power' }));
    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });
});

describe('the settings sheet', () => {
  it('holds the room, the home view switch and what Homecast can do', () => {
    const onChange = vi.fn(); const share = vi.fn();
    render(<AppleSettingsSheet title="Lamp" room="Hall" home={{ shown: true, onChange }} actions={[{ key: 'share', icon: 'share', label: 'Share', onClick: share }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'More for Lamp' }));
    expect(screen.getByText('Hall')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Add to Home View' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(share).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Hall')).toBeNull();
  });
  it('is not offered with nothing to hold', () => {
    render(<AppleSettingsSheet title="Lamp" actions={[]} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the camera view', () => {
  const cam = (id: string, name: string, homeId = 'h', picture = true) => ({
    id, name, homeId, roomName: `${name} room`, isReachable: true, services: [], ...(picture && { camera: { snapshot: true, stream: false } }),
  }) as unknown as HomeKitAccessory;
  const show = (accessories: HomeKitAccessory[]) => render(
    <HomeAccessoriesProvider value={{ accessories, groups: [] }}>
      <AppleCameraView accessory={accessories[0]} actions={[]} note="Battery 80%" room={(c) => <p>Around {c.name}</p>} />
    </HomeAccessoriesProvider>,
  );
  it('moves to another of the home\'s cameras, and takes the room with it', () => {
    show([cam('a', 'Door'), cam('b', 'Garden'), cam('c', 'Elsewhere', 'other'), cam('d', 'Lamp', 'h', false)]);
    expect(screen.getByRole('group', { name: 'Cameras' }).querySelectorAll('button')).toHaveLength(2);
    expect(screen.getByText('Battery 80%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Garden' }));
    expect(screen.getByText('Around Garden')).toBeTruthy();
    expect(screen.queryByText('Battery 80%')).toBeNull();
  });
  it('offers no other cameras where there are none', () => {
    show([cam('a', 'Door')]);
    expect(screen.queryByRole('group', { name: 'Cameras' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'All cameras' })).toBeNull();
  });
});
