import { useTransitsVersion } from '@/hooks/useTransit';
import { useMemo, useState } from 'react';
import { useQuery, useMutation } from '@apollo/client/react';
import { toast } from 'sonner';
import { GET_ACCESSORIES, GET_SCENES } from '@/lib/graphql/queries';
import { EXECUTE_SCENE } from '@/lib/graphql/mutations';
import { SceneCard, type SceneRunState } from '@/components/scenes/SceneCard';
import { defaultSceneStyle, sceneMatch, sceneSummary } from '@/components/scenes/scene-state';
import { resolveSceneStyle } from '@/lib/scene-style';
import { useHomeLayout } from '@/hooks/useEntityLayout';
import { ActionCard } from '@/components/actions/ActionCard';
import { useHomeActionRunner } from '@/components/actions/useHomeActionRunner';
import type { HomeAction } from '@/components/actions/catalog';
import type { RunHomeActionOverrides } from '@/components/actions/useRunHomeAction';
import type { HomeKitAccessory, HomeKitScene } from '@/lib/graphql/types';
import { useBackgroundContext } from '@/contexts/BackgroundContext';

/**
 * A pinned scene or shortcut, opened from the tab bar as a card.
 *
 * Both used to fire the moment you touched the chip, which made the two most
 * consequential things you can pin — "Everything off", "Lock up" — the two
 * easiest to set off by accident, from a row of small targets along the bottom
 * edge of a phone. They open like an accessory now, and the card is what runs
 * them: the same card the home screen shows, so it behaves the same way and
 * carries the same confirmation.
 *
 * Components rather than a branch inside `renderPinnedControl`, because each
 * needs hooks of its own — a scene has to fetch itself, and a shortcut needs a
 * runner to track its progress.
 */

export function PinnedActionCard({ action, homeId, isViewOnly, onRunAction }: {
  action: HomeAction;
  homeId: string;
  isViewOnly?: boolean;
  onRunAction: (action: HomeAction, opts?: RunHomeActionOverrides) => Promise<void>;
}) {
  const { isDarkBackground } = useBackgroundContext();
  const runner = useHomeActionRunner(onRunAction);
  return (
    <ActionCard
      action={action}
      homeId={homeId}
      isDarkBackground={isDarkBackground}
      isViewOnly={isViewOnly}
      // The panel is not the layout, so it never wiggles; and it is reached by
      // touch, which is what decides whether a two-way action offers both
      // directions up front. `touchMode` also means no context menu — right,
      // here: this card is inside the tab bar's own panel, so it is already
      // pinned by definition, and unpinning is the bar's ⊗ badge.
      editMode={false}
      touchMode
      running={runner.runningId === action.id}
      elapsed={runner.runningId === action.id ? runner.elapsed : null}
      runningTextOf={runner.runningTextOf}
      onPress={runner.press}
      onRun={runner.run}
    />
  );
}

export function PinnedSceneCard({ sceneId, homeId, name }: {
  sceneId: string;
  homeId: string;
  name: string;
}) {
  const [runState, setRunState] = useState<SceneRunState>('idle');
  const [executeScene] = useMutation(EXECUTE_SCENE);
  const { data } = useQuery<{ scenes: HomeKitScene[] }>(GET_SCENES, {
    variables: { homeId },
    skip: !homeId,
    fetchPolicy: 'cache-first',
    errorPolicy: 'ignore',
  });
  // The same two things the home screen draws a scene from — its accessories
  // and the home's layout — both read from cache, so a pinned scene wears the
  // icon it was given and lights up when the home matches it, without a fetch
  // of its own.
  const { data: accessoryData } = useQuery<{ accessories: HomeKitAccessory[] }>(GET_ACCESSORIES, {
    variables: { homeId },
    skip: !homeId,
    fetchPolicy: 'cache-first',
    errorPolicy: 'ignore',
  });
  const { layout } = useHomeLayout(homeId);

  const scene: HomeKitScene =
    data?.scenes?.find(s => s.id === sceneId) ?? { id: sceneId, name, actionCount: 0 };
  const accessories = accessoryData?.accessories;
  const transits = useTransitsVersion();
  const view = useMemo(() => {
    const list = accessories ?? [];
    return {
      style: resolveSceneStyle(layout?.sceneStyles, scene.id, defaultSceneStyle(scene, list)),
      summary: sceneSummary(scene, list),
      ...(({ active, arriving }) => ({ active, arriving }))(sceneMatch(scene, list)),
    };
    // transits: see useSceneCards — a move changes the answer, not the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, accessories, layout?.sceneStyles, transits]);

  const run = async () => {
    setRunState('running');
    try {
      await executeScene({ variables: { sceneId, homeId } });
      setRunState('idle');
      // A pinned tab has no cache writer to move the tiles with, so the tile
      // cannot show that it worked. Say so.
      toast.success(`Ran "${scene.name}"`);
    } catch (e: unknown) {
      setRunState('failed');
      toast.error(`"${scene.name}" did not run`, { description: String((e as Error)?.message ?? e) });
    }
  };

  return (
    <SceneCard
      scene={scene}
      homeId={homeId}
      editMode={false}
      // No menu and no details: a pinned tab has nowhere to open a sheet
      // from, so the whole row runs it, as the play button beside it does.
      touchMode
      style={view.style}
      summary={view.summary}
      active={view.active}
      arriving={view.arriving}
      runState={runState}
      onRun={run}
    />
  );
}
