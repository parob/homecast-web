// @vitest-environment jsdom
//
// A button in the Scenes row, while editing. On a phone it is about 176px wide,
// and "Hide" and "Pin" together covered its name — "Close all blinds" read as
// "Clos[Hide][Pin]". So a scene button carries the one word only Edit offers,
// Hide, and its name stops short of it. Pin is in the scene's details sheet.
// The room is sized to the word in rem: see SceneTile's `badgeRoom`.
//
// A scene *tile* (a grid of accessory tiles) is unchanged: its badges sit in
// the corner the play button leaves empty, and it keeps Pin.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { SceneCard } from '../SceneCard';
import { ActionCard } from '@/components/actions/ActionCard';
import { PinnedTabsProvider } from '@/contexts/PinnedTabsContext';
import type { HomeKitScene } from '@/lib/graphql/types';
import type { HomeAction } from '@/components/actions/catalog';

if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

afterEach(cleanup);

const HOME_ID = 'HOME-1';
const SCENE = { id: 'scene-1', name: 'Close all blinds', actionCount: 2, __typename: 'HomeKitScene' } as unknown as HomeKitScene;
const ACTION = {
  id: 'lock_up', label: 'Lock up', subtitle: '2 locks', icon: 'lock', serviceType: 'lock',
} as unknown as HomeAction;

// Pinning on offer, as it is on a phone.
const PINNING = { enabled: true, isPinned: () => false, isFull: false, toggle: () => {} };

function scene(pill: boolean) {
  return render(
    <PinnedTabsProvider value={PINNING}>
      <SceneCard scene={SCENE} homeId={HOME_ID} pill={pill} tile={!pill} editMode touchMode
        onRun={vi.fn()} onToggleHidden={vi.fn()} />
    </PinnedTabsProvider>,
  );
}

function action(pill: boolean) {
  return render(
    <PinnedTabsProvider value={PINNING}>
      <ActionCard action={ACTION} homeId={HOME_ID} pill={pill} tile={!pill} editMode touchMode
        running={false} elapsed={null} runningTextOf={() => 'Running'}
        onPress={vi.fn()} onRun={vi.fn()} onToggleHidden={vi.fn()} />
    </PinnedTabsProvider>,
  );
}

const nameRow = (title: string) => screen.getByRole('heading', { name: title }).parentElement!.parentElement!;

describe.each([
  ['an Apple Home scene', scene, 'Close all blinds'],
  ['a Homecast scene', action, 'Lock up'],
])('%s in the Scenes row, editing', (_kind, mount, title) => {
  it('offers Hide and not Pin', () => {
    mount(true);
    // A Homecast scene's badge is named from the catalog, not its live label.
    expect(screen.getByRole('button', { name: /^Hide / })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pin to Tab Bar' })).toBeNull();
  });

  it('keeps its name clear of the badge', () => {
    mount(true);
    expect(nameRow(title).className).toContain('pr-[3.25rem]');
  });

  it('as a tile, keeps Pin and needs no room', () => {
    mount(false);
    expect(screen.getByRole('button', { name: 'Pin to Tab Bar' })).toBeTruthy();
    expect(nameRow(title).className).not.toMatch(/pr-\[/);
  });
});
