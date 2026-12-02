import { useMemo } from 'react';
import { Check, Eye, EyeOff, Loader2, Pencil, Pin, PinOff, Play } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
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
  HOME_ACTION_ABOUT, HOME_ACTION_TITLES,
} from '@/components/actions/catalogue-copy';
import { InfoButton } from '@/components/settings/kit';
import { SCENE_ICONS, sceneColors } from './scene-icons';
import { sceneActionsComplete, sceneMatch, sceneOrigin, sceneTargets, type SceneTarget } from './scene-state';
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

function Header({ Icon, colors, title, origin, info }: {
  Icon: LucideIcon; colors: IconColor; title: string; origin: string;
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
        <DialogDescription className="text-xs">{origin}</DialogDescription>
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
            origin={sceneOrigin(scene, roomName)}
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
   * the only switches that can bring one back.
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
  if (!actionId) return null;
  const colors = getIconColor(action?.serviceType ?? null);
  const Icon = action ? ACTION_ICONS[action.icon] : HOME_ACTION_TAB_ICONS[actionId];
  const title = HOME_ACTION_TITLES[actionId];
  const blocked = !!isViewOnly;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col gap-0 p-0">
        <div className="shrink-0 px-5 pt-5 pb-4">
          <Header
            Icon={Icon}
            colors={colors}
            title={title}
            origin="Homecast scene · whole home"
            info={HOME_ACTION_ABOUT[actionId]}
          />

          {action?.toggle ? (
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
          ) : action ? (
            <Button
              className="mt-4 w-full"
              disabled={blocked || running || action.disabled}
              onClick={() => onPress(action)}
            >
              {running && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {running ? (runningText ?? action.runningLabel) : action.disabled ? action.subtitle : action.label}
            </Button>
          ) : (
            <p className="mt-4 rounded-lg bg-muted px-3 py-2.5 text-xs leading-snug">
              Everything is left out. Include something to bring it back.
            </p>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 space-y-4">
          {members.length > 0 && (
            <div>
              <Heading>Includes</Heading>
              <ul className="mt-1 divide-y divide-border">
                {members.map(member => (
                  <li key={member.accessoryId} className="flex items-center gap-2.5 py-2 text-sm">
                    <div className={cn('min-w-0 flex-1', !member.included && 'text-muted-foreground')}>
                      <p className="truncate">{member.name}</p>
                      {member.roomName && <p className="truncate text-[11px] text-muted-foreground">{member.roomName}</p>}
                    </div>
                    <span className={cn(
                      'flex shrink-0 items-center gap-1 text-xs font-medium',
                      !member.included ? 'text-muted-foreground' : member.settled ? 'text-primary' : '',
                    )}>
                      {member.included ? member.state : 'Left out'}
                      {member.included && member.settled && <Check className="h-3.5 w-3.5" aria-hidden />}
                    </span>
                    {onSetIncluded && (
                      <Switch
                        checked={member.included}
                        onCheckedChange={(next) => onSetIncluded(member.accessoryId, next)}
                        aria-label={`Include ${member.name}`}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <ManageButtons
            tab={{ type: 'action', id: actionId, name: HOME_ACTION_NAMES[actionId], homeId }}
            isHidden={isHidden}
            onToggleHidden={onToggleHidden}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
