// One automation, as a row of the Automations list.
//
// Apple Home's automations and Homecast's share the list and the row. What
// tells them apart is a word under the name, not the picture the row leads
// with: that picture says *when* the automation runs, which is the thing you
// are scanning the list for.

import type React from 'react';
import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { Switch } from '@/components/ui/switch';
import {
  Activity, AlertTriangle, CircleDot, Clock, DoorOpen, EyeOff, Eye, Globe, Lock,
  MapPin, Power, Sunrise, Sunset, Thermometer, Users, WifiOff, Zap,
} from 'lucide-react';
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel,
  ContextMenuSeparator, ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { SET_AUTOMATION_ENABLED } from '@/lib/graphql/mutations';
import { GET_EXECUTION_HISTORY } from '@/lib/graphql/queries';
import { toast } from 'sonner';
import { ViewOnlyHomeDialog } from '@/components/shared/ViewOnlyHomeDialog';
import { useRelayCannotEdit } from '@/hooks/useRelayCannotEdit';
import { TileEditActions, HiddenLabel } from '@/components/shared/EditActions';
import { translateHomeKitError } from '@/lib/homekit-errors';
import type { HomeKitAutomation, SetAutomationEnabledResponse } from '@/lib/graphql/types';
import type { Automation } from '@/automation/types/automation';
import type { EntityNameSource } from '@/components/automation-editor/entity-labels';
import {
  runStatus, whenHomeKit, whenHomecast,
  type AutomationGlyph, type LastRun,
} from './summary';

const GLYPHS: Record<AutomationGlyph, React.ElementType> = {
  clock: Clock,
  sunrise: Sunrise,
  sunset: Sunset,
  location: MapPin,
  people: Users,
  webhook: Globe,
  motion: Activity,
  contact: DoorOpen,
  power: Power,
  climate: Thermometer,
  lock: Lock,
  offline: WifiOff,
  accessory: CircleDot,
  none: Zap,
};

interface AutomationCardProps {
  // Pass one or the other
  automation?: HomeKitAutomation;
  hcAutomation?: Automation;
  onClick: () => void;
  onUpdated?: () => void;
  onToggle?: (enabled: boolean) => void;
  /** Edit Layout is running: arrange it, don't operate it. */
  editMode?: boolean;
  /** This device hides by long press, not by right-click. See SceneCard. */
  touchMode?: boolean;
  isDarkBackground?: boolean;
  /**
   * Turned off for this home. Only rendered at all once something has revealed
   * it — Edit Layout on touch, Show Hidden Items on a desktop.
   */
  isHidden?: boolean;
  /** Absent where the layout cannot be written (a shared home, the tutorial). */
  onToggleHidden?: () => void;
  /**
   * The home's accessories and groups, to name what a Homecast trigger watches.
   * A Homecast automation stores ids only; an Apple Home one arrives with the
   * names already in it.
   */
  entityNames?: EntityNameSource;
  /** A fixed list (the tutorial): there is no run history behind it to ask for. */
  demo?: boolean;
}

interface TraceEntity { dataJson?: string | null; updatedAt?: string | null }

/** The newest stored run of a Homecast automation, if it has one. */
function lastRunOf(entities: TraceEntity[] | undefined): LastRun | null {
  const newest = entities?.[0];
  if (!newest) return null;
  try {
    const trace = JSON.parse(newest.dataJson || '{}') as { startedAt?: string; status?: string; blockedReason?: unknown };
    // A run that was blocked before it started did not run.
    if (trace.blockedReason) return null;
    const at = trace.startedAt || newest.updatedAt;
    if (!at) return null;
    return { at, failed: trace.status === 'error' || trace.status === 'timeout' };
  } catch {
    return null;
  }
}

export function AutomationCard({
  automation, hcAutomation, onClick, onUpdated, onToggle, isDarkBackground,
  editMode, touchMode, isHidden, onToggleHidden, entityNames, demo,
}: AutomationCardProps) {
  const isHomeKit = !!automation;
  const [optimisticEnabled, setOptimisticEnabled] = useState<boolean | null>(null);
  const [setEnabled] = useMutation<SetAutomationEnabledResponse>(SET_AUTOMATION_ENABLED);

  // Only HomeKit automations live in the HomeKit database — Homecast ones are
  // ours and stay editable whatever access the relay has in Apple Home.
  const [viewOnlyOpen, setViewOnlyOpen] = useState(false);
  const relayCannotEdit = useRelayCannotEdit(isHomeKit ? automation.homeId : undefined);

  // Normalize data from either type
  const name = isHomeKit ? automation.name : (hcAutomation?.name || 'Unnamed automation');
  const rawEnabled = isHomeKit ? automation.isEnabled : (hcAutomation?.enabled ?? true);
  const isEnabled = optimisticEnabled ?? rawEnabled;

  const when = useMemo(
    () => (isHomeKit ? whenHomeKit(automation.trigger) : whenHomecast(hcAutomation?.triggers, entityNames)),
    [isHomeKit, automation, hcAutomation, entityNames],
  );

  // Apple Home reports when an automation last fired. Homecast keeps a trace of
  // every run instead, which is also the only place a failure is recorded.
  const { data: runs } = useQuery<{ hcExecutionTraces: TraceEntity[] }>(GET_EXECUTION_HISTORY, {
    variables: { automationId: hcAutomation?.id, limit: 1 },
    skip: isHomeKit || !hcAutomation?.id || !!demo,
    fetchPolicy: 'cache-and-network',
    errorPolicy: 'ignore',
  });
  const lastRun: LastRun | null = isHomeKit
    ? (automation.lastFireDate ? { at: automation.lastFireDate } : null)
    : lastRunOf(runs?.hcExecutionTraces);
  const status = runStatus(isEnabled, lastRun, new Date());
  const engine = isHomeKit ? 'Apple Home' : 'Homecast';

  const handleToggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isHomeKit && relayCannotEdit) { setViewOnlyOpen(true); return; }

    const newEnabled = !isEnabled;
    setOptimisticEnabled(newEnabled);

    if (isHomeKit) {
      try {
        await setEnabled({
          variables: { automationId: automation.id, enabled: newEnabled, homeId: automation.homeId },
        });
        onUpdated?.();
      } catch (error) {
        console.error('Failed to toggle automation:', error);
        setOptimisticEnabled(null);
        toast.error('Could not update automation', { description: translateHomeKitError(error) });
      }
    } else {
      onToggle?.(newEnabled);
    }
  };

  // The switch is the only colour in a row, so on and paused read at a glance.
  // A paused row keeps its words legible and just steps back; a hidden one is
  // the stronger statement and wins, so the two never stack into one opacity.
  const ink = isDarkBackground
    ? { name: isEnabled ? 'text-white' : 'text-white/65', when: isEnabled ? 'text-white/80' : 'text-white/60', meta: 'text-white/60', glyph: isEnabled ? 'bg-white/[0.12] text-white' : 'bg-white/[0.07] text-white/60', hover: '[@media(hover:hover)]:hover:bg-white/[0.06]', warning: 'text-amber-300' }
    : { name: isEnabled ? 'text-foreground' : 'text-muted-foreground', when: 'text-muted-foreground', meta: 'text-muted-foreground', glyph: isEnabled ? 'bg-black/[0.06] text-foreground' : 'bg-black/[0.04] text-muted-foreground', hover: '[@media(hover:hover)]:hover:bg-black/[0.04]', warning: 'text-amber-700' };
  const Glyph = GLYPHS[when.glyph];

  // A revealed row is also marked `data-hidden-item` (below), which is what
  // fades it out when the reveal ends — `[data-hidden-exiting]` in index.css.
  const card = (
    <div
      className={`automation-row relative rounded-[1.3rem] px-4 py-3 ${editMode ? '' : `cursor-pointer ${ink.hover}`} transition-[background-color,opacity] duration-200 ${isHidden ? 'opacity-40' : ''}`}
      {...(isHidden ? { 'data-hidden-item': 'true' } : {})}
      onClick={editMode ? undefined : onClick}
      data-enabled={isEnabled ? 'true' : 'false'}
      data-testid={isHomeKit ? `automation-${automation.id}` : `hc-automation-${hcAutomation?.id}`}
    >
      <span
        aria-hidden
        className={`automation-row__glyph flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors duration-300 ${ink.glyph}`}
        data-glyph={when.glyph}
      >
        <Glyph className="h-[1.05rem] w-[1.05rem]" strokeWidth={1.8} />
      </span>

      <div className="automation-row__text min-w-0">
        <div className="automation-row__name min-w-0">
          {/* Wraps rather than truncating — automation names are frequently
              descriptive ("Turn off the heating when a window opens") and a
              single ellipsed line made them unreadable. */}
          <div
            title={name}
            className={`text-sm font-semibold break-words transition-colors duration-300 ${ink.name}`}
          >
            {name}
          </div>
          <div className={`automation-row__engine text-xs ${ink.meta}`}>{engine}</div>
        </div>
        <div className={`automation-row__when text-xs break-words transition-colors duration-300 ${ink.when}`}>
          {when.text}
        </div>
        <div className={`automation-row__meta ${status.tone === 'warning' ? ink.warning : ink.meta}`}>
          <span className={`automation-row__engine-inline ${ink.meta}`}>{engine} · </span>
          {status.tone === 'warning' && <AlertTriangle aria-hidden className="mr-1 inline h-[0.8rem] w-[0.8rem] -translate-y-px" />}
          <span data-testid="automation-run-status">{status.text}</span>
        </div>
      </div>

      {/* Enabling an automation is operating it, not arranging it — and the
          switch sits exactly where a mis-grab on the way to a drag lands. */}
      {!editMode && (
        // `flex`, not a bare div: `Switch` is `inline-flex`, so a block
        // wrapper gives it a text line box and drops it onto the baseline
        // a couple of pixels off its own centre.
        <div className="flex shrink-0 items-center" onClick={handleToggle}>
          <Switch
            checked={isEnabled}
            aria-label={name}
            uncheckedColorClass={isDarkBackground ? 'bg-white/20' : undefined}
          />
        </div>
      )}

      {/* Stops click-through to onClick — portals bubble through the React tree,
          so a click inside the dialog would otherwise open the detail view.
          Mounted only while open: there is one row per automation. */}
      {viewOnlyOpen && isHomeKit && (
        <div onClick={(e) => e.stopPropagation()}>
          <ViewOnlyHomeDialog open onOpenChange={setViewOnlyOpen} homeId={automation.homeId} subject="automation" />
        </div>
      )}
    </div>
  );

  /*
   * The wrapper is unconditional, and only the badges are behind `editMode`.
   * Edit Layout can now be entered by the very drag that is picking this row
   * up, so the mode flips *mid-gesture* — and swapping element trees at that
   * moment would remount the node dnd-kit is tracking. Same rule as SceneCard.
   *
   * `TileEditActions` renders outside the row rather than inside it, for two
   * reasons that both bite: the dimming applied to a hidden row would grey out
   * the button that brings it back, and a button inside the drag handle turns
   * every tap into a long-press race (see EditActions). The caller wraps this
   * whole thing in DragHandleArea, so "outside the row" is what keeps the
   * badge a sibling of the handle rather than a descendant.
   *
   * The wiggle stays on its own element so it doesn't move the edit badge or
   * compete with the transform used by the surrounding drag handle.
   */
  // The same condition TileEditActions renders an "Unhide" badge under, named
  // once so the pill below and the badge cannot both appear.
  const unhideOffered = !!(editMode && onToggleHidden);

  const editable = (
    <div className="relative">
      <div
        className={editMode ? 'wiggle' : ''}
        style={editMode
          ? ({ '--wiggle-offset': `${((automation?.id ?? hcAutomation?.id ?? 'a').charCodeAt(0) % 5) * 0.05}deg` } as React.CSSProperties)
          : undefined}
      >
        {card}
      </div>
      {/* The fallback only — not an `editMode` guard, which would leave the
          desktop reveal (Show Hidden Items, never a mode) showing a dimmed row
          with nothing saying why. It stands down exactly when the Unhide badge
          takes over, because the pill is centred and sat across the
          automation's own name. See homecast-cloud#160. */}
      {isHidden && !unhideOffered && <HiddenLabel />}
      {/* Gated by `visible` so it can animate away — see SceneCard. */}
      <TileEditActions
        visible={!!(editMode && onToggleHidden)}
        action={onToggleHidden
          ? { kind: 'hide', isHidden: !!isHidden, onToggle: onToggleHidden, name }
          : null}
        // Automations are not a PinnedTab type, so there is no pin to offer.
        tab={null}
      />
    </div>
  );

  // Right-click only, exactly as SceneCard and ActionCard do it. On touch the
  // long press that would open this lifts the row into Edit Layout instead,
  // and an open Radix menu puts `pointer-events: none` on the body — which
  // would kill the drag that press just started.
  if (editMode || touchMode || !onToggleHidden) return editable;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{editable}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <ContextMenuLabel className="text-xs font-normal text-muted-foreground">
          {name}
        </ContextMenuLabel>
        <ContextMenuSeparator />
        {/* Desktop never enters Edit Layout, so this is the whole of hiding
            here. Unhide is reachable because Show Hidden Items puts the row
            back on screen to be right-clicked — without that half, hiding from
            a desktop would be a one-way door. */}
        <ContextMenuItem onClick={onToggleHidden}>
          {isHidden ? <Eye className="mr-2 h-4 w-4" /> : <EyeOff className="mr-2 h-4 w-4" />}
          {isHidden ? 'Unhide Automation' : 'Hide Automation'}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
