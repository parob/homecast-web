// Unified automation card — used for both HomeKit and Homecast automations
// Identical style, differentiated only by a subtle outline icon

import type React from 'react';
import { useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { Switch } from '@/components/ui/switch';
import { Trash2, EyeOff, Eye, ChevronRight } from 'lucide-react';
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel,
  ContextMenuSeparator, ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { AutomationTriggerSummary } from './AutomationTriggerSummary';
import { SET_AUTOMATION_ENABLED } from '@/lib/graphql/mutations';
import { toast } from 'sonner';
import { ViewOnlyHomeDialog } from '@/components/shared/ViewOnlyHomeDialog';
import { useRelayCannotEdit } from '@/hooks/useRelayCannotEdit';
import { TileEditActions, HiddenLabel } from '@/components/shared/EditActions';
import { translateHomeKitError } from '@/lib/homekit-errors';
import type { HomeKitAutomation, SetAutomationEnabledResponse } from '@/lib/graphql/types';
import type { Automation } from '@/automation/types/automation';
import { countEffectiveActions } from '@/automation/trigger-branches';

interface AutomationCardProps {
  // Pass one or the other
  automation?: HomeKitAutomation;
  hcAutomation?: Automation;
  /** Absent where the card does not open — a Homecast automation on a share link. */
  onClick?: () => void;
  onUpdated?: () => void;
  onToggle?: (enabled: boolean) => void;
  /** Edit Layout is running: arrange it, don't operate it. */
  editMode?: boolean;
  /** This device hides by long press, not by right-click. See SceneCard. */
  touchMode?: boolean;
  onDelete?: () => void;
  compact?: boolean;
  isDarkBackground?: boolean;
  /**
   * Turned off for this home. Only rendered at all once something has revealed
   * it — Edit Layout on touch, Show Hidden Items on a desktop.
   */
  isHidden?: boolean;
  /** Absent where the layout cannot be written (a shared home, the tutorial). */
  onToggleHidden?: () => void;
  /** Shown on or off, never switched: a share link's page. */
  readOnly?: boolean;
}

export function AutomationCard({ automation, hcAutomation, onClick, onUpdated, onToggle, onDelete, compact, isDarkBackground, editMode, touchMode, isHidden, onToggleHidden, readOnly }: AutomationCardProps) {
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

  // Counted past the per-trigger `choose` the serializer folds branches into.
  // Reading the top-level list straight described a two-branch automation as
  // "2 triggers, 1 action" — the wrapper, not the work.
  const triggerCount = hcAutomation?.triggers?.length ?? 0;
  const actionCount = countEffectiveActions(hcAutomation?.actions);
  const subtitle = isHomeKit
    ? undefined // rendered by AutomationTriggerSummary
    : `${triggerCount} trigger${triggerCount !== 1 ? 's' : ''}, ${actionCount} action${actionCount !== 1 ? 's' : ''}`;

  const handleToggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (readOnly) return;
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

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isHomeKit && relayCannotEdit) { setViewOnlyOpen(true); return; }
    onDelete?.();
  };

  // Keep the enabled/disabled colours, painted on the card itself. Automations
  // sit on a solid dialog surface, so there is no backdrop to blur here.
  const colorClass = isEnabled
    ? 'bg-blue-200/75'
    : (isDarkBackground ? 'bg-black/20' : 'bg-slate-100/80');

  // Ring stays mounted and only recolours — an inset box-shadow can't
  // interpolate to `none`, so removing the class would snap. Matches WidgetWrapper.
  const borderClass = !isEnabled
    ? `ring-1 ring-inset ${isDarkBackground ? 'ring-transparent' : 'ring-slate-200'}`
    : '';
  const darkTextClass = !isEnabled && isDarkBackground
    ? '[&_h3]:!text-white [&_p]:!text-white/70 [&_span]:!text-white/70'
    : '';

  // When enabled: solid blue bg → dark text (same as widgets). When disabled on dark bg: white text.
  const textClass = (isDarkBackground && !isEnabled) ? 'text-white' : '';
  const subtextClass = (isDarkBackground && !isEnabled) ? 'text-white/60' : 'text-muted-foreground';
  // One opacity, not two: a hidden card that is also disabled would otherwise
  // carry `opacity-40` and `opacity-60` at once and read as whichever Tailwind
  // happened to order last. Hidden is the stronger statement, so it wins.
  const dimClass = isHidden ? 'opacity-40' : (!isEnabled ? 'opacity-60' : '');
  // A revealed card is also marked `data-hidden-item` (below), which is what
  // fades it out when the reveal ends — `[data-hidden-exiting]` in index.css.
  const card = (
    <div
      className={`relative rounded-2xl h-fit shadow-sm ${editMode || !onClick ? '' : 'cursor-pointer'} transition-[background-color,box-shadow,opacity] duration-300 ${colorClass} ${borderClass} ${darkTextClass} ${dimClass}`}
      {...(isHidden ? { 'data-hidden-item': 'true' } : {})}
      onClick={editMode ? undefined : onClick}
      data-testid={isHomeKit ? `automation-${automation.id}` : `hc-automation-${hcAutomation?.id}`}
    >
      {/* One painted surface keeps names and switches visible in iOS WebKit:
          many separately composited blur layers in this scrolling dialog can
          cover their foreground content after the opening animation. */}
      {/* Content */}
      {/* Fixed floors: this padding is what separates the icon and the toggle
          from the card edge, and rem units shrank it exactly at the text sizes
          where the card was already tightest. */}
      <div className={compact ? 'p-[max(0.625rem,12px)]' : 'p-[max(1rem,18px)]'}>
        {/* items-start, not items-center: the name wraps to as many lines as it
            needs, and centring the icon/controls against a 3-line name looks off. */}
        <div className={`flex items-start justify-between ${compact ? 'gap-1.5' : 'gap-2'}`}>
          <div className={`flex items-start min-w-0 ${compact ? 'gap-1.5' : 'gap-2.5'}`}>
            {/* Logo icon — only differentiator */}
            <img
              src={isHomeKit ? '/homekit_logo.png' : '/icon-192.png'}
              alt={isHomeKit ? 'HomeKit' : 'Homecast'}
              // Matches the accessory tiles: these sit in the same grid, and a
              // smaller icon here read as a different, lesser kind of card.
              className={`${compact ? 'h-8 w-8' : 'h-9 w-9'} shrink-0 rounded-md`}
            />
            <div className="min-w-0 flex-1">
              {/* Wraps rather than truncating — automation names are frequently
                  descriptive ("Turn off the heating when a window opens") and a
                  single ellipsed line made them unreadable. */}
              <div
                title={name}
                className={`${compact ? 'text-xs' : 'text-sm'} font-medium break-words ${textClass}`}
              >
                {name}
              </div>
              <div className={`${compact ? 'text-[10px]' : 'text-xs'} break-words ${subtextClass}`}>
                {isHomeKit && automation.trigger ? (
                  <AutomationTriggerSummary trigger={automation.trigger} compact automationName={automation.name} />
                ) : (
                  subtitle
                )}
              </div>
            </div>
          </div>
          {/* Enabling an automation is operating it, not arranging it — and the
              switch sits exactly where a mis-grab on the way to a drag lands.

              The height is the icon's, and it is what centres the switch. The
              row above is `items-start` on purpose, so without a height of its
              own this group shrink-wraps the switch and pins it to the top of
              the row — leaving it ~5px above the middle of every card whose
              name fits on one line, which is nearly all of them. Matching the
              icon centres it against the card in that case and keeps it beside
              the icon when a long name wraps, which is what `items-start` is
              there to protect. */}
          {/* One trailing group, so `justify-between` pins it to the right edge
              whatever the name's length — a third flex child would float in the
              leftover space instead. The switch and the delete button stop
              propagation themselves; the group does not, so a tap on the
              chevron still reaches the card's onClick. */}
          <div className={`flex items-center gap-1 shrink-0 ${compact ? 'h-8' : 'h-9'}`}>
            {!editMode && (
              // `flex`, not a bare div: `Switch` is `inline-flex`, so a block
              // wrapper gives it a text line box and drops it onto the baseline
              // a couple of pixels off its own centre.
              <div className="flex items-center" onClick={handleToggle}>
                <Switch checked={isEnabled} disabled={readOnly} className={compact ? 'scale-90' : ''} />
              </div>
            )}
            {onDelete && !editMode && !readOnly && (
              <button
                type="button"
                onClick={handleDelete}
                className={`p-1 rounded-md transition-colors ${isDarkBackground ? 'hover:bg-white/10 text-white/20 hover:text-red-400' : 'hover:bg-muted text-muted-foreground/20 hover:text-red-500'}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            {/* On touch nothing else says the card opens: the pointer cursor is
                a hover cue, and a switch on the right makes it read as a
                settings row. A disclosure chevron is what iOS uses for "this
                opens". A desktop has the cursor and the right-click menu; there
                it would only be clutter. */}
            {touchMode && !editMode && onClick && (
              <ChevronRight
                aria-hidden
                className={`h-4 w-4 shrink-0 ${isDarkBackground ? 'text-white/40' : 'text-muted-foreground/50'}`}
              />
            )}
          </div>
        </div>
      </div>

      {/* Stops click-through to onClick — portals bubble through the React tree,
          so a click inside the dialog would otherwise open the detail view.
          Mounted only while open: there is one card per automation. */}
      {viewOnlyOpen && isHomeKit && (
        <div onClick={(e) => e.stopPropagation()}>
          <ViewOnlyHomeDialog open onOpenChange={setViewOnlyOpen} homeId={automation.homeId} subject="automation" />
        </div>
      )}
    </div>
  );

  /*
   * The wrapper is unconditional, and only the badges are behind `editMode`.
   * Edit Layout can now be entered by the very drag that is picking this card
   * up, so the mode flips *mid-gesture* — and swapping element trees at that
   * moment would remount the node dnd-kit is tracking. Same rule as SceneCard.
   *
   * `TileEditActions` renders outside the card rather than inside it, for two
   * reasons that both bite: the dimming applied to a hidden card would grey out
   * the button that brings it back, and a button inside the drag handle turns
   * every tap into a long-press race (see EditActions). The caller wraps this
   * whole thing in DragHandleArea, so "outside the card" is what keeps the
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
          desktop reveal (Show Hidden Items, never a mode) showing a dimmed card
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
  // long press that would open this lifts the card into Edit Layout instead,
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
            here. Unhide is reachable because Show Hidden Items puts the card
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
