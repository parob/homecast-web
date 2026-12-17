import { useEffect, useState } from 'react';
import { Eye, EyeOff, Info, Play } from 'lucide-react';
import { ExpandedOverlay } from '@/components/shared/ExpandedOverlay';
import { actionKey } from '@/lib/pending-writes';
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel,
  ContextMenuSeparator, ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { PinTabMenuItem } from '@/components/shared/PinTabMenuItem';
import { TileEditActions, HiddenLabel } from '@/components/shared/EditActions';
import { getIconColor, type IconStyle } from '@/components/widgets/iconColors';
import { PowerSegments } from '@/components/ui/power-segments';
import { SceneTile } from '@/components/scenes/SceneTile';
import { SCENE_PRESS_RUNS } from '@/components/scenes/scene-press';
import { HOME_ACTION_NAMES, type HomeAction } from './catalog';
import { ACTION_ICONS } from './icons';
import { runningSubtitle } from './running-subtitle';
import { homeActionCountShort } from './catalogue-copy';
import { cn } from '@/lib/utils';

/**
 * One Homecast scene.
 *
 * Drawn with the same tile an Apple Home scene uses (`SceneTile`), and it obeys
 * the same rule: the tile explains, the button in its corner acts. A one-way
 * scene — Lock up, Everything off — opens its details from the tile and runs
 * from the play button. A two-way one — All lights — carries a switch instead,
 * and its tile opens the group's controls, exactly as a group tile's does; its
 * details are the About pill at the foot of that panel.
 *
 * State is shown the way an accessory shows it: lit means something is on. A
 * two-way scene is lit while anything in it is on. A one-way scene never is —
 * with nothing left to do it stays a full-strength dark tile and its subtitle
 * says so ("All off", "All locked"). It used to light up, which put the
 * brightest tile on the page on "Everything off" because nothing was on
 * (Rob, 2026-12-03). Before that it was drawn at half strength, as though it
 * were broken; that is not coming back either.
 */
export function ActionCard({
  action, homeId, iconStyle, isViewOnly, editMode, touchMode,
  running, elapsed, runningTextOf, onPress, onRun, isHidden, onToggleHidden,
  renderPanel, onDetails, tile = false, pill = false,
}: {
  action: HomeAction;
  tile?: boolean;
  /**
   * A button in the home's Scenes row — one-way scenes only; a two-way one is a
   * tile under Whole home. See `SCENE_PRESS_RUNS`.
   */
  pill?: boolean;
  homeId?: string | null;
  iconStyle?: IconStyle;
  /** Kept for callers that still pass it; the glass reads the wallpaper itself now. */
  isDarkBackground?: boolean;
  isViewOnly?: boolean;
  editMode: boolean;
  touchMode: boolean;
  running: boolean;
  /** Whole seconds since the press, or null when this card is not running. */
  elapsed: number | null;
  runningTextOf: (action: HomeAction) => string;
  onPress: (action: HomeAction) => void;
  onRun: (action: HomeAction, direction?: boolean) => void;
  /**
   * Hidden, and being shown anyway — Edit Layout on touch, Show Hidden Items on
   * a desktop. A hidden card that is not being revealed is never rendered at
   * all, so this is only ever true where there is a way to bring it back.
   */
  isHidden?: boolean;
  /** Flips this scene's visibility. Bound to the id by the caller. */
  onToggleHidden?: () => void;
  /**
   * The panel this card opens into, if it has one.
   *
   * A render prop rather than a node so the panel — a whole ServiceGroupWidget
   * over every member — is not built for every card on every render of the
   * grid, only for the one that is actually open. Absent ⇒ the card does not
   * expand, which is the case for every one-way scene.
   */
  renderPanel?: (panel: { onDetails?: () => void }) => React.ReactNode;
  /** Opens the details sheet: what this scene is, what it covers, Pin and Hide. */
  onDetails?: (action: HomeAction) => void;
}) {
  const Icon = ACTION_ICONS[action.icon];
  const colors = getIconColor(action.serviceType);
  // Whether it may run now. Nothing left to do, or no permission to do it, and
  // the card stays in place so the row doesn't reflow — it just offers no run.
  // Editing joins the reasons: a mis-grab on the way to a drag must not turn
  // the whole house off. `running` bars a one-way scene, which has no way to
  // express "actually, stop" — pressing Lock up twice is just two runs. A
  // two-way one stays live: its switch means something new.
  const inert = action.disabled || !!isViewOnly || editMode
    || (running && !action.toggle);
  // A two-way scene carries its own control, and the card must then stop being
  // one: leaving the press on the card too would run the catalog's chosen
  // direction from anywhere outside the switch, which is the guess the switch
  // exists to stop making.
  const toggle = editMode ? undefined : action.toggle;
  // Lit means something is on: for a switch, "any of them on", the same rule
  // a group tile follows. Read from the action itself, not from `toggle`,
  // which is withheld while editing and must not make the tile blink. A
  // one-way scene is never lit — see the note above.
  // A button in the Scenes row is never lit, whatever it is — the same as an
  // Apple Home scene's button beside it; a two-way one's switch says its state.
  const lit = !pill && !!action.toggle && action.toggle.state !== 'off';

  const [panelOpen, setPanelOpen] = useState(false);
  /**
   * The body opens the panel, and only on a two-way card.
   *
   * There is no conflict to resolve: on a card carrying a switch the body is
   * already inert — the switch owns the press, so that a click landing
   * anywhere else cannot run the catalog's chosen direction. Giving that dead
   * area the panel takes no behaviour away.
   *
   * `inert` covers the rest — editing (a mis-grab on the way to a drag must not
   * open anything), view-only, and a disabled card.
   */
  // A button in the Scenes row opens its details like every scene beside it;
  // only a full-size tile opens the group panel.
  const canExpand = !pill && !!renderPanel && !!toggle && !inert;
  // Entering Edit Layout under an open panel takes the panel away; leaving must
  // not bring it back. Without this the flag survives the mode and the panel
  // reappeared on its own the moment editing ended.
  useEffect(() => { if (!canExpand) setPanelOpen(false); }, [canExpand]);

  // A button in the Scenes row runs on a press (`SCENE_PRESS_RUNS`); its
  // details are the right-click menu's.
  const pressRuns = pill && SCENE_PRESS_RUNS && !toggle;
  const openDetails = onDetails && !pressRuns ? () => { setPanelOpen(false); onDetails(action); } : undefined;
  // A two-way scene as a button: the switch in its corner acts, a press on it
  // opens its details — exactly the rule of the ▶ beside it on the others.
  const twoWayButton = pill && !!toggle && !!openDetails;

  const tileNode = (
    <SceneTile
      tile={tile}
      pill={pill}
      badgeRoom={pill && !!(editMode && homeId && onToggleHidden)}
      lit={lit}
      iconStyle={iconStyle}
      colors={colors}
      Icon={Icon}
      // The ring rides the chip's rim while the scene's writes are still
      // travelling. On a two-way card it is the only thing that moves: the
      // switch's thumb follows the catalog, which follows the accessories,
      // which do not change until the relay confirms.
      pendingKey={actionKey(action.id)}
      // As a Scenes-row button, an on/off scene goes by its short name —
      // "Lights" — so it fits one line with the count on the next and the
      // button stays the height of the scenes beside it. Off | On and the
      // count already say it is every light.
      title={pill && toggle ? HOME_ACTION_NAMES[action.id] : action.label}
      // While it runs the subtitle carries what is happening instead of the
      // state: the state it describes is mid-change and about to be wrong. See
      // running-subtitle.ts for why it counts seconds rather than accessories.
      subtitle={running
        ? runningSubtitle(runningTextOf(action), elapsed)
        : pill && toggle ? homeActionCountShort(toggle.state, toggle.onCount, toggle.total) : action.subtitle}
      subtitleLive={running}
      // An on/off scene says how many are on, even as a Scenes-row button.
      pillSubtitle={!!toggle}
      // The arithmetic the subtitle no longer carries. Native title rather than
      // a Radix tooltip: this card is a press target on touch, and Radix closes
      // on pointerdown, so a tooltip here would fight the thing it sits on.
      hint={action.detail}
      testId={`action-${action.id}`}
      dimmed={!!isViewOnly}
      isHidden={isHidden}
      // The tile opens: the panel on a two-way scene, the details sheet on a
      // one-way one — or, where there is no sheet to open (a pinned tab), it
      // runs, as it always has there.
      onPress={twoWayButton
        ? openDetails
        : toggle
          ? (canExpand ? () => setPanelOpen(true) : undefined)
          : openDetails ?? (() => onPress(action))}
      // Named for what the press does, not for the card — the label beside it
      // already says "All lights", and a button announced as "All lights"
      // twice says nothing about where it goes.
      pressLabel={twoWayButton || (!toggle && openDetails)
        ? `${HOME_ACTION_NAMES[action.id]} details`
        : toggle && canExpand ? `${HOME_ACTION_NAMES[action.id]} controls` : undefined}
      expanded={toggle && canExpand ? panelOpen : undefined}
      // Opening the details is never barred but by editing; running is barred
      // by everything `inert` names, and then the play button is simply gone.
      inert={twoWayButton ? editMode : toggle ? !canExpand : openDetails ? editMode : inert}
      onRun={!toggle && !inert && !pressRuns ? () => onPress(action) : undefined}
      runLabel={`Run ${HOME_ACTION_NAMES[action.id]}`}
      control={toggle ? (
        // No spinner swap here, and the picked word does NOT move on its own — a
        // two-way scene always supplies an AbortSignal, which skips the
        // optimistic pass, so nothing moves until the relay confirms.
        <PowerSegments
          state={toggle.state}
          // Smaller on a Scenes-row button: a phone's button has room for
          // little beside its name.
          size={pill ? 'compact' : 'default'}
          // The scene's run, as the ring round its icon has it.
          pendingKey={actionKey(action.id)}
          onCheckedChange={(next) => { if (!inert) onRun(action, next); }}
          disabled={inert}
          // No description: the subtitle beside it already reads "1 of 2 on".
          label={HOME_ACTION_NAMES[action.id]}
          checkedColorClass={colors.switchBg}
        />
      ) : undefined}
    />
  );

  // Editing: the same two buttons a tile carries. Hiding is the only "get rid
  // of this" there is — these are derived from what the home contains, not
  // authored, so there is nothing to delete. The pinned name comes from
  // HOME_ACTION_NAMES, never action.label: a one-way scene's label can follow
  // live state, so a pin made at the wrong moment would read wrong for ever.
  // The same condition TileEditActions renders an "Unhide" badge under, named
  // once so the pill below and the badge cannot both appear.
  const unhideOffered = !!(editMode && homeId && onToggleHidden);

  // The wrapper is unconditional and only the badges are behind `editMode` —
  // the mode flips mid-drag, and swapping element trees at that moment would
  // remount the card dnd-kit is tracking. See SceneCard.
  const editable = (
    // Full height as a Scenes-row button, so a row of them is one height.
    <div className={cn('relative', pill && 'h-full')} data-scene-card>
      {tileNode}
      {/* The fallback only — see SceneCard and homecast-cloud#160. */}
      {isHidden && !unhideOffered && <HiddenLabel />}
      <TileEditActions
        visible={!!(editMode && homeId && onToggleHidden)}
        action={homeId && onToggleHidden
          ? { kind: 'hide', isHidden: !!isHidden, onToggle: onToggleHidden, name: HOME_ACTION_NAMES[action.id] }
          : null}
        // One word fits beside a Scenes-row button's name: Hide. Pin is in the
        // details sheet — see SceneCard.
        tab={homeId && !pill
          ? { type: 'action', id: action.id, name: HOME_ACTION_NAMES[action.id], homeId }
          : null}
      />
      {/* Anchored to this wrapper — ExpandedOverlay places itself against its
          own DOM parent, which is why it lives here beside the card rather than
          up in the section. Rendered only while open: `renderPanel` builds a
          widget over every member of the home, and building one per card per
          render of the grid is not free at 130 lights. */}
      {canExpand && panelOpen && (
        <ExpandedOverlay
          isExpanded={panelOpen}
          onClose={() => setPanelOpen(false)}
          onMouseLeave={() => setPanelOpen(false)}
          // Same width the group tile's own panel uses: two control bars side
          // by side plus a two-column member grid need the room.
          width={360}
        >
          {/* A two-way scene's tile opens this panel rather than its details,
              so the panel is where the details are reached: handed in, and
              drawn as an About pill at its foot. */}
          {renderPanel!({ onDetails: openDetails })}
        </ExpandedOverlay>
      )}
    </div>
  );
  if (editMode) return editable;

  // Desktop has no edit mode, so hiding lives where every other desktop hide
  // does — the right-click menu. On touch there is no menu at all: a long
  // press lifts the card into Edit Layout, which is where hiding and pinning
  // both live.
  const canHideHere = !touchMode && !!homeId && !!onToggleHidden;
  if (touchMode || (!canHideHere && !homeId)) return editable;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{editable}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <ContextMenuLabel className="text-xs font-normal text-muted-foreground">
          {HOME_ACTION_NAMES[action.id]}
        </ContextMenuLabel>
        <ContextMenuSeparator />
        {!action.toggle && (
          <ContextMenuItem onClick={() => onPress(action)} disabled={inert}>
            <Play className="mr-2 h-4 w-4" />
            Run
          </ContextMenuItem>
        )}
        {onDetails && (
          <ContextMenuItem onClick={() => onDetails(action)}>
            <Info className="mr-2 h-4 w-4" />
            Show Details
          </ContextMenuItem>
        )}
        {(onDetails || !action.toggle) && <ContextMenuSeparator />}
        <PinTabMenuItem
          tab={{ type: 'action', id: action.id, name: HOME_ACTION_NAMES[action.id], homeId: homeId! }}
        />
        {/* Both directions, because a desktop has no Edit Layout to hide or
            unhide from. Unhide is reachable because Show Hidden Items puts the
            card back on screen to be right-clicked. */}
        {canHideHere && (
          <ContextMenuItem onClick={onToggleHidden}>
            {isHidden ? <Eye className="mr-2 h-4 w-4" /> : <EyeOff className="mr-2 h-4 w-4" />}
            {isHidden ? 'Unhide Scene' : 'Hide Scene'}
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
