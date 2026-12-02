import { useEffect, useMemo, useRef, useState } from 'react';
import { sceneRoom } from '@/lib/scene-rooms';
import { useQuery, useMutation } from '@apollo/client/react';
import { AnimatedCollapse } from '@/components/ui/animated-collapse';
import { ChevronRight, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { isBuiltInScene, isHiddenBuiltInScene } from '@/lib/scenes';
import {
  hasStoredSceneStyle, resolveSceneStyle, withSceneStyle, type SceneStyle,
} from '@/lib/scene-style';
import { GET_SCENES } from '@/lib/graphql/queries';
import { EXECUTE_SCENE, DELETE_SCENE } from '@/lib/graphql/mutations';
import { useLayoutEdit } from '@/contexts/LayoutEditContext';
import { ViewOnlyHomeDialog } from '@/components/shared/ViewOnlyHomeDialog';
import { useRelayCannotEdit } from '@/hooks/useRelayCannotEdit';
import { translateHomeKitError } from '@/lib/homekit-errors';
import { DraggableGrid } from '@/components/shared/DraggableGrid';
import { SortableItem } from '@/components/shared/SortableItem';
import { DragHandleArea } from '@/components/shared/DragHandleArea';
import {
  isSummarySectionVisible, isHomeActionVisible, isSceneVisible, withHomeActionExclusion,
  withSummarySectionVisibility, type HomeActionId, type HomeActionExclusions,
} from '@/lib/summary-sections';
import { homeCardKey, applyHomeCardOrder } from '@/lib/home-cards';
import {
  deriveHomeActions, homeActionMembers, isExpandableAction, HOME_ACTION_NAMES, HOME_ACTION_ORDER,
  type HomeAction,
} from '@/components/actions/catalog';
import { ActionCard } from '@/components/actions/ActionCard';
import { ActionGroupPanel } from '@/components/actions/ActionGroupPanel';
import { ActionConfirmDialog } from '@/components/actions/ActionConfirmDialog';
import { useHomeActionRunner } from '@/components/actions/useHomeActionRunner';
import type { RunHomeActionOverrides } from '@/components/actions/useRunHomeAction';
import type { HomeLayoutData } from '@/hooks/useEntityLayout';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import type { IconStyle } from '@/components/widgets/iconColors';
import { SceneFormDialog, type SceneAppearance } from './SceneFormDialog';
import { SceneCard, type SceneRunState } from './SceneCard';
import { SceneDetailsDialog, HomeActionDetailsDialog } from './SceneDetailsDialog';
import { AddSceneDialog, ScenesIntroCard } from './AddSceneDialog';
import {
  defaultSceneStyle, parseSceneActions, sceneActionsComplete, sceneMatch, sceneSummary,
  sceneWrites, snapshotActions, type SceneActionData,
} from './scene-state';
import type { HomeKitAccessory as GraphQLAccessory, HomeKitScene } from '@/lib/graphql/types';

/**
 * Scenes — one section holding two kinds of card.
 *
 * Homecast scenes (derived from the home's accessories) and Apple Home scenes
 * both mean "run something in this home", so they share a pill, a grid and an
 * ordering. Individual cards of either kind can be hidden. Homecast scenes also
 * have a per-home switch; Apple Home scenes do not — the user made those, so
 * they always show unless hidden one by one. A home's old `scenes` switch is
 * left in its blob and no longer read.
 */

/**
 * Scenes worth showing: older relays list unconfigured built-ins, and the user
 * can turn individual ones off.
 *
 * `showHidden` is what edit mode passes — you cannot bring back what you cannot
 * see, and the hidden ones carry their own Unhide button there.
 */
function visibleScenes(
  scenes: HomeKitScene[] | undefined,
  layout: HomeLayoutData | null | undefined,
  showHidden = false,
) {
  return (scenes ?? []).filter(s =>
    !isHiddenBuiltInScene(s) && (showHidden || isSceneVisible(layout, s.id)));
}

/**
 * Homecast's own shortcuts, same rule as `visibleScenes` above.
 *
 * This took a `showHidden` late: hiding one used to remove it from every
 * platform with no reveal anywhere, so Settings was the only route back even on
 * touch — where Edit Layout reveals hidden scenes, tiles and automations.
 */
function visibleActions(
  accessories: HomeKitAccessory[],
  layout: (HomeLayoutData & { actionExclusions?: HomeActionExclusions }) | null | undefined,
  showHidden = false,
) {
  if (!isSummarySectionVisible(layout, 'actions')) return [];
  return deriveHomeActions(accessories, layout?.actionExclusions)
    .filter(a => showHidden || isHomeActionVisible(layout, a.id));
}

export type Card =
  | { kind: 'action'; id: string; action: HomeAction; isHidden: boolean; roomId?: string | null }
  | { kind: 'scene'; id: string; scene: HomeKitScene; isHidden: boolean; roomId?: string | null };

export const cardKey = (c: Card) => homeCardKey(c.kind, c.id);

/**
 * The cards, in the user's order.
 *
 * Homecast's own lead before anything has been dragged: they are the same in
 * every home and the ones people reach for without looking.
 */
function useOrderedCards(
  scenes: HomeKitScene[],
  actions: HomeAction[],
  order: string[] | undefined,
  hiddenSceneIds: Set<string>,
  hiddenActionIds: Set<string>,
): Card[] {
  return useMemo(() => {
    const cards: Card[] = [
      ...actions.map(action => ({
        kind: 'action' as const, id: action.id, action, isHidden: hiddenActionIds.has(action.id),
      })),
      ...scenes.map(scene => ({
        kind: 'scene' as const, id: scene.id, scene, isHidden: hiddenSceneIds.has(scene.id),
      })),
    ];
    return applyHomeCardOrder(cards, order, cardKey);
  }, [scenes, actions, order, hiddenSceneIds, hiddenActionIds]);
}

/**
 * Compact bubble button for the sensor-summary row. Toggles the
 * ScenesSection content rendered elsewhere on the page.
 */
export function ScenesPill({ homeId, accessories, homeLayout, open, onToggle, isDarkBackground, hideAccessoryCounts }: {
  homeId: string;
  accessories: HomeKitAccessory[];
  homeLayout: HomeLayoutData | null | undefined;
  open: boolean;
  onToggle: () => void;
  isDarkBackground?: boolean;
  /** The "Show counts" display setting, inverted. Same toggle the sidebar obeys. */
  hideAccessoryCounts?: boolean;
}) {
  const { data } = useQuery<{ scenes: HomeKitScene[] }>(GET_SCENES, {
    variables: { homeId },
    skip: !homeId,
    fetchPolicy: 'cache-first',
    errorPolicy: 'ignore',
  });
  // Always render for a real home — hiding at zero made the section (and the
  // "Create scene" button inside it) unreachable, so a home with no scenes had no
  // way to create its first one.
  const count = visibleScenes(data?.scenes, homeLayout).length
    + visibleActions(accessories, homeLayout).length;
  if (!homeId) return null;

  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
        isDarkBackground
          ? (open ? 'bg-white/25 text-white' : 'bg-black/25 text-white/90 hover:bg-black/35')
          : (open ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground hover:bg-muted/80'),
      )}
    >
      <span>Scenes{!hideAccessoryCounts && count > 0 ? ` ${count}` : ''}</span>
      <ChevronRight className={cn('h-3 w-3 transition-transform', open && 'rotate-90')} />
    </button>
  );
}

type LayoutUpdater = (prev: HomeLayoutData | null) => HomeLayoutData;

interface ScenesSectionProps {
  homeId: string;
  /** The whole home's accessories — Homecast scenes are home-wide, like their subtitles. */
  accessories: HomeKitAccessory[];
  homeLayout: HomeLayoutData | null | undefined;
  compact?: boolean;
  isDarkBackground?: boolean;
  /** The Display setting the accessory tiles obey, so a lit scene is tinted like a lit lamp. */
  iconStyle?: IconStyle;
  /** Controlled expansion (pill in the summary row drives it). */
  open: boolean;
  isViewOnly?: boolean;
  /** Whether dragging is live here. Desktop always; touch only in Edit Layout. */
  dndEnabled?: boolean;
  onRunAction: (action: HomeAction, opts?: RunHomeActionOverrides) => Promise<void>;
  /**
   * Turn a Homecast scene off for this home, or back on. Writes the per-home
   * `hiddenActions` list. Absent where there is nothing to write to (a shared
   * home, a view-only member).
   */
  onToggleActionHidden?: (id: HomeActionId, visible: boolean) => void;
  /** Persist the card arrangement. Absent where the layout can't be written. */
  onReorderCards?: (order: string[]) => void;
  /** Turn one Apple Home scene off for this home, or back on. */
  onToggleSceneHidden?: (sceneId: string, visible: boolean) => void;
  /**
   * Reveal hidden cards without entering Edit Layout — the desktop "Show Hidden
   * Items". Edit mode reveals them on its own; this is the other half, and it
   * is what makes hiding reversible on a platform that never edits.
   */
  showHidden?: boolean;
  tile?: boolean;
  layoutEdit?: { editMode: boolean; touchMode: boolean };
  revealHidden?: boolean;
  rooms?: { id: string; name: string }[];
  onPlaceScene?: (sceneId: string, roomId: string | null | undefined) => void;
  /**
   * Write the home's layout. Everything new that a scene stores goes through
   * this one door — its icon and colour, what a Homecast scene leaves out,
   * whether the introduction has been dismissed — so that two facts changed by
   * one Save are one write. `updateLayout` computes from the layout it was
   * created with, and two calls in the same tick would each start from the
   * same copy and the second would undo the first.
   *
   * Absent where the layout cannot be written; none of those are then offered.
   */
  onUpdateLayout?: (updater: LayoutUpdater) => Promise<unknown>;
  /**
   * Move an accessory's value in this client's cache.
   *
   * Used after a scene runs. The relay cannot say what a scene changed —
   * HomeKit's `executeActionSet` returns success and nothing else, and it does
   * not fire the observer for a change the relay itself made — so without this
   * the tiles under a scene that had just run went on showing the old state
   * until something refreshed them. We do hold the scene's own list of writes,
   * and HomeKit reports failure if any of them fails, so on success the cache
   * is moved to what the scene says. Other clients learn on their next refresh.
   */
  updateCharacteristicInCache?: (accessoryId: string, characteristicType: string, value: unknown) => void;
}

/** 'automatic', 'home' or a room id — how a placement is spoken of in the UI. */
function placeOf(sceneRooms: Record<string, string | null> | undefined, sceneId: string): string {
  const key = Object.keys(sceneRooms ?? {}).find(id => id.toLowerCase() === sceneId.toLowerCase());
  if (key === undefined) return 'automatic';
  return sceneRooms![key] ?? 'home';
}

function withPlace(
  sceneRooms: Record<string, string | null> | undefined,
  sceneId: string,
  place: string,
): Record<string, string | null> {
  const next: Record<string, string | null> = {};
  for (const [id, value] of Object.entries(sceneRooms ?? {})) {
    if (id.toLowerCase() !== sceneId.toLowerCase()) next[id] = value;
  }
  if (place === 'home') next[sceneId] = null;
  else if (place !== 'automatic') next[sceneId] = place;
  return next;
}

export function useSceneCards({
  homeId, accessories, homeLayout, isDarkBackground, isViewOnly, iconStyle,
  onRunAction, onToggleActionHidden, onReorderCards, onToggleSceneHidden,
  showHidden, tile = false, rooms = [], onPlaceScene, layoutEdit, revealHidden,
  onUpdateLayout, updateCharacteristicInCache,
}: ScenesSectionProps) {
  /** What the last press of an Apple Home scene came to. One at a time, like the grid. */
  const [sceneRun, setSceneRun] = useState<{ id: string; state: SceneRunState } | null>(null);
  const [sceneElapsed, setSceneElapsed] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<HomeKitScene | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingScene, setEditingScene] = useState<HomeKitScene | null>(null);
  const [initialActions, setInitialActions] = useState<SceneActionData[] | undefined>(undefined);
  const [viewOnlyOpen, setViewOnlyOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [details, setDetails] = useState<
    { kind: 'scene'; id: string } | { kind: 'action'; id: HomeActionId } | null
  >(null);
  /**
   * The arrangement you just dragged, held until the saved one catches up.
   *
   * Not a nicety — it is what makes the drop animation land. `updateHomeLayout`
   * writes the Apollo cache optimistically, but the re-render that follows is
   * scheduled by Apollo's broadcast rather than batched with the drag-end
   * event. dnd-kit measures the dragged node the moment the drag ends, so it
   * still found it in its old slot: the card flew back to where it started and
   * only then slid across. Reordering in React state puts the card where it was
   * dropped in the same commit, and dnd-kit has nothing left to animate.
   *
   * The same trick the sidebar plays with `optimisticSidebarOrder`.
   */
  const [optimisticOrder, setOptimisticOrder] = useState<string[] | null>(null);

  // Creating a scene writes to the HomeKit database, so it needs edit access
  // the relay may not have. Checked up front — the form is long enough that
  // failing at Create meant losing every accessory and value the user had set.
  const relayCannotEdit = useRelayCannotEdit(homeId);

  const { data, refetch } = useQuery<{ scenes: HomeKitScene[] }>(GET_SCENES, {
    variables: { homeId },
    skip: !homeId,
    fetchPolicy: 'cache-first',
    errorPolicy: 'ignore',
  });
  const contextEdit = useLayoutEdit();
  const { editMode, touchMode } = layoutEdit ?? contextEdit;
  const [executeScene] = useMutation(EXECUTE_SCENE);
  const [deleteScene] = useMutation(DELETE_SCENE);

  // Callbacks that outlive the render that made them — a toast's Undo is
  // pressed seconds later, by which time the layout the old closure would have
  // written from is stale. Read through a ref so Undo undoes one thing rather
  // than winding the whole layout back.
  const latest = useRef({ onToggleSceneHidden, onToggleActionHidden });
  latest.current = { onToggleSceneHidden, onToggleActionHidden };

  // The same list, typed the way the scene helpers and the widgets read it.
  const graphAccessories = accessories as unknown as GraphQLAccessory[];
  const exclusions = homeLayout?.actionExclusions;

  // Editing reveals the hidden ones so they can be brought back, and so does
  // the desktop's Show Hidden Items; the rest of the time they are simply not
  // there. Both halves of the grid obey it — they are one grid to the user, and
  // a reveal that produced only half the hidden cards would be a puzzle.
  const reveal = revealHidden ?? (editMode || !!showHidden);
  const scenes = visibleScenes(data?.scenes, homeLayout, reveal);
  const actions = visibleActions(accessories, homeLayout, reveal);
  const hiddenSceneIds = useMemo(
    () => new Set(homeLayout?.visibility?.hiddenScenes ?? []),
    [homeLayout?.visibility?.hiddenScenes],
  );
  const hiddenActionIds = useMemo(
    () => new Set(homeLayout?.visibility?.hiddenActions ?? []),
    [homeLayout?.visibility?.hiddenActions],
  );
  const savedOrder = homeLayout?.sceneCardOrder;
  const cards = useOrderedCards(
    scenes, actions, optimisticOrder ?? savedOrder, hiddenSceneIds, hiddenActionIds,
  ).map(card => ({ ...card, roomId: card.kind === 'scene'
    ? sceneRoom(card.scene, accessories, rooms, homeLayout?.sceneRooms) : null }));

  // Let go once the saved order is the source of truth again.
  useEffect(() => { setOptimisticOrder(null); }, [savedOrder]);

  /**
   * How each Apple Home scene is drawn: its icon and colour, its one-line
   * summary, and whether the home is currently where it puts it.
   *
   * Over every scene the relay sent, not only the visible ones — the details
   * sheet and the Add sheet both draw scenes the grid is not showing.
   */
  const sceneStyles = homeLayout?.sceneStyles;
  const sceneViews = useMemo(() => {
    const views = new Map<string, { style: SceneStyle; fallback: SceneStyle; summary: string; active: boolean }>();
    for (const scene of data?.scenes ?? []) {
      const fallback = defaultSceneStyle(scene, graphAccessories);
      views.set(scene.id, {
        fallback,
        style: resolveSceneStyle(sceneStyles, scene.id, fallback),
        summary: sceneSummary(scene, graphAccessories),
        active: sceneMatch(scene, graphAccessories).active,
      });
    }
    return views;
  }, [data?.scenes, graphAccessories, sceneStyles]);

  const runner = useHomeActionRunner(onRunAction);

  // The seconds an Apple Home scene has been running, for its subtitle. Owned
  // by the run, like the Homecast runner's: cleared when the run ends or the
  // component goes.
  const runningSceneId = sceneRun?.state === 'running' ? sceneRun.id : null;
  useEffect(() => {
    if (!runningSceneId) { setSceneElapsed(null); return; }
    const startedAt = Date.now();
    setSceneElapsed(0);
    const timer = setInterval(() => setSceneElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [runningSceneId]);

  const canWriteLayout = !!onUpdateLayout && !isViewOnly;
  const writeLayout = (updater: LayoutUpdater, failure: string) => {
    void onUpdateLayout?.(updater)?.catch(() => toast.error(failure));
  };

  const closeDetails = () => setDetails(null);

  /**
   * Open one dialog as another closes.
   *
   * Two Radix dialogs swapping in the same tick fight over focus and the
   * body's pointer-events lock, and the loser leaves the page unclickable. Let
   * the first finish closing.
   */
  const after = (fn: () => void) => { window.setTimeout(fn, 160); };

  const openEditor = (scene: HomeKitScene) => {
    setInitialActions(undefined);
    setEditingScene(scene);
    setFormOpen(true);
  };

  const startNewScene = (seed?: SceneActionData[]) => {
    if (relayCannotEdit) { setViewOnlyOpen(true); return; }
    setEditingScene(null);
    setInitialActions(seed);
    setFormOpen(true);
  };

  const handleRun = async (scene: HomeKitScene) => {
    setSceneRun({ id: scene.id, state: 'running' });
    try {
      await executeScene({ variables: { sceneId: scene.id, homeId } });
      // See `updateCharacteristicInCache` on the props: the relay cannot tell
      // us what moved, so the scene's own list is applied here. Only when we
      // hold the whole list — a partial one would move some tiles and not
      // others and call the result the scene.
      const complete = sceneActionsComplete(scene);
      if (complete && updateCharacteristicInCache) {
        for (const write of sceneWrites(parseSceneActions(scene), graphAccessories)) {
          updateCharacteristicInCache(write.accessoryId, write.reportedCharacteristicType, write.value);
          if (write.characteristicType !== write.reportedCharacteristicType) {
            // Widgets look a value up under whichever name the bridge gave
            // them, so it is written under both. See useRunHomeAction.
            updateCharacteristicInCache(write.accessoryId, write.characteristicType, write.value);
          }
        }
      } else {
        // Nothing on the tile can show it worked, so say so.
        toast.success(`Ran "${scene.name}"`);
      }
      setSceneRun(current => (current?.id === scene.id ? null : current));
    } catch (e: unknown) {
      setSceneRun(current => (current?.id === scene.id ? { id: scene.id, state: 'failed' } : current));
      toast.error(`"${scene.name}" did not run`, { description: translateHomeKitError(e, 'scene') });
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await deleteScene({ variables: { sceneId: confirmDelete.id, homeId } });
      toast.success(`Deleted "${confirmDelete.name}"`);
      setConfirmDelete(null);
      refetch();
    } catch (e: any) {
      const message = String(e?.message ?? e);
      if (/UNKNOWN_METHOD|Unknown method/i.test(message)) {
        toast.error('Relay update required', {
          description: 'Managing scenes needs a newer version of the Homecast relay app.',
        });
      } else {
        toast.error('Could not delete scene', { description: translateHomeKitError(e, 'scene') });
      }
      setConfirmDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  /**
   * Hide or show one Apple Home scene, saying where it went.
   *
   * Hiding used to be silent, and a scene that vanished with no word of where
   * to find it again is how people conclude it was deleted. Undo is offered
   * because the commonest hide is a mis-tap on a badge 24px across.
   */
  const toggleSceneHidden = onToggleSceneHidden
    ? (scene: HomeKitScene, visible: boolean) => {
        onToggleSceneHidden(scene.id, visible);
        if (!visible) {
          toast(`${scene.name} hidden`, {
            description: 'Bring it back from Add a scene.',
            action: { label: 'Undo', onClick: () => latest.current.onToggleSceneHidden?.(scene.id, true) },
          });
        }
      }
    : undefined;

  const toggleActionHidden = onToggleActionHidden
    ? (id: HomeActionId, visible: boolean) => {
        onToggleActionHidden(id, visible);
        if (!visible) {
          toast(`${HOME_ACTION_NAMES[id]} hidden`, {
            description: 'Bring it back from Add a scene.',
            action: { label: 'Undo', onClick: () => latest.current.onToggleActionHidden?.(id, true) },
          });
        }
      }
    : undefined;

  /** Where a scene is shown. One write, or the caller's own if that is all there is. */
  const placeScene = (sceneId: string, place: string) => {
    if (onUpdateLayout) {
      writeLayout(prev => ({ ...prev, sceneRooms: withPlace(prev?.sceneRooms, sceneId, place) }),
        'Could not save scene location');
    } else {
      onPlaceScene?.(sceneId, place === 'automatic' ? undefined : place === 'home' ? null : place);
    }
  };
  const canPlace = !isViewOnly && (!!onUpdateLayout || !!onPlaceScene);

  /** Icon, colour and placement together — one Save, one write. */
  const saveAppearance = (sceneId: string, appearance: SceneAppearance) => {
    writeLayout(prev => ({
      ...prev,
      sceneStyles: withSceneStyle(prev?.sceneStyles, sceneId, appearance.style, appearance.fallback),
      sceneRooms: withPlace(prev?.sceneRooms, sceneId, appearance.place),
    }), 'Could not save how the scene looks');
  };

  /**
   * Run a scene that has not been saved.
   *
   * There is no scene id to execute — it may not exist yet — so the writes go
   * out the way a Homecast scene's do, as one synthetic single-step action.
   * That buys the failure reporting for free: which accessory did not answer,
   * and a retry for just that one.
   */
  const testScene = async (name: string, toRun: SceneActionData[]) => {
    const writes = sceneWrites(toRun, graphAccessories);
    if (writes.length === 0) {
      toast.error('Nothing to test', { description: 'None of these accessories can be set right now.' });
      return;
    }
    await onRunAction({
      id: 'scene-test' as HomeActionId,
      label: name,
      runningLabel: 'Running',
      subtitle: '',
      icon: 'power',
      serviceType: 'scene',
      targetCount: writes.length,
      turningOn: true,
      disabled: false,
      steps: [{ writes }],
    });
  };

  /** Why a scene's contents cannot be changed here, or undefined when they can. */
  const readOnlyReasonOf = (scene: HomeKitScene): string | undefined => {
    if (scene.automationName) {
      return `This scene belongs to the automation “${scene.automationName}”. Edit that automation to change what it sets.`;
    }
    if (isBuiltInScene(scene)) return 'This scene is built into Apple Home, so what it sets is changed in the Home app.';
    if (relayCannotEdit) return 'Homecast can view this home but not change it, so this scene cannot be edited here.';
    return undefined;
  };
  /** Whether the editor has anything to offer for this scene: its contents, or at least its look. */
  const canOpenEditor = (scene: HomeKitScene) =>
    !isViewOnly && (!readOnlyReasonOf(scene) || canWriteLayout);
  const canDelete = (scene: HomeKitScene) => !isViewOnly && !readOnlyReasonOf(scene);

  const renderCard = (card: Card) => card.kind === 'action' ? (
    <ActionCard
      action={card.action}
      tile={tile}
      homeId={homeId}
      iconStyle={iconStyle}
      isViewOnly={isViewOnly}
      editMode={editMode}
      touchMode={touchMode}
      running={runner.runningId === card.action.id}
      elapsed={runner.runningId === card.action.id ? runner.elapsed : null}
      runningTextOf={runner.runningTextOf}
      onPress={runner.press}
      onRun={runner.run}
      isHidden={card.isHidden}
      onToggleHidden={toggleActionHidden
        ? () => toggleActionHidden(card.action.id, card.isHidden)
        : undefined}
      onDetails={(action) => setDetails({ kind: 'action', id: action.id })}
      // Only the power scenes open into anything — see `isExpandableAction`.
      // Absent here is what makes a one-way card keep its press behaviour.
      renderPanel={isExpandableAction(card.action)
        ? ({ onDetails }) => (
            <ActionGroupPanel
              action={card.action}
              accessories={accessories}
              homeId={homeId}
              iconStyle={iconStyle}
              isViewOnly={isViewOnly}
              onRunAction={onRunAction}
              onToggle={runner.run}
              onDetails={onDetails}
            />
          )
        : undefined}
    />
  ) : (
    <SceneCard
      scene={card.scene}
      tile={tile}
      homeId={homeId}
      iconStyle={iconStyle}
      editMode={editMode}
      touchMode={touchMode}
      style={sceneViews.get(card.scene.id)?.style}
      summary={sceneViews.get(card.scene.id)?.summary}
      active={sceneViews.get(card.scene.id)?.active}
      runState={sceneRun?.id === card.scene.id ? sceneRun.state : 'idle'}
      elapsed={sceneRun?.id === card.scene.id ? sceneElapsed : null}
      isHidden={card.isHidden}
      onRun={handleRun}
      onDetails={(scene) => setDetails({ kind: 'scene', id: scene.id })}
      onEdit={canOpenEditor(card.scene) ? openEditor : undefined}
      onDelete={canDelete(card.scene) ? setConfirmDelete : undefined}
      placement={canPlace ? {
        value: placeOf(homeLayout?.sceneRooms, card.scene.id),
        rooms,
        onPlace: (value) => placeScene(card.scene.id, value),
      } : undefined}
      onToggleHidden={toggleSceneHidden}
    />
  );

  const itemIds = cards.map(cardKey);
  const openAddScene = () => setAddOpen(true);
  const reorder = (order: string[]) => { setOptimisticOrder(order); onReorderCards?.(order); };

  // ── What the sheets need ──────────────────────────────────────────────────

  const homecastEnabled = isSummarySectionVisible(homeLayout, 'actions');
  // Every Homecast scene this home could have, whether or not it is shown and
  // whatever has been left out of it: the catalogue lists what exists.
  const catalogueRows = HOME_ACTION_ORDER.map(id => ({
    id,
    members: homeActionMembers(id, accessories).length,
    shown: isHomeActionVisible(homeLayout, id),
  }));
  const availableCount = catalogueRows.filter(row => row.members > 0).length;
  const derivedActions = deriveHomeActions(accessories, exclusions);

  const detailScene = details?.kind === 'scene'
    ? (data?.scenes ?? []).find(s => s.id === details.id) ?? null : null;
  const detailSceneRoom = detailScene
    ? rooms.find(r => r.id === sceneRoom(detailScene, accessories, rooms, homeLayout?.sceneRooms))?.name ?? null
    : null;
  const detailActionId = details?.kind === 'action' ? details.id : null;
  const detailAction = detailActionId ? derivedActions.find(a => a.id === detailActionId) : undefined;

  const hiddenAppleScenes = (data?.scenes ?? [])
    .filter(s => !isHiddenBuiltInScene(s) && !isSceneVisible(homeLayout, s.id))
    .map(scene => ({ scene, style: sceneViews.get(scene.id)?.style ?? defaultSceneStyle(scene, graphAccessories) }));

  const snapshot = useMemo(() => snapshotActions(graphAccessories), [graphAccessories]);
  const snapshotCount = useMemo(() => new Set(snapshot.map(a => a.accessoryId)).size, [snapshot]);

  /**
   * The one-time introduction, for the home's Scenes shelf.
   *
   * Only to someone who can put it away, and only while there is something
   * for it to introduce. It stays where it is while arranging, with its
   * buttons switched off: Edit Layout begins on the press that starts a drag,
   * and a card at the top of the page leaving at that moment moves every drop
   * target beneath the finger by its own height.
   */
  const intro = canWriteLayout && homecastEnabled && availableCount > 0
    && !homeLayout?.scenesIntroDismissed
    ? (
        <ScenesIntroCard
          count={availableCount}
          isDarkBackground={isDarkBackground}
          inert={editMode}
          onChoose={openAddScene}
          onDismiss={() => writeLayout(prev => ({ ...prev, scenesIntroDismissed: true }), 'Could not save that')}
        />
      )
    : null;

  const dialogs = (<>
      <ActionConfirmDialog
        action={runner.confirming}
        onCancel={() => runner.setConfirming(null)}
        onConfirm={(action) => { runner.setConfirming(null); runner.run(action); }}
      />

      {viewOnlyOpen && (
        <ViewOnlyHomeDialog open onOpenChange={setViewOnlyOpen} homeId={homeId} subject="scene" />
      )}

      <AddSceneDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        canCreate={!isViewOnly}
        onNewScene={() => { setAddOpen(false); after(() => startNewScene()); }}
        onFromNow={() => { setAddOpen(false); after(() => startNewScene(snapshot)); }}
        snapshotCount={snapshotCount}
        rows={catalogueRows}
        homecastEnabled={homecastEnabled}
        canWrite={!!onToggleActionHidden}
        onToggleAction={(id, visible) => onToggleActionHidden?.(id, visible)}
        onEnableHomecast={canWriteLayout ? () => writeLayout(prev => ({
          ...prev,
          visibility: {
            ...prev?.visibility,
            hiddenSummarySections: withSummarySectionVisibility(prev?.visibility?.hiddenSummarySections, 'actions', true),
          },
        }), 'Could not save that') : undefined}
        onOpenAction={(id) => { setAddOpen(false); after(() => setDetails({ kind: 'action', id })); }}
        hiddenScenes={hiddenAppleScenes}
        onShowScene={onToggleSceneHidden ? (sceneId) => onToggleSceneHidden(sceneId, true) : undefined}
      />

      <SceneDetailsDialog
        open={!!detailScene}
        onOpenChange={(next) => { if (!next) closeDetails(); }}
        scene={detailScene}
        homeId={homeId}
        accessories={graphAccessories}
        style={(detailScene && sceneViews.get(detailScene.id)?.style) || defaultSceneStyle(detailScene, graphAccessories)}
        roomName={detailSceneRoom}
        runState={detailScene && sceneRun?.id === detailScene.id ? sceneRun.state : 'idle'}
        onRun={handleRun}
        onEdit={detailScene && canOpenEditor(detailScene)
          ? (scene) => { closeDetails(); after(() => openEditor(scene)); }
          : undefined}
        editLabel={detailScene && readOnlyReasonOf(detailScene) ? 'Icon and place' : 'Edit'}
        readOnlyReason={detailScene ? readOnlyReasonOf(detailScene) : undefined}
        isHidden={!!detailScene && hiddenSceneIds.has(detailScene.id)}
        onToggleHidden={toggleSceneHidden
          ? (scene, visible) => { toggleSceneHidden(scene, visible); if (!visible) closeDetails(); }
          : undefined}
      />

      <HomeActionDetailsDialog
        open={!!detailActionId}
        onOpenChange={(next) => { if (!next) closeDetails(); }}
        actionId={detailActionId}
        action={detailAction}
        members={detailActionId ? homeActionMembers(detailActionId, accessories, exclusions) : []}
        homeId={homeId}
        isViewOnly={isViewOnly}
        running={!!detailActionId && runner.runningId === detailActionId}
        runningText={detailAction ? runner.runningTextOf(detailAction) : undefined}
        onPress={runner.press}
        onRun={runner.run}
        onSetIncluded={canWriteLayout && detailActionId
          ? (accessoryId, included) => writeLayout(prev => ({
              ...prev,
              actionExclusions: withHomeActionExclusion(prev?.actionExclusions, detailActionId, accessoryId, included),
            }), 'Could not save that')
          : undefined}
        isHidden={!!detailActionId && hiddenActionIds.has(detailActionId)}
        onToggleHidden={toggleActionHidden && detailActionId
          ? () => {
              const hidden = hiddenActionIds.has(detailActionId);
              toggleActionHidden(detailActionId, hidden);
              if (!hidden) closeDetails();
            }
          : undefined}
      />

      <SceneFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        homeId={homeId}
        scene={editingScene}
        initialActions={initialActions}
        rooms={rooms}
        pickedStyle={editingScene && hasStoredSceneStyle(sceneStyles, editingScene.id)
          ? sceneViews.get(editingScene.id)?.style ?? null
          : null}
        place={editingScene ? placeOf(homeLayout?.sceneRooms, editingScene.id) : 'automatic'}
        onSaveAppearance={canWriteLayout ? saveAppearance : undefined}
        onTest={isViewOnly ? undefined : testScene}
        onSaved={() => refetch()}
        onDelete={() => { setFormOpen(false); setConfirmDelete(editingScene); }}
      />

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{confirmDelete?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the scene from Apple Home. It cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); handleDelete(); }} disabled={deleting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
  </>);
  return {
    cards, itemIds, renderCard, dialogs, reorder, editMode, touchMode,
    /** Opens Add a scene — where both kinds of scene now come from. */
    openAddScene,
    /** Kept under its old name for callers that "create a scene": it is the same door. */
    createScene: openAddScene,
    intro,
  };
}

export function ScenesSection(props: ScenesSectionProps) {
  const { compact, isDarkBackground, open, dndEnabled = true, onReorderCards } = props;
  const { cards, itemIds, renderCard, dialogs, openAddScene, reorder, editMode, touchMode, intro } = useSceneCards(props);
  return (<>
      <AnimatedCollapse open={open}>
        <div className={compact ? 'mb-3' : 'mb-6'}>
          {intro}
          <DraggableGrid
            itemIds={itemIds}
            onReorder={reorder}
            enabled={dndEnabled && !!onReorderCards}
            touchMode={touchMode}
            renderDragOverlay={(activeId) => {
              const card = cards.find(c => cardKey(c) === activeId);
              return card ? <div className="w-full opacity-90">{renderCard(card)}</div> : null;
            }}
          >
            <div className={
              compact
                ? 'grid items-start gap-2 grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]'
                : 'grid items-start gap-3 grid-cols-[repeat(auto-fill,minmax(240px,1fr))]'
            }>
              {cards.map(card => (
                <SortableItem key={cardKey(card)} id={cardKey(card)} disabled={!dndEnabled || !onReorderCards}>
                  <DragHandleArea>{renderCard(card)}</DragHandleArea>
                </SortableItem>
              ))}
              {!editMode && <AddSceneTile isDarkBackground={isDarkBackground} onPress={openAddScene} quiet={cards.length > 0} />}
            </div>
          </DraggableGrid>
        </div>
      </AnimatedCollapse>

    {dialogs}
  </>);
}

/**
 * The dashed tile that starts a scene.
 *
 * With scenes beside it, it is a quiet "+ Add a scene". With none, it is all
 * the shelf has, so it says what a scene is — the sentence that used to sit
 * above an empty grid as a line of grey text.
 */
export function AddSceneTile({ isDarkBackground, onPress, quiet }: {
  isDarkBackground?: boolean;
  onPress: () => void;
  quiet?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      data-testid="add-scene"
      className={cn(
        'flex items-center gap-2.5 rounded-2xl border-2 border-dashed p-3 text-left transition-colors',
        quiet && 'justify-center',
        isDarkBackground
          ? 'border-white/25 text-white/80 hover:border-white/40 hover:text-white'
          : 'border-muted-foreground/25 text-muted-foreground hover:border-muted-foreground/40 hover:text-foreground',
      )}
    >
      <Plus className="h-4 w-4 shrink-0" />
      <span className="min-w-0">
        <span className="block text-xs font-medium">Add a scene</span>
        {!quiet && <span className="block text-[10px] leading-snug opacity-80">Set several accessories with one tap</span>}
      </span>
    </button>
  );
}
