import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Eye, EyeOff, Lightbulb, ListChecks, Loader2, MoreHorizontal, Pencil, Pin, PinOff } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { PowerSegments } from '@/components/ui/power-segments';
import { getAccessoryIcon } from '@/components/AccessoryPicker';
import { BackgroundContext, useBackgroundContext } from '@/contexts/BackgroundContext';
import { usePinAction } from '@/contexts/PinnedTabsContext';
import { accessoryKey, actionKey, groupKey } from '@/lib/pending-writes';
import { groupSceneMembers, type MemberGroupRef } from '@/lib/scene-member-groups';
import { triState } from '@/components/widgets/shared/powerState';
import { getIconColor, type IconColor } from '@/components/widgets/iconColors';
import { getPrimaryServiceType } from '@/components/widgets/types';
import type { PinnedTab } from '@/lib/pinned-tabs';
import type { SceneStyle } from '@/lib/scene-style';
import type { HomeActionId } from '@/lib/summary-sections';
import type { HomeKitAccessory, HomeKitScene } from '@/lib/graphql/types';
import {
  HOME_ACTION_NAMES, accessoryRowControl, type HomeAction, type HomeActionMember, type RowControl,
} from '@/components/actions/catalog';
import { ACTION_ICONS, HOME_ACTION_TAB_ICONS } from '@/components/actions/icons';
import {
  HOME_ACTION_ABOUT, HOME_ACTION_TITLES, HOME_ACTION_TWO_WAY_HEADING, homeActionPressParts, homeActionSheetWords,
} from '@/components/actions/catalogue-copy';
import { InfoButton } from '@/components/settings/kit';
import { SCENE_ICONS, sceneColors } from './scene-icons';
import { RoundAction, RunCard, SlideToAct, WindowCard } from './SceneActionButtons';
import { sceneActionsComplete, sceneMatch, sceneTargets, type SceneTarget } from './scene-state';
import { SceneKindPanel } from './SceneKindPanel';
import { coveringText } from '@/components/widgets/shared/coveringStatus';
import { useTransitsVersion } from '@/hooks/useTransit';
import { sceneKindOf, type Write } from '@/lib/scene-kind';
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
function Header({ Icon, colors, title, kind, info, menu }: {
  Icon: LucideIcon; colors: IconColor; title: string;
  /** What it is, for a screen reader only. */
  kind: string;
  /** The explanation, one tap away. */
  info?: React.ReactNode;
  /** The sheet's ⋯, at the end of the row. */
  menu?: React.ReactNode;
}) {
  return (
    // Right padding clears the close button and ⋯ beside it, and no more:
    // every pixel past them is one a two-word title wraps for.
    <div className="flex items-center gap-3 pr-[3.5rem]">
      <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-sm', colors.bg, colors.text)}>
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        {/* One run of text, so a name that wraps takes the ⓘ along after its
            last word instead of leaving it stranded at the edge. The title is
            the span alone: the dialog is named by it, and must not be named
            "… About …" by the button beside it. */}
        <h2 className="break-words text-lg font-semibold leading-tight tracking-tight">
          <DialogTitle asChild><span>{title}</span></DialogTitle>
          {info && <>{' '}<InfoButton label={`About ${title}`} className="-mt-0.5">{info}</InfoButton></>}
        </h2>
        <DialogDescription className="sr-only">{kind}</DialogDescription>
      </div>
      {menu}
    </div>
  );
}

const Heading = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{children}</p>
);

/**
 * Pin, Hide and Edit, behind ⋯ beside the close button.
 *
 * They were a strip of grey buttons under the list, then a grouped list of
 * their own, and either way they took a third of the sheet for things done
 * once in a scene's life (Rob, 2026-12-04: "taking up too much space"). The
 * sheet is for running the scene and working what is in it; these are a tap
 * further away, in the same menu the page's own ⋯ opens.
 */
function SheetMenu({ title, tab, isHidden, onToggleHidden, edit, editAccessories }: {
  title: string;
  tab: PinnedTab | null;
  isHidden?: boolean;
  onToggleHidden?: () => void;
  edit?: { label: string; onSelect: () => void };
  /**
   * Which accessories are in a Homecast scene. It was "Choose", a link on the
   * list's heading; it is in here with the scene's other once-in-a-while
   * things, named for what it does (Rob, 2026-12-04).
   */
  editAccessories?: () => void;
}) {
  const pin = usePinAction(tab);
  const background = useBackgroundContext();
  if (!edit && !editAccessories && !pin && !onToggleHidden) return null;
  // The menu takes its glass from the wallpaper, and here it opens over the
  // sheet: a dark wallpaper would put a dark menu on a white sheet. So it is
  // told the sheet's own theme instead.
  const sheetIsDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  return (
    <BackgroundContext.Provider value={{ ...background, isDarkBackground: sheetIsDark }}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild plain>
          <button
            type="button"
            aria-label={`More for ${title}`}
            // The close button's twin, beside it: the same corner offset, the
            // same 40px circle and the same 16px glyph, so the two sit on one
            // line. Laid out in the title row, it centred on the title instead
            // and stood lower than the ✕ (Rob, 2026-12-04). Positioned against
            // the dialog, which is what places the ✕ too.
            className="absolute right-[54px] top-[16px] rounded-full p-2 opacity-70 transition-[opacity,background-color] hover:bg-muted hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent native align="end">
          {editAccessories && (
            <DropdownMenuItem onSelect={editAccessories}>
              <ListChecks /> Edit Accessories
            </DropdownMenuItem>
          )}
          {edit && (
            <DropdownMenuItem onSelect={edit.onSelect}>
              <Pencil /> {edit.label}
            </DropdownMenuItem>
          )}
          {pin && (
            <DropdownMenuItem disabled={pin.full} onSelect={pin.toggle}>
              {pin.pinned ? <PinOff /> : <Pin />} {pin.label}
            </DropdownMenuItem>
          )}
          {onToggleHidden && (
            <DropdownMenuItem onSelect={onToggleHidden}>
              {isHidden ? <Eye /> : <EyeOff />} {isHidden ? 'Unhide Scene' : 'Hide Scene'}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </BackgroundContext.Provider>
  );
}

/** Writes for one accessory's own row — the dashboard's, so a sheet's switch is a tile's switch. */
export interface AccessoryWriters {
  onToggle: (accessoryId: string, characteristicType: string, currentValue: boolean) => void;
  onWrite: (accessoryId: string, characteristicType: string, value: unknown) => void;
  /** A whole accessory group at once, as its tile switches it: one request. */
  onGroupToggle?: (groupId: string, next: boolean) => void;
}

/**
 * One accessory's own control, on its row in a scene's sheet: Off | On for
 * its power, or a word for a lock or a blind ("Lock", "Open"). It works the
 * accessory, not the scene — what is in the scene is Edit Accessories' job.
 */
function RowControlView({ control, accessoryId, name, serviceType, writers, disabled }: {
  control: RowControl;
  accessoryId: string;
  name: string;
  serviceType: string | null;
  writers: AccessoryWriters;
  disabled?: boolean;
}) {
  if (control.kind === 'power') {
    return (
      <PowerSegments
        state={control.on ? 'on' : 'off'}
        pendingKey={accessoryKey(accessoryId)}
        onCheckedChange={() => writers.onToggle(accessoryId, control.characteristicType, control.on)}
        disabled={disabled}
        label={name}
        checkedColorClass={getIconColor(serviceType).switchBg}
      />
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => writers.onWrite(accessoryId, control.characteristicType, control.value)}
      aria-label={`${control.label} ${name}`}
      className="h-7 shrink-0 rounded-full bg-muted px-3 text-xs font-semibold transition-colors hover:bg-muted/70 active:scale-95 disabled:pointer-events-none disabled:opacity-50"
    >
      {control.label}
    </button>
  );
}

/**
 * How many the home has left out of the scene, at the end of the list's
 * heading — the list shows only what is in. Changing that is Edit
 * Accessories, in ⋯.
 */
function LeftOut({ count }: { count: number }) {
  if (count <= 0) return null;
  return <span className="shrink-0 text-[11px] text-muted-foreground">{count} left out</span>;
}

/** The scene's writes, one row per accessory rather than one per property. */
function groupTargets(targets: SceneTarget[]) {
  const rows = new Map<string, { target: SceneTarget; values: string[]; matches: boolean | null; arriving: boolean }>();
  for (const target of targets) {
    const key = target.accessoryId.toLowerCase();
    const row = rows.get(key);
    if (!row) {
      rows.set(key, { target, values: [target.targetText], matches: target.matches, arriving: target.arriving });
      continue;
    }
    row.values.push(target.targetText);
    row.arriving = row.arriving || target.arriving;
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
  onRun, onEdit, editLabel = 'Edit', readOnlyReason, isHidden, onToggleHidden, writers, groups,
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
  /** "Edit", or "Icon and Place" for a scene whose contents Apple Home owns. */
  editLabel?: string;
  /** Why the scene's contents cannot be changed here, when they cannot. */
  readOnlyReason?: string;
  isHidden?: boolean;
  onToggleHidden?: (scene: HomeKitScene, visible: boolean) => void;
  /** Absent where accessories cannot be worked from here: the rows are then read-only. */
  writers?: AccessoryWriters;
  /** The home's accessory groups, which the scene's accessories are listed in. */
  groups?: MemberGroupRef[];
}) {
  // transits: whether an accessory is on its way to the scene's value changes
  // with a move beginning or ending, which changes no accessory.
  const transits = useTransitsVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const targets = useMemo(() => groupTargets(sceneTargets(scene, accessories)), [scene, accessories, transits]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const match = useMemo(() => sceneMatch(scene, accessories), [scene, accessories, transits]);
  if (!scene) return null;

  const running = runState === 'running';
  const complete = sceneActionsComplete(scene);
  const there = targets.filter(row => row.matches === true).length;
  // One kind of accessory throughout, every one of them known: the kind's panel.
  const known = targets.map(row => row.target.accessory).filter((a): a is HomeKitAccessory => !!a);
  const kind = complete && known.length === targets.length ? sceneKindOf(known) : null;
  const kindAccessories = kind ? known : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col gap-0 p-0">
        {/* Only the name, ⋯ and ✕ stay put. Everything under them scrolls as
            one: with a panel at the top, a list that scrolled on its own got a
            sliver of the sheet (Rob, 2026-12-04). */}
        <div className="shrink-0 px-5 pt-5 pb-1">
          <Header
            Icon={SCENE_ICONS[style.icon]}
            colors={sceneColors(style.color)}
            title={scene.name}
            kind="Apple Home scene"
            info={<>
              <p>Saved in Apple Home, so it also runs from the Home app and Siri.</p>
              {readOnlyReason && <p>{readOnlyReason}</p>}
            </>}
            menu={
              <SheetMenu
                title={scene.name}
                tab={{ type: 'scene', id: scene.id, name: scene.name, homeId }}
                isHidden={isHidden}
                onToggleHidden={onToggleHidden ? () => onToggleHidden(scene, !!isHidden) : undefined}
                edit={onEdit ? { label: editLabel, onSelect: () => onEdit(scene) } : undefined}
              />
            }
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 space-y-4">
          <div>
          <RunCard
            verb={running ? 'Running' : match.active ? 'Run again' : 'Run scene'}
            what={complete ? `Sets ${targets.length} ${targets.length === 1 ? 'accessory' : 'accessories'}` : 'Apple Home scene'}
            running={running}
            onAct={() => onRun(scene)}
            colors={sceneColors(style.color)}
            Icon={SCENE_ICONS[style.icon]}
          />
          {runState === 'failed' && (
            <p role="status" className="mt-2 text-xs font-medium text-destructive">Did not run last time.</p>
          )}
          {kind && kindAccessories && (
            // All one kind: that kind's panel, working on them directly. Run
            // above still sets each to the scene's own values.
            <SceneKindPanel
              kind={kind}
              name={scene.name}
              accessories={kindAccessories}
              write={(writes) => applyWrites(writers, writes)}
              disabled={!writers}
              colors={getIconColor(getPrimaryServiceType(kindAccessories[0]) ?? null)}
            />
          )}
          </div>
          <div>
            {complete ? (
              <>
                <Heading>
                  Sets {targets.length} {targets.length === 1 ? 'accessory' : 'accessories'}
                  {match.known && there > 0 && ` · ${there === targets.length ? 'all' : there} already there`}
                </Heading>
                <GroupedRows
                  items={targets.map(entry => ({ ...entry, accessoryId: entry.target.accessoryId }))}
                  groups={groups}
                  row={({ target, values, matches, arriving }) => {
                    const RowIcon = target.accessory ? getAccessoryIcon(target.accessory) : null;
                    const control = writers ? accessoryRowControl(target.accessory) : null;
                    const room = target.roomName && target.roomName !== roomName ? target.roomName : null;
                    const sets = (
                      <span className={cn('inline-flex items-center gap-1', matches && 'text-primary')}>
                        {values.join(', ')}
                        {matches && <Check className="h-3.5 w-3.5" aria-label="Already there" />}
                        {/* Told and getting there — a blind still coming down. */}
                        {!matches && arriving && <span className="text-muted-foreground">· on its way</span>}
                      </span>
                    );
                    return (
                      <li key={target.accessoryId} className="flex items-center gap-2.5 py-2 text-sm">
                        {RowIcon && <RowIcon className="h-4 w-4 shrink-0 text-muted-foreground" />}
                        <div className="min-w-0 flex-1">
                          <p className="truncate">{target.name}</p>
                          {control ? (
                            // The accessory's own control takes the end of the
                            // row, so what the scene sets moves under the name.
                            <p className="truncate text-[11px] text-muted-foreground">
                              {room && <>{room} · </>}Scene: {sets}
                            </p>
                          ) : room && (
                            <p className="truncate text-[11px] text-muted-foreground">{room}</p>
                          )}
                        </div>
                        {control && writers ? (
                          <RowControlView
                            control={control}
                            accessoryId={target.accessoryId}
                            name={target.name}
                            serviceType={target.accessory ? getPrimaryServiceType(target.accessory) ?? null : null}
                            writers={writers}
                          />
                        ) : (
                          <span className="shrink-0 text-xs font-medium">{sets}</span>
                        )}
                      </li>
                    );
                  }}
                  power={({ target }) => {
                    const control = accessoryRowControl(target.accessory);
                    return control?.kind === 'power' ? control.on : null;
                  }}
                  look={members => {
                    const accessory = members.find(m => m.target.accessory)?.target.accessory;
                    return {
                      Icon: accessory ? getAccessoryIcon(accessory) : Lightbulb,
                      colors: getIconColor(accessory ? getPrimaryServiceType(accessory) ?? null : null),
                    };
                  }}
                  writers={writers}
                  homeAccessories={accessories}
                />
              </>
            ) : (
              <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                Update the Homecast relay app to see what this sets.
              </p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One accessory of a Homecast scene. With `dot`, a dot that says whether the
 * press would touch it — the one-way scenes, split by that. At the end, the
 * accessory's own control when it has one, its state in words when not.
 */
function MemberRow({ member, active, dot, writers, disabled }: {
  member: HomeActionMember;
  active: boolean;
  dot: boolean;
  writers?: AccessoryWriters;
  disabled?: boolean;
}) {
  return (
    <li className="flex min-h-[2.75rem] items-center gap-2.5 py-1.5 text-sm">
      {dot && (
        <span
          aria-hidden
          className={cn(
            'h-2 w-2 shrink-0 rounded-full',
            active ? 'bg-amber-500' : 'border-[1.5px] border-muted-foreground/60',
          )}
        />
      )}
      <div className="min-w-0 flex-1">
        <p className={cn('truncate', dot && !active && 'text-muted-foreground')}>{member.name}</p>
        {(member.roomName || blindState(member)) && (
          <p className="truncate text-[11px] text-muted-foreground">
            {[member.roomName, blindState(member)].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
      {member.control && writers ? (
        <RowControlView
          control={member.control}
          accessoryId={member.accessoryId}
          name={member.name}
          serviceType={member.serviceType}
          writers={writers}
          disabled={disabled}
        />
      ) : (
        <span className={cn('shrink-0 text-xs', active ? 'text-foreground/80' : 'text-muted-foreground')}>{member.state}</span>
      )}
    </li>
  );
}

/**
 * A blind that is not fully closed says how far it is: "40% closed", or
 * "Open" all the way up (Rob, 2026-12-04) — and on its way, where it is and
 * where it is heading ("45% → closed"), in the words its own tile uses. Fully
 * closed and still says nothing: its heading already does.
 */
function blindState(member: HomeActionMember): string | null {
  const covering = member.covering;
  if (!covering || (!covering.moving && covering.openness <= 1)) return null;
  return coveringText(covering);
}

function MemberGroup({ heading, members, trailing, children }: {
  heading: string;
  members: HomeActionMember[];
  /** At the end of the heading: Choose, on the first list. */
  trailing?: React.ReactNode;
  children: (member: HomeActionMember) => React.ReactNode;
}) {
  if (members.length === 0) return null;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <Heading>{heading} · {members.length}</Heading>
        {trailing}
      </div>
      <ul className="mt-1 divide-y divide-border">{members.map(children)}</ul>
    </div>
  );
}

/** "All on", "All off", or how many: a group row's line under its name. */
function groupCount(on: number, total: number): string {
  if (on === 0) return 'All off';
  if (on >= total) return 'All on';
  return `${on} of ${total} on`;
}

/**
 * A scene's accessories in the home's own accessory groups (Rob, 2026-12-04:
 * "group by accessory groups and then individual lights within each" — for
 * Homecast's own scenes first, then Apple Home's too). Each group holding any
 * of the rows is a row of its own, closed until opened, with the group's own
 * Off | On — switching it in one request, as its tile does — when its members
 * have power; then the rows no group holds.
 *
 * A group wears its members' look: a light's bulb and yellow On rather than a
 * generic stack and the default blue. Generic over the row, so a Homecast
 * scene's members and an Apple Home scene's targets are grouped alike.
 */
function GroupedRows<T extends { accessoryId: string }>({ items, groups, row, power, look, writers, disabled, homeAccessories }: {
  items: T[];
  groups?: MemberGroupRef[];
  row: (item: T) => React.ReactNode;
  /**
   * The home's accessories. A group row counts and switches the WHOLE group —
   * its Off | On is the group's own, as on its tile — so its "3 of 4 on" is
   * the group's, not just the members this scene happens to hold.
   */
  homeAccessories?: Parameters<typeof accessoryRowControl>[0][];
  /** Whether a row's accessory is on; null for one with no power to count. */
  power: (item: T) => boolean | null;
  /** How a group of these rows is drawn: its members' icon and colours. */
  look: (members: T[]) => { Icon: React.ComponentType<{ className?: string }>; colors: IconColor };
  writers?: AccessoryWriters;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const { sections, loose } = groupSceneMembers(items, groups);
  const toggle = (id: string) => setOpen(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  return (
    <ul className="mt-1 divide-y divide-border">
      {sections.map(({ group, members: inGroup }) => {
        const powered = (homeAccessories ? groupPower(group.id, groups, homeAccessories) : null)
          ?? inGroup.map(power).filter((v): v is boolean => v !== null);
        const on = powered.filter(Boolean).length;
        const count = powered.length > 0
          ? groupCount(on, powered.length)
          : `${inGroup.length} ${inGroup.length === 1 ? 'accessory' : 'accessories'}`;
        const isOpen = open.has(group.id);
        const { Icon, colors } = look(inGroup);
        return (
          <li key={group.id} data-testid="scene-member-group">
            <div className="flex min-h-[2.75rem] items-center gap-2.5 py-1.5 text-sm">
              {/* The row opens it; the Off | On beside it is a sibling, never inside. */}
              <button
                type="button"
                onClick={() => toggle(group.id)}
                aria-expanded={isOpen}
                aria-label={`${group.name}, ${count}`}
                className="-my-1 flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronRight
                  aria-hidden
                  className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-fast', isOpen && 'rotate-90')}
                />
                <span aria-hidden className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full', colors.bg, colors.text)}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{group.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{count}</span>
                </span>
              </button>
              {writers?.onGroupToggle && powered.length > 0 && (
                <PowerSegments
                  state={triState(on, powered.length)}
                  label={group.name}
                  onCheckedChange={(next) => writers.onGroupToggle?.(group.id, next)}
                  checkedColorClass={colors.switchBg}
                  pendingKey={groupKey(group.id)}
                  disabled={disabled}
                />
              )}
            </div>
            {/* Its accessories, under it: indented from a rule that drops from its icon. */}
            {isOpen && (
              <ul className="mb-1 ml-[2.5rem] divide-y divide-border border-l border-border pl-4">
                {inGroup.map(row)}
              </ul>
            )}
          </li>
        );
      })}
      {loose.map(row)}
    </ul>
  );
}

/** Each power-capable member of a group, on or off, read from the home's accessories. */
function groupPower(
  groupId: string,
  groups: MemberGroupRef[] | undefined,
  homeAccessories: Parameters<typeof accessoryRowControl>[0][],
): boolean[] | null {
  const group = groups?.find(g => g.id === groupId);
  if (!group) return null;
  const ids = new Set(group.accessoryIds.map(id => id.toLowerCase()));
  return homeAccessories
    .filter(a => a && ids.has(a.id.toLowerCase()))
    .map(a => accessoryRowControl(a))
    .filter((c): c is Extract<RowControl, { kind: 'power' }> => c?.kind === 'power')
    .map(c => c.on);
}

/** A two-way Homecast scene's one list: its heading, then its members in groups. */
function GroupedMemberList({ heading, members, groups, trailing, writers, disabled, row, Icon, colors, homeAccessories }: {
  heading: string;
  members: HomeActionMember[];
  homeAccessories?: Parameters<typeof accessoryRowControl>[0][];
  groups?: MemberGroupRef[];
  trailing?: React.ReactNode;
  writers?: AccessoryWriters;
  disabled?: boolean;
  row: (member: HomeActionMember) => React.ReactNode;
  /** The scene's icon and colours: what its members are. */
  Icon: LucideIcon;
  colors: IconColor;
}) {
  if (members.length === 0) return null;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <Heading>{heading} · {members.length}</Heading>
        {trailing}
      </div>
      <GroupedRows
        items={members}
        groups={groups}
        row={row}
        power={member => member.on ?? null}
        look={() => ({ Icon, colors })}
        writers={writers}
        disabled={disabled}
        homeAccessories={homeAccessories}
      />
    </div>
  );
}

/**
 * A one-way Homecast scene's button, made for what it does: see
 * SceneActionButtons.tsx. Anything without its own falls back to the plain
 * button that names the press.
 */
function HomeActionButton({ actionId, action, changing, included, running, runningLabel, disabled, onAct, colors, Icon }: {
  actionId: HomeActionId;
  action: HomeAction;
  changing: HomeActionMember[];
  /** Everything in the scene: what the blinds' window is drawn from. */
  included: HomeActionMember[];
  running: boolean;
  runningLabel: string;
  disabled?: boolean;
  onAct: () => void;
  colors: IconColor;
  Icon: LucideIcon;
}) {
  const { verb, what } = homeActionPressParts(actionId, action.turningOn, changing);
  const label = `${verb} ${what}`;
  const common = { label, runningLabel, running, disabled, onAct, colors, Icon };
  switch (actionId) {
    case 'locks':
    case 'security':
      return <SlideToAct {...common} hint={`Slide to ${verb.toLowerCase()} ${what}`} />;
    case 'blinds': {
      const openness = included.map(m => m.openness ?? 0);
      const notClosed = included.filter(m => (m.openness ?? 0) > 1);
      // On their way is the news while any are: the count below it does not
      // change until each blind lands.
      const moving = included.filter(m => m.covering?.moving);
      const opening = moving.filter(m => m.covering?.opening).length;
      const where = (m: HomeActionMember) => m.roomName || m.name;
      return (
        <WindowCard
          label={label}
          runningLabel={runningLabel}
          running={running}
          opening={!!action.turningOn}
          disabled={disabled}
          onAct={onAct}
          colors={colors}
          closed={included.length - notClosed.length}
          total={included.length}
          down={openness.length ? 100 - openness.reduce((a, b) => a + b, 0) / openness.length : 0}
          note={moving.length > 0 ? `${moving.length} ${opening === moving.length ? 'opening' : opening === 0 ? 'closing' : 'moving'}`
            : notClosed.length === 0 ? 'All closed'
            // The one blind not closed, in the same words as its row.
            : notClosed.length === 1 ? `${where(notClosed[0])} is ${(blindState(notClosed[0]) ?? 'open').toLowerCase()}`
            : notClosed.length === included.length ? 'All open'
            : `${notClosed.length} are open`}
        />
      );
    }
    case 'everything-off':
      return <RoundAction {...common} />;
    case 'climate-off':
      return <RoundAction {...common} cools />;
    default:
      return (
        <Button className="mt-4 w-full" disabled={disabled || running} onClick={onAct}>
          {running && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {running ? runningLabel : label}
        </Button>
      );
  }
}

const TWO_WAY: ReadonlySet<HomeActionId> = new Set<HomeActionId>(['lights', 'fans', 'switches']);

/** The Homecast scenes that open as their accessories' panel when those are all one kind. */
const PANEL_SCENES: ReadonlySet<HomeActionId> = new Set<HomeActionId>(['lights', 'fans', 'blinds', 'locks', 'climate-off']);

/** Sends a panel's writes through the dashboard's writer, one accessory at a time. */
function applyWrites(writers: AccessoryWriters | undefined, writes: Write[]) {
  if (!writers) return;
  for (const w of writes) writers.onWrite(w.accessoryId, w.characteristicType, w.value);
}

/**
 * A Homecast scene's sheet: what running it will do, and nothing to toggle.
 *
 * It was one "Includes" list with a switch on every row, and the switch meant
 * "in this scene" — blue and on beside a light that said Off, so it read as
 * the light's own switch, and nobody could tell what Off meant there (Rob,
 * 2026-12-03). So the sheet now says what a press does: a button that names
 * it ("Turn off 3 lights"), the accessories split into the ones it would
 * change and the ones already there, and, when there is nothing to change,
 * that in words instead of a greyed-out button. A two-way scene has Off | On
 * at the top and one list.
 *
 * Every row works its own accessory (Rob, 2026-12-04): a switch for its
 * power, "Lock" or "Open" for a lock or a blind. Those are the accessory's,
 * never "in this scene" — which accessories are in the scene is its own
 * screen, Choose Accessories, with ticks, reached from a word on the list's
 * heading: a rarer thing, one step further in.
 */
export function HomeActionDetailsDialog({
  open, onOpenChange, actionId, action, members, homeId, isViewOnly, running, runningText,
  onPress, onRun, onSetIncluded, isHidden, onToggleHidden, writers, groups, homeAccessories,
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
  /** Absent where accessories cannot be worked from here: the rows are then read-only. */
  writers?: AccessoryWriters;
  /** The home's accessory groups, which a two-way scene's list is arranged in. */
  groups?: MemberGroupRef[];
  /** The home's accessories, so a group row can count its whole group. */
  homeAccessories?: Parameters<typeof accessoryRowControl>[0][];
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

  // All one kind of accessory, and a scene that panel is for: the kind's panel
  // in place of the scene's own button (Rob, 2026-12-04). Switches & outlets,
  // Security and Everything off keep theirs — no panel of their kind exists.
  const byId = new Map((homeAccessories ?? []).map(a => [a.id.toLowerCase(), a]));
  const includedAccessories = included.map(m => byId.get(m.accessoryId.toLowerCase())).filter((a): a is NonNullable<typeof a> => !!a);
  const kind = PANEL_SCENES.has(actionId) && includedAccessories.length === included.length
    ? sceneKindOf(includedAccessories)
    : null;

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
            <DialogTitle className="text-lg leading-tight">Edit Accessories</DialogTitle>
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

  const row = (member: HomeActionMember, active: boolean, dot: boolean) => (
    <MemberRow key={member.accessoryId} member={member} active={active} dot={dot} writers={writers} disabled={blocked} />
  );
  const choose = members.length > 0 && onSetIncluded
    ? <LeftOut count={members.length - included.length} />
    : undefined;

  // The thing a press does, or why there is nothing to press.
  const control = kind ? (
    <SceneKindPanel
      kind={kind}
      name={HOME_ACTION_NAMES[actionId]}
      accessories={includedAccessories}
      write={(writes) => applyWrites(writers, writes)}
      disabled={blocked || !writers}
      power={action?.toggle ? {
        state: action.toggle.state,
        onChange: (next) => onRun(action, next),
        pendingKey: actionKey(actionId),
      } : undefined}
      // The scene's own press, where it is the one the panel's word makes:
      // Lock up locks, the climate scene turns off, Close all blinds closes.
      primary={action && !twoWay && !(actionId === 'blinds' && action.turningOn) ? {
        run: () => onPress(action),
        running,
        runningLabel: runningText ?? action.runningLabel,
      } : undefined}
      colors={colors}
    />
  ) : action?.toggle ? (
    <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-muted px-3 py-2.5">
      {/* The state only: the scene's name is the title right above. */}
      <p aria-live={running ? 'polite' : undefined} className="min-w-0 text-sm font-medium">
        {running && runningText ? runningText : action.subtitle}
      </p>
      <PowerSegments
        state={action.toggle.state}
        pendingKey={actionKey(actionId)}
        disabled={blocked}
        onCheckedChange={(next) => onRun(action, next)}
        label={HOME_ACTION_NAMES[actionId]}
        checkedColorClass={colors.switchBg}
      />
    </div>
  ) : action && (running || changing.length > 0) ? (
    <HomeActionButton
      actionId={actionId}
      action={action}
      changing={changing}
      included={included}
      running={running}
      runningLabel={runningText ?? action.runningLabel}
      disabled={blocked}
      onAct={() => onPress(action)}
      colors={colors}
      Icon={Icon}
    />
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
            {/* Only the name, ⋯ and ✕ stay put; the panel and the list under it
                scroll as one (Rob, 2026-12-04). */}
            <div className="shrink-0 px-5 pt-5 pb-1">
              <Header
                Icon={Icon}
                colors={colors}
                title={title}
                kind="Made by Homecast from this home's accessories"
                info={HOME_ACTION_ABOUT[actionId]}
                menu={
                  <SheetMenu
                    title={title}
                    tab={{ type: 'action', id: actionId, name: HOME_ACTION_NAMES[actionId], homeId }}
                    isHidden={isHidden}
                    onToggleHidden={onToggleHidden}
                    editAccessories={members.length > 0 && onSetIncluded ? () => setChoosing(true) : undefined}
                  />
                }
              />
            </div>

            <div key="scene" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 space-y-4">
              <div data-scene-sheet-control="">{control}</div>
              {twoWay || kind ? (
                <GroupedMemberList
                  heading={HOME_ACTION_TWO_WAY_HEADING}
                  members={included}
                  groups={groups}
                  trailing={choose}
                  writers={writers}
                  disabled={blocked}
                  row={member => row(member, true, false)}
                  Icon={Icon}
                  colors={colors}
                  homeAccessories={homeAccessories}
                />
              ) : (
                <>
                  <MemberGroup heading={words.will} members={changing} trailing={choose}>
                    {member => row(member, true, true)}
                  </MemberGroup>
                  <MemberGroup heading={words.already} members={settled} trailing={changing.length === 0 ? choose : undefined}>
                    {member => row(member, false, true)}
                  </MemberGroup>
                </>
              )}
              {/* Everything left out: no list to hang Choose on. */}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
