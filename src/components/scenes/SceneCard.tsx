import { cn } from '@/lib/utils';
import { Eye, EyeOff, Info, Pencil, Play, Trash2 } from 'lucide-react';
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel,
  ContextMenuRadioGroup, ContextMenuRadioItem, ContextMenuSeparator, ContextMenuSub,
  ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { PinTabMenuItem } from '@/components/shared/PinTabMenuItem';
import { TileEditActions, HiddenLabel } from '@/components/shared/EditActions';
import type { IconStyle } from '@/components/widgets/iconColors';
import { NEUTRAL_SCENE_STYLE, type SceneStyle } from '@/lib/scene-style';
import { runningSubtitle } from '@/components/actions/running-subtitle';
import type { HomeKitScene } from '@/lib/graphql/types';
import { SCENE_ICONS, sceneColors } from './scene-icons';
import { SceneTile } from './SceneTile';
import { SCENE_PRESS_RUNS } from './scene-press';

/** Where a scene is shown, and the choices for moving it. Presentation only. */
export interface ScenePlacement {
  /** 'automatic', 'home', or a room id. */
  value: string;
  rooms: { id: string; name: string }[];
  onPlace: (value: string) => void;
}

/** What the last press of a scene came to. */
export type SceneRunState = 'idle' | 'running' | 'failed';

/**
 * One Apple Home scene.
 *
 * **A press opens it; the play button runs it.** A press on the tile opens the
 * details sheet — what the scene sets, what is already there, and from there
 * Edit, Pin and Hide. Running it is the play button in the corner, which is
 * there only while a run is possible: not while it is running, and not while
 * the layout is being arranged.
 *
 * A pinned tab has no details to open (`onDetails` absent), so there the whole
 * row runs it too.
 *
 * The tile is never lit. "Lit" means something is on, and a scene is not a
 * thing that is on: while the home matches it (`active`, see scene-state.ts)
 * the subtitle says "In effect" and the tile stays dark, the same rule a
 * one-way Homecast scene follows (ActionCard). It used to light up, which made
 * a "Goodnight" the brightest tile in a dark house.
 */
export function SceneCard({
  scene, homeId, tile = false, pill = false, iconStyle, editMode, touchMode, style = NEUTRAL_SCENE_STYLE,
  summary, active = false, arriving = false, runState = 'idle', elapsed = null, isHidden,
  onRun, onDetails, onEdit, onDelete, placement, onToggleHidden,
}: {
  scene: HomeKitScene;
  tile?: boolean;
  /** A button in the home's Scenes row. See `SCENE_PRESS_RUNS`. */
  pill?: boolean;
  homeId?: string | null;
  iconStyle?: IconStyle;
  /** Kept for callers that still pass it; the glass reads the wallpaper itself now. */
  isDarkBackground?: boolean;
  editMode: boolean;
  /** Touch device: no context menu, because long press means lift. */
  touchMode?: boolean;
  style?: SceneStyle;
  /** "3 lights, 1 blind". */
  summary?: string;
  /** The home is where this scene puts it. */
  active?: boolean;
  /**
   * Asked for and getting there: every accessory it names is at its value or
   * on its way to it (a blind still coming down). Not lit yet — nothing is "in
   * effect" until the home is there — but not idle either.
   */
  arriving?: boolean;
  runState?: SceneRunState;
  /** Whole seconds since the press, while running. */
  elapsed?: number | null;
  /** Turned off for this home. Only rendered at all while revealing. */
  isHidden?: boolean;
  onRun: (scene: HomeKitScene) => void;
  /** Absent ⇒ a press runs it instead: a pinned tab has nowhere to open a sheet from. */
  onDetails?: (scene: HomeKitScene) => void;
  /** Absent for a scene that cannot be changed, or where nothing can be. */
  onEdit?: (scene: HomeKitScene) => void;
  onDelete?: (scene: HomeKitScene) => void;
  placement?: ScenePlacement;
  /** Absent where the layout cannot be written (a shared home, a view-only member). */
  onToggleHidden?: (scene: HomeKitScene, visible: boolean) => void;
}) {
  const running = runState === 'running';
  // While it runs the subtitle carries what is happening instead of the state,
  // for the reason ActionCard's does: the state is mid-change and about to be
  // wrong. A failure stays up until the next press — the toast that explains
  // it is gone in seconds, and a tile that silently went back to "3 lights"
  // would look like it had worked.
  const subtitle = running
    ? runningSubtitle('Running', elapsed)
    : runState === 'failed'
      ? 'Did not run'
      : active ? 'In effect' : arriving ? 'On its way' : summary;

  // A button in the Scenes row runs on a press (`SCENE_PRESS_RUNS`).
  const pressRuns = pill && SCENE_PRESS_RUNS;
  const tileNode = (
    <SceneTile
      tile={tile}
      pill={pill}
      badgeRoom={pill && editMode}
      lit={false}
      iconStyle={iconStyle}
      colors={sceneColors(style.color)}
      Icon={SCENE_ICONS[style.icon]}
      pending={running}
      title={scene.name}
      subtitle={subtitle}
      subtitleLive={running}
      emphasis={runState === 'failed'}
      onPress={onDetails && !pressRuns ? () => onDetails(scene) : () => onRun(scene)}
      pressLabel={onDetails && !pressRuns ? `${scene.name} details` : `Run ${scene.name}`}
      // Editing bars the press for a reason about the gesture: Edit Layout
      // starts on the press that begins a drag, and a mis-grab must not open
      // anything. Running bars a press that would run it again — a scene has
      // no "stop" — but never one that only opens its details.
      inert={editMode || ((!onDetails || pressRuns) && running)}
      isHidden={isHidden}
      testId={`scene-${scene.id}`}
      onRun={!pressRuns && !editMode && !running ? () => onRun(scene) : undefined}
      runLabel={`Run ${scene.name}`}
    />
  );

  const tab = { type: 'scene' as const, id: scene.id, name: scene.name, homeId: homeId ?? undefined };

  // The same condition TileEditActions renders an "Unhide" badge under, kept in
  // one place so the pill below and the badge cannot both appear.
  const unhideOffered = editMode && !!onToggleHidden;

  // The wrapper is unconditional, and only the badges are behind `editMode`:
  // the mode flips *during* a drag, on the press that started it, and swapping
  // element trees at that moment would remount the node dnd-kit is tracking.
  const editable = (
    // Full height as a Scenes-row button, so a row of them is one height.
    <div className={cn('relative', pill && 'h-full')} data-scene-card>
      {tileNode}
      {/* The fallback only: it says what the Unhide badge would have said, for
          a card that has no badge — a shared home or a view-only member. See
          homecast-cloud#160. */}
      {isHidden && !unhideOffered && <HiddenLabel />}
      {/* Gated by `visible`, not by whether it renders: the badges stay put
          for the length of their exit animation. */}
      <TileEditActions
        visible={editMode}
        action={onToggleHidden
          ? { kind: 'hide', isHidden: !!isHidden, onToggle: () => onToggleHidden(scene, !!isHidden), name: scene.name }
          : null}
        // A button in the Scenes row has room for one word beside its name, and
        // Hide is the one only Edit offers. Pin is in the scene's details.
        tab={pill ? null : tab}
      />
    </div>
  );

  // Right-click only. On touch the long press that used to open this now lifts
  // the card into Edit Layout — see LayoutEditContext.
  if (editMode || touchMode) return editable;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{editable}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <ContextMenuLabel className="text-xs font-normal text-muted-foreground">
          {scene.name}
        </ContextMenuLabel>
        <ContextMenuSeparator />
        {/* Everything the tile and the sheet can do, in one place, so a
            desktop reaches Edit, placement and Delete without opening the
            sheet first. */}
        <ContextMenuItem onClick={() => onRun(scene)} disabled={running}>
          <Play className="mr-2 h-4 w-4" />
          Run
        </ContextMenuItem>
        {onDetails && (
          <ContextMenuItem onClick={() => onDetails(scene)}>
            <Info className="mr-2 h-4 w-4" />
            Show Details
          </ContextMenuItem>
        )}
        {onEdit && (
          <ContextMenuItem onClick={() => onEdit(scene)}>
            <Pencil className="mr-2 h-4 w-4" />
            Edit Scene…
          </ContextMenuItem>
        )}
        {placement && (
          <ContextMenuSub>
            <ContextMenuSubTrigger inset>Show In</ContextMenuSubTrigger>
            <ContextMenuSubContent className="max-h-80 w-52 overflow-y-auto">
              <ContextMenuRadioGroup value={placement.value} onValueChange={placement.onPlace}>
                <ContextMenuRadioItem value="automatic">Automatic</ContextMenuRadioItem>
                <ContextMenuRadioItem value="home">Scenes (home)</ContextMenuRadioItem>
                {placement.rooms.map(room => (
                  <ContextMenuRadioItem key={room.id} value={room.id}>{room.name}</ContextMenuRadioItem>
                ))}
              </ContextMenuRadioGroup>
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        <ContextMenuSeparator />
        <PinTabMenuItem tab={tab} />
        {/* Both directions, because a desktop has no Edit Layout to hide or
            unhide from. Unhide is reachable because Show Hidden Items puts the
            card back on screen to be right-clicked. */}
        {onToggleHidden && (
          <ContextMenuItem onClick={() => onToggleHidden(scene, !!isHidden)}>
            {isHidden ? <Eye className="mr-2 h-4 w-4" /> : <EyeOff className="mr-2 h-4 w-4" />}
            {isHidden ? 'Unhide Scene' : 'Hide Scene'}
          </ContextMenuItem>
        )}
        {onDelete && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onClick={() => onDelete(scene)} className="text-destructive focus:text-destructive">
              <Trash2 className="mr-2 h-4 w-4" />
              Delete Scene…
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
