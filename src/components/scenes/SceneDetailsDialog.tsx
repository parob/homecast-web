import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Eye, EyeOff, Loader2, Pencil, Pin, PinOff, Play } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { TriStateToggle } from '@/components/ui/tri-state-toggle';
import { getAccessoryIcon } from '@/components/AccessoryPicker';
import { usePinAction } from '@/contexts/PinnedTabsContext';
import { getIconColor, type IconColor } from '@/components/widgets/iconColors';
import type { PinnedTab } from '@/lib/pinned-tabs';
import type { SceneStyle } from '@/lib/scene-style';
import type { HomeActionId } from '@/lib/summary-sections';
import type { HomeKitAccessory, HomeKitScene } from '@/lib/graphql/types';
import { HOME_ACTION_NAMES, type HomeAction, type HomeActionMember } from '@/components/actions/catalog';
import { ACTION_ICONS, HOME_ACTION_TAB_ICONS } from '@/components/actions/icons';
import {
  HOME_ACTION_ABOUT, HOME_ACTION_TITLES, HOME_ACTION_TWO_WAY, homeActionPressLabel, homeActionSheetWords,
} from '@/components/actions/catalogue-copy';
import { InfoButton } from '@/components/settings/kit';
import { SCENE_ICONS, sceneColors } from './scene-icons';
import { sceneActionsComplete, sceneMatch, sceneTargets, type SceneTarget } from './scene-state';
import type { SceneRunState } from './SceneCard';

/**
 * What a press on a scene tile opens.
 *
 * Before this, an Apple Home scene had no summary anywhere: the only thing a
 * tile opened was its editor, a form, with no way to run the scene from inside
 * it. And a Homecast scene opened nothing at all — a press ran it, and the one
 * line explaining where it came from lived in Settings.
 *
 * Both kinds get the same sheet with the same four parts, in the same order:
 * what it is and where it came from, the thing it does, what it covers, and
 * the things you can do to it.
 *
 * **What it is, in words, is behind ⓘ beside the title** — the rule Settings
 * follows (settings/kit.tsx). The sheet once carried a paragraph on top, a
 * note box and a footnote, and the controls were hard to find among them.
 */

/**
 * The scene's chip, name and ⓘ — nothing under the name. It said where the
 * scene came from ("Homecast scene · whole home"), which read badly and was
 * not what anyone opened the sheet to find out (Rob, 2026-12-03); where it
 * came from, when it matters, is in the ⓘ.
 */
function Header({ Icon, colors, title, kind, info }: {
  Icon: LucideIcon; colors: IconColor; title: string;
  /** What it is, for a screen reader only. */
  kind: string;
  /** The explanation, one tap away. */
  info?: React.ReactNode;
}) {
  return (
    // Right padding clears the dialog's own close button.
    <div className="flex items-center gap-3 pr-8">
      <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-sm', colors.bg, colors.text)}>
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <DialogTitle className="break-words text-lg leading-tight">{title}</DialogTitle>
          {info && <InfoButton label={`About ${title}`}>{info}</InfoButton>}
        </div>
        <DialogDescription className="sr-only">{kind}</DialogDescription>
      </div>
    </div>
  );
}

const Heading = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{children}</p>
);

/** Pin and Hide — the two things every scene offers, whoever made it. */
function ManageButtons({ tab, isHidden, onToggleHidden, children }: {
  tab: PinnedTab | null;
  isHidden?: boolean;
  onToggleHidden?: () => void;
  children?: React.ReactNode;
}) {
  const pin = usePinAction(tab);
  if (!children && !pin && !onToggleHidden) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {children}
      {pin && (
        <Button variant="secondary" size="sm" className="flex-1" disabled={pin.full} onClick={pin.toggle} title={pin.label}>
          {pin.pinned ? <PinOff className="mr-1.5 h-3.5 w-3.5" /> : <Pin className="mr-1.5 h-3.5 w-3.5" />}
          {pin.pinned ? 'Unpin' : 'Pin'}
        </Button>
      )}
      {onToggleHidden && (
        <Button variant="secondary" size="sm" className="flex-1" onClick={onToggleHidden}>
          {isHidden ? <Eye className="mr-1.5 h-3.5 w-3.5" /> : <EyeOff className="mr-1.5 h-3.5 w-3.5" />}
          {isHidden ? 'Unhide' : 'Hide'}
        </Button>
      )}
    </div>
  );
}

/** The scene's writes, one row per accessory rather than one per property. */
function groupTargets(targets: SceneTarget[]) {
  const rows = new Map<string, { target: SceneTarget; values: string[]; matches: boolean | null }>();
  for (const target of targets) {
    const key = target.accessoryId.toLowerCase();
    const row = rows.get(key);
    if (!row) {
      rows.set(key, { target, values: [target.targetText], matches: target.matches });
      continue;
    }
    row.values.push(target.targetText);
    // One property out of place means the accessory is; one unknown means the
    // row cannot claim to be there.
    row.matches = row.matches === false || target.matches === false
      ? false
      : row.matches === null || target.matches === null ? null : true;
  }
  return [...rows.values()];
}

export function SceneDetailsDialog({
  open, onOpenChange, scene, homeId, accessories, style, roomName, runState,
  onRun, onEdit, editLabel = 'Edit', readOnlyReason, isHidden, onToggleHidden,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scene: HomeKitScene | null;
  homeId: string;
  accessories: HomeKitAccessory[];
  style: SceneStyle;
  /** The room it is shown in, or null for the home's Scenes shelf. */
  roomName: string | null;
  runState: SceneRunState;
  onRun: (scene: HomeKitScene) => void;
  /** Absent where nothing about the scene can be changed. */
  onEdit?: (scene: HomeKitScene) => void;
  /** "Edit", or "Icon and place" for a scene whose contents Apple Home owns. */
  editLabel?: string;
  /** Why the scene's contents cannot be changed here, when they cannot. */
  readOnlyReason?: string;
  isHidden?: boolean;
  onToggleHidden?: (scene: HomeKitScene, visible: boolean) => void;
}) {
  const targets = useMemo(() => groupTargets(sceneTargets(scene, accessories)), [scene, accessories]);
  const match = useMemo(() => sceneMatch(scene, accessories), [scene, accessories]);
  if (!scene) return null;

  const running = runState === 'running';
  const complete = sceneActionsComplete(scene);
  const there = targets.filter(row => row.matches === true).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col gap-0 p-0">
        <div className="shrink-0 px-5 pt-5 pb-4">
          <Header
            Icon={SCENE_ICONS[style.icon]}
            colors={sceneColors(style.color)}
            title={scene.name}
            kind="Apple Home scene"
            info={<>
              <p>Saved in Apple Home, so it also runs from the Home app and Siri.</p>
              {readOnlyReason && <p>{readOnlyReason}</p>}
            </>}
          />
          <Button className="mt-4 w-full" disabled={running} onClick={() => onRun(scene)}>
            {running
              ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              : <Play className="mr-2 h-4 w-4" />}
            {running ? 'Running' : match.active ? 'Run again' : 'Run scene'}
          </Button>
          {runState === 'failed' && (
            <p role="status" className="mt-2 text-xs font-medium text-destructive">Did not run last time.</p>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 space-y-4">
          <div>
            {complete ? (
              <>
                <Heading>
                  Sets {targets.length} {targets.length === 1 ? 'accessory' : 'accessories'}
                  {match.known && there > 0 && ` · ${there === targets.length ? 'all' : there} already there`}
                </Heading>
                <ul className="mt-1 divide-y divide-border">
                  {targets.map(({ target, values, matches }) => {
                    const RowIcon = target.accessory ? getAccessoryIcon(target.accessory) : null;
                    return (
                      <li key={target.accessoryId} className="flex items-center gap-2.5 py-2 text-sm">
                        {RowIcon && <RowIcon className="h-4 w-4 shrink-0 text-muted-foreground" />}
                        <div className="min-w-0 flex-1">
                          <p className="truncate">{target.name}</p>
                          {target.roomName && target.roomName !== roomName && (
                            <p className="truncate text-[11px] text-muted-foreground">{target.roomName}</p>
                          )}
                        </div>
                        <span className={cn('flex shrink-0 items-center gap-1 text-xs font-medium', matches ? 'text-primary' : '')}>
                          {values.join(', ')}
                          {matches && <Check className="h-3.5 w-3.5" aria-label="Already there" />}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                Update the Homecast relay app to see what this sets.
              </p>
            )}
          </div>

          <ManageButtons
            tab={{ type: 'scene', id: scene.id, name: scene.name, homeId }}
            isHidden={isHidden}
            onToggleHidden={onToggleHidden ? () => onToggleHidden(scene, !!isHidden) : undefined}
          >
            {onEdit && (
              <Button variant="secondary" size="sm" className="flex-1" onClick={() => onEdit(scene)}>
                <Pencil className="mr-1.5 h-3.5 w-3.5" />
                {editLabel}
              </Button>
            )}
          </ManageButtons>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A scene's accessory, with a dot that says whether the press would touch it. */
function MemberRow({ member, active }: { member: HomeActionMember; active: boolean }) {
  return (
    <li className="flex items-center gap-2.5 py-2 text-sm">
      <span
        aria-hidden
        className={cn(
          'h-2 w-2 shrink-0 rounded-full',
          active ? 'bg-amber-500' : 'border-[1.5px] border-muted-foreground/60',
        )}
      />
      <div className="min-w-0 flex-1">
        <p className={cn('truncate', !active && 'text-muted-foreground')}>{member.name}</p>
        {member.roomName && <p className="truncate text-[11px] text-muted-foreground">{member.roomName}</p>}
      </div>
      <span className={cn('shrink-0 text-xs', active ? 'text-foreground/80' : 'text-muted-foreground')}>{member.state}</span>
    </li>
  );
}

function MemberGroup({ heading, members, active }: { heading: string; members: HomeActionMember[]; active: boolean }) {
  if (members.length === 0) return null;
  return (
    <div>
      <Heading>{heading} · {members.length}</Heading>
      <ul className="mt-1 divide-y divide-border">
        {members.map(member => <MemberRow key={member.accessoryId} member={member} active={active} />)}
      </ul>
    </div>
  );
}

const TWO_WAY: ReadonlySet<HomeActionId> = new Set<HomeActionId>(['lights', 'fans', 'switches']);

/**
 * A Homecast scene's sheet: what running it will do, and nothing to toggle.
 *
 * It was one "Includes" list with a switch on every row, and the switch meant
 * "in this scene" — blue and on beside a light that said Off, so it read as
 * the light's own switch, and nobody could tell what Off meant there (Rob,
 * 2026-12-03). So the sheet now says what a press does: a button that names
 * it ("Turn off 3 lights"), the accessories split into the ones it would
 * change and the ones already there, and, when there is nothing to change,
 * that in words instead of a greyed-out button. A two-way scene keeps its
 * switch at the top and groups by on and off.
 *
 * Which accessories are in the scene is its own screen, "Choose accessories",
 * with ticks — a rarer thing, one step further in.
 */
export function HomeActionDetailsDialog({
  open, onOpenChange, actionId, action, members, homeId, isViewOnly, running, runningText,
  onPress, onRun, onSetIncluded, isHidden, onToggleHidden,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actionId: HomeActionId | null;
  /**
   * Absent when the home has left every accessory out of this scene: there is
   * then nothing to press, but the sheet still has to open, because it holds
   * the only way to bring one back.
   */
  action?: HomeAction;
  /** Everything it could cover, left out or not. */
  members: HomeActionMember[];
  homeId: string;
  isViewOnly?: boolean;
  running: boolean;
  runningText?: string;
  onPress: (action: HomeAction) => void;
  onRun: (action: HomeAction, direction?: boolean) => void;
  /** Absent where the layout cannot be written. */
  onSetIncluded?: (accessoryId: string, included: boolean) => void;
  isHidden?: boolean;
  onToggleHidden?: () => void;
}) {
  const [choosing, setChoosing] = useState(false);
  // Closed and opened again, it opens on the scene, not on the list it was left on.
  useEffect(() => { if (!open) setChoosing(false); }, [open]);

  // What the next press would write to: the action's own steps, so the split
  // and the press cannot disagree.
  const changingIds = useMemo(() => new Set(
    (action?.steps ?? []).flatMap(step => step.writes.map(write => write.accessoryId.toLowerCase())),
  ), [action]);

  if (!actionId) return null;
  const colors = getIconColor(action?.serviceType ?? null);
  const Icon = action ? ACTION_ICONS[action.icon] : HOME_ACTION_TAB_ICONS[actionId];
  const title = HOME_ACTION_TITLES[actionId];
  const blocked = !!isViewOnly;
  const twoWay = TWO_WAY.has(actionId);
  const words = homeActionSheetWords(actionId, action?.turningOn);

  const included = members.filter(m => m.included);
  const changing = included.filter(m => changingIds.has(m.accessoryId.toLowerCase()));
  const settled = included.filter(m => !changingIds.has(m.accessoryId.toLowerCase()));

  const chooser = (
    <>
      <div className="shrink-0 px-5 pt-5 pb-3">
        {/* Right padding clears the dialog's own close button. */}
        <div className="flex items-center gap-2 pr-8">
          <button
            type="button"
            onClick={() => setChoosing(false)}
            aria-label={`Back to ${title}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted transition-colors hover:bg-muted/70"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <DialogTitle className="text-lg leading-tight">Choose accessories</DialogTitle>
            <DialogDescription className="text-xs">Only the ticked ones are part of {title}.</DialogDescription>
          </div>
        </div>
      </div>
      {/* Keyed apart from the scene's own list, so it opens at the top rather
          than at the scroll the scene was left at. */}
      <div key="choose" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
        <div className="flex items-baseline justify-between gap-3">
          <Heading>In this scene · {included.length} of {members.length}</Heading>
          <span className="text-[11px] text-muted-foreground">New ones join by themselves</span>
        </div>
        <ul className="mt-1 divide-y divide-border">
          {members.map(member => (
            <li key={member.accessoryId}>
              <label className="flex cursor-pointer items-center gap-3 py-2.5 text-sm">
                <Checkbox
                  checked={member.included}
                  disabled={!onSetIncluded}
                  onCheckedChange={(next) => onSetIncluded?.(member.accessoryId, next === true)}
                  aria-label={`Include ${member.name}`}
                />
                <span className="min-w-0 flex-1">
                  <span className={cn('block truncate', !member.included && 'text-muted-foreground')}>{member.name}</span>
                  {member.roomName && <span className="block truncate text-[11px] text-muted-foreground">{member.roomName}</span>}
                </span>
                {!member.included && <span className="shrink-0 text-xs text-muted-foreground">Left out</span>}
              </label>
            </li>
          ))}
        </ul>
        <Button className="mt-4 w-full" onClick={() => setChoosing(false)}>Done</Button>
      </div>
    </>
  );

  // The thing a press does, or why there is nothing to press.
  const control = action?.toggle ? (
    <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-muted px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-medium">{action.label}</p>
        <p aria-live={running ? 'polite' : undefined} className="text-xs text-muted-foreground">
          {running && runningText ? runningText : action.subtitle}
        </p>
      </div>
      <TriStateToggle
        state={action.toggle.state}
        wide
        disabled={blocked}
        onCheckedChange={(next) => onRun(action, next)}
        label={HOME_ACTION_NAMES[actionId]}
        checkedColorClass={colors.switchBg}
      />
    </div>
  ) : action && (running || changing.length > 0) ? (
    <Button className="mt-4 w-full" disabled={blocked || running} onClick={() => onPress(action)}>
      {running && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {running ? (runningText ?? action.runningLabel) : homeActionPressLabel(actionId, action.turningOn, changing)}
    </Button>
  ) : action ? (
    <div role="status" className="mt-4 flex items-center gap-3 rounded-xl bg-emerald-500/10 px-3 py-2.5">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
        <Check className="h-4 w-4" aria-hidden />
      </span>
      <p className="text-sm font-medium">{words.done}</p>
    </div>
  ) : (
    <p role="status" className="mt-4 rounded-xl bg-muted px-3 py-2.5 text-sm">Everything is left out.</p>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col gap-0 p-0">
        {choosing ? chooser : (
          <>
            <div className="shrink-0 px-5 pt-5 pb-4">
              <Header Icon={Icon} colors={colors} title={title} kind="Made by Homecast from this home's accessories" info={HOME_ACTION_ABOUT[actionId]} />
              {control}
            </div>

            <div key="scene" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 space-y-4">
              {twoWay ? (
                <>
                  <MemberGroup heading={HOME_ACTION_TWO_WAY.on} members={included.filter(m => m.on)} active />
                  <MemberGroup heading={HOME_ACTION_TWO_WAY.off} members={included.filter(m => !m.on)} active={false} />
                </>
              ) : (
                <>
                  <MemberGroup heading={words.will} members={changing} active />
                  <MemberGroup heading={words.already} members={settled} active={false} />
                </>
              )}

              {members.length > 0 && onSetIncluded && (
                <button
                  type="button"
                  onClick={() => setChoosing(true)}
                  className="flex w-full items-center gap-2 rounded-xl bg-muted px-3 py-2.5 text-left transition-colors hover:bg-muted/70"
                >
                  <span className="min-w-0 flex-1 text-sm font-medium">Choose accessories</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{included.length} of {members.length}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              )}

              <ManageButtons
                tab={{ type: 'action', id: actionId, name: HOME_ACTION_NAMES[actionId], homeId }}
                isHidden={isHidden}
                onToggleHidden={onToggleHidden}
              />
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
