import { useAppTheme } from '@/contexts/ThemeContext';
import { isAppleClimate, isTallAppleTile, applePanelFill, appleDiscColor } from '@/lib/app-theme';
import { AppleGlyph, AppleTile } from './shared/AppleTile';
import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, memo, useState } from 'react';
import { requestAccessoryRefresh } from '@/lib/accessoryRefresh';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuItem,
} from '@/components/ui/context-menu';
import { Trash2, Eye, EyeOff, Share2, Bug, Pencil, Tag, LineChart, Check, House } from 'lucide-react';
import { useLayoutEdit } from '@/contexts/LayoutEditContext';
import { useDeveloperMode } from '@/contexts/DeveloperModeContext';
import { PinTabMenuItem } from '@/components/shared/PinTabMenuItem';
import { TileEditActions, HiddenLabel, type PrimaryEditAction, type SizeEditAction } from '@/components/shared/EditActions';
import type { PinnedTab } from '@/lib/pinned-tabs';
import { useVirtualAccessoryEditor, useVirtualAccessoryRemover } from './VirtualAccessoryEditContext';
import { AnimatedCollapse } from '@/components/ui/animated-collapse';
import { ScrollArea } from '@/components/ui/scroll-area';
import type { HomeKitAccessory } from '@/lib/graphql/types';
import { getDisplayName } from '@/lib/graphql/types';
import { getAllCharacteristics, formatCharacteristicType, formatCharacteristicValue, getAccessoryDisplayName, ServiceType } from './types';
import { getIconColor, IconStyle, IconColor, DEFAULT_ICON_COLOR } from './iconColors';
import { PendingRing } from './shared/PendingRing';
import { PanelReading, TileNameAndReading, type TileReading } from './shared/TileReading';
import { accessoryKey } from '@/lib/pending-writes';
import { useDragHandle } from '@/components/shared/SortableItem';
import { useIsMobile, useIsPhone } from '@/hooks/use-mobile';
import { useAppleMac } from '@/hooks/useAppleMac';
import { useDeals } from '@/contexts/DealsContext';
import { useHistory } from '@/contexts/HistoryContext';
import { useAppleHomeShow } from '@/contexts/AppleHomeShowContext';
import { isTileAccessory } from '@/lib/apple-home/tile-rooms';
import { usePinnedTabs } from '@/contexts/PinnedTabsContext';
import { WidgetWrapper } from './WidgetWrapper';
import { ExpandedActionMenu, type ExpandedAction } from './ExpandedActionMenu';
import { AppleSettingsSheet } from './AppleSettingsSheet';
import { launchAgent, useAgentAvailable, type AgentLaunch } from '@/lib/agent-launch';
import { AgentIcon } from '@/components/icons/AgentIcon';
import { dismissExpandedOverlays, useExpandedOverlayWidth } from '@/components/shared/ExpandedOverlay';
import { WIDGET_SIZE_LABELS, type WidgetSize } from '@/lib/widget-sizes';
import { useTileTone } from './useTileTone';

// Context for passing widget colors to child components
export interface WidgetColorContextType {
  colors: IconColor;
  isOn: boolean;
  iconStyle: IconStyle;
  /** True when the card renders inside an ExpandedOverlay — child controls size up */
  expanded: boolean;
  /** True when the hero sits in the narrow landscape slot beside its secondaries */
  heroDense: boolean;
  /**
   * True when the tile's fill is dark enough that its content needs white ink.
   *
   * Published here because it can no longer be re-derived: it used to be
   * `!isOn && isDarkBackground`, which every control that needed it computed
   * for itself. Now it depends on the fill's actual luminance, so there is one
   * answer and children read it rather than guessing.
   */
  onDark: boolean;
  /**
   * The tile's accessory in the pending-write registry, so a control inside
   * it can show the same "on its way" as the ring round its icon.
   */
  pendingKey?: string;
  /**
   * The control is being drawn as the tile's icon (the Apple Home theme), so
   * it is a bare press target rather than the words Off | On.
   */
  iconControl?: boolean;
  /**
   * Inside an open panel laid out as one tall control (`panel="tall"`): the
   * controls under it take their large size.
   */
  tallPanel?: boolean;
  /** Inside an opened accessory in the Apple Home theme. */
  applePanel?: boolean;
  /** What it is, for that theme's own icons. */
  appleType?: string | null;
  /**
   * How that theme draws an Off | On: as the icon at the foot of the bar, as a
   * slab of its own, or as a round button under a dial.
   */
  appleSwitch?: 'bar' | 'slab' | 'round';
}

/** A tall panel's width, phone and desktop alike: one column, as designed. */
const TALL_PANEL_WIDTH = 330;
/** The Home app's card: 375pt, and 77% of that on a Mac, where the whole app is drawn smaller. */
const APPLE_PANEL_WIDTH = { phone: 375, desktop: 289 };

export const WidgetColorContext = createContext<WidgetColorContextType>({
  colors: DEFAULT_ICON_COLOR,
  isOn: false,
  iconStyle: 'standard',
  expanded: false,
  heroDense: false,
  onDark: false,
});

export const useWidgetColors = () => useContext(WidgetColorContext);

// Context for view-only interaction — shared views provide this so WidgetCard
// can show feedback when disabled controls are clicked (without modifying 25 widget files)
export interface WidgetInteractionContextType {
  disabled?: boolean;
  onDisabledClick?: () => void;
}

export const WidgetInteractionContext = createContext<WidgetInteractionContextType>({});

interface WidgetCardProps {
  title: string;
  subtitle?: React.ReactNode;
  /**
   * What the accessory is doing now, as the tile's largest words — see
   * shared/TileReading. Given, it replaces `subtitle` on the tile (not in the
   * open panel, which keeps the sentence). Left out, the tile shows the
   * subtitle as before: for things with no state to report, like a button.
   */
  reading?: TileReading;
  /**
   * How the open panel is laid out. `tall` is the chosen design (Rob,
   * 2026-12-04, "A · One tall control"): the name and room at the top with ⋯
   * for Analytics and the rest, the reading large and centred, the hero under
   * it, then the widget's own power control, large, then its children.
   * Lights, fans, locks, thermostats and blinds use it; left out, the panel is
   * laid out as before.
   */
  panel?: 'tall';
  /** The reading a tall panel shows, where it differs from the tile's. */
  panelReading?: TileReading;
  icon: React.ReactNode;
  isOn?: boolean;
  isReachable?: boolean;
  /**
   * Replace the palette this card would pick from its serviceType.
   *
   * For a state the accessory's own colour cannot express — a timer that has
   * just run out turns the whole tile green. Colour only: animating transform
   * or opacity on an ancestor of a backdrop-filter element switches the glass
   * off, so a tile can be recoloured but never animated.
   */
  colorOverride?: IconColor;
  /**
   * The icon is saying something needs you — an unlocked lock — so it is drawn
   * at full strength even though the tile is off. Off icons are otherwise
   * faded, which would turn the warning into a muddy tint.
   */
  iconNeedsYou?: boolean;
  headerAction?: React.ReactNode;
  children?: React.ReactNode;
  childrenVisible?: boolean;
  /** Content that renders outside the collapsed area, can overflow the card bounds */
  overlayContent?: React.ReactNode;
  /**
   * Device-specific primary control (a brightness bar, a temperature dial)
   * shown only in the expanded overlay, where there is room for it to be the
   * thing you reach for. `children` become the secondary controls beside it.
   */
  hero?: React.ReactNode;
  /** Camera background plus an in-flow age label; never behind expanded controls. */
  collapsedPreview?: React.ReactNode;
  /**
   * The preview is the whole card and says its own name (a Homecast tile):
   * the card's name is not written over it.
   */
  previewBare?: boolean;
  /**
   * How many grid cells this tile occupies (see lib/widget-sizes.ts).
   *
   * The card's side of it is small and entirely visual: it fills its area
   * rather than hugging its content, and `collapsedPreview` gets the whole
   * card instead of the header's right-hand corner. Which sizes exist, which
   * this widget may take and where the choice is stored all live outside.
   */
  size?: WidgetSize;
  /**
   * The sizes this widget may be set to right now, in menu order. Fewer than
   * two means there is no choice and no control is offered.
   */
  sizeOptions?: WidgetSize[];
  onSizeChange?: (size: WidgetSize) => void;
  /**
   * 'bar' is a tall drag control that wants a narrow column; 'block' is a
   * square-ish control (a dial) that needs width in both orientations.
   */
  heroShape?: 'bar' | 'block';
  /**
   * Forces the hero to sit above its controls rather than alongside them.
   *
   * Landscape normally stands a hero beside the secondaries, which is right for
   * a tall bar in a short panel. A wide hero cannot do that without taking the
   * width its controls need — the thermostat's dial left the mode row as
   * "H…", "C…", "A…". Widgets whose hero is wide say so here.
   */
  heroStack?: boolean;
  /**
   * Lay the expanded card's chrome OVER the hero instead of above and below it.
   *
   * For a hero that is the whole point of the panel — a camera's live view —
   * on a screen too short to stack a header, the image and an action row. The
   * header and actions become one translucent bar across the top of the image,
   * and the hero gets the card's whole height rather than what is left of it.
   * Only the caller knows its hero can carry chrome legibly, so nobody gets
   * this by default.
   */
  heroImmersive?: boolean;
  /** The whole opened view in the Apple Home theme, for an accessory that is not a card there. */
  appleView?: (actions: ExpandedAction[]) => React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  accessory?: HomeKitAccessory;
  /**
   * The device is mid-transition on its own account, beyond any write we are
   * still waiting on.
   *
   * The pending ring answers "has the relay taken this yet", which for a lamp
   * is the whole of the wait. A blind is different: the write is confirmed in
   * milliseconds and then the motor turns for another half a minute, and for
   * all of that the tile looked idle. Widgets that know their device is still
   * going say so here, and the same ring covers both halves of the wait.
   *
   * ORed with the registry rather than replacing it — see the call site.
   */
  busy?: boolean;
  compact?: boolean;
  onExpandToggle?: () => void;
  /** Callback to show debug info for this accessory (admin only) */
  onDebug?: () => void;
  serviceType?: ServiceType | string | null;
  iconStyle?: IconStyle;
  /**
   * How far on this accessory is, 0-1 — a light's brightness, a blind's
   * openness, a fan's speed. The tile's colour is painted in proportion to it.
   *
   * Leave undefined (or pass null) for anything with no such notion — a lock, a
   * switch, a bulb that cannot dim — and the tile paints at full strength when
   * on, exactly as every tile did before.
   */
  intensity?: number | null;
  /** When true, disables hover effects and interactivity (for drag mode) */
  editMode?: boolean;
  /** When true, widget is expanded and should float above others with glow effect */
  expanded?: boolean;
  /** Current edit mode type for showing appropriate visibility icon */
  editModeType?: 'ui' | null;
  /** Whether device is hidden in UI */
  isHiddenUi?: boolean;
  /** When true, reduces padding between header and content */
  tightContent?: boolean;
  /** Custom background class when widget is off (overrides default bg-muted/30) */
  offBgClass?: string;
  /** When true, allows title to wrap onto two lines instead of truncating */
  multiLineTitle?: boolean;
  /** Home name for tooltip display */
  homeName?: string;
  /** When true, disables tooltip (e.g., when any item is being dragged) */
  disableTooltip?: boolean;
  /** Callback to remove accessory from collection/group */
  onRemove?: () => void;
  /** Edit the accessory itself, for accessories we own rather than HomeKit. */
  onEdit?: () => void;
  editLabel?: string;
  /**
   * What Agent is opened with from this card, in place of words that name the
   * accessory: a tile hands over itself. Also puts the action in the
   * right-click menu, beside Edit. Shown only where there is an Agent.
   */
  agentAction?: { label: string; launch: AgentLaunch };
  /** Label for remove action (e.g., "Remove from Collection", "Remove from Group") */
  removeLabel?: string;
  /** Callback to hide accessory */
  onHide?: () => void;
  /** Label for hide action (e.g., "Hide from Room") */
  hideLabel?: string;
  /** Whether the accessory is currently hidden */
  isHidden?: boolean;
  /** Whether hidden items are currently being shown */
  showHiddenItems?: boolean;
  /** Callback to toggle showing hidden items */
  /** Callback to share this accessory */
  onShare?: () => void;
  /** When true, controls are disabled and show as view-only */
  disabled?: boolean;
  /** Location subtitle (e.g., "Home · Room") shown after main subtitle in collections */
  locationSubtitle?: string;
}

export const WidgetCard = memo(React.forwardRef<HTMLDivElement, WidgetCardProps>(({
  title,
  subtitle,
  reading,
  panel,
  panelReading,
  icon,
  isOn = false,
  isReachable = true,
  colorOverride,
  iconNeedsYou = false,
  headerAction,
  children,
  childrenVisible,
  overlayContent,
  hero,
  collapsedPreview,
  previewBare,
  size = 'regular',
  sizeOptions,
  onSizeChange,
  heroShape = 'bar',
  heroStack,
  heroImmersive,
  appleView,
  className = '',
  style,
  accessory,
  busy,
  compact = false,
  onExpandToggle,
  onDebug,
  serviceType,
  iconStyle = 'standard',
  intensity,
  editMode = false,
  expanded = false,
  editModeType,
  isHiddenUi = false,
  tightContent = false,
  offBgClass,
  multiLineTitle = false,
  homeName,
  disableTooltip = false,
  onRemove,
  onEdit,
  editLabel,
  agentAction,
  removeLabel,
  onHide,
  hideLabel,
  isHidden = false,
  showHiddenItems,
  onShare,
  disabled = false,
  locationSubtitle,
}, ref) => {
  // Read interaction context (provided by shared views for view-only mode)
  const interactionCtx = useContext(WidgetInteractionContext);
  const { historyAvailable, openHistory } = useHistory();
  const appleHomeShow = useAppleHomeShow();
  const canShowHistory = !!accessory && historyAvailable(accessory);
  // Read from context rather than adding a prop: there are 28 widget
  // components forwarding WidgetProps, and threading one through all of them
  // is how the last menu item ended up wired in exactly one place. It also
  // keeps the item off AccessoryWidget's hand-written memo comparator, where a
  // forgotten prop silently stops the tile re-rendering.
  const { isTracked, openPriceHistory } = useDeals();
  const canShowPrices = !!accessory && isTracked(accessory);
  const agentAvailable = useAgentAvailable();

  const effectiveDisabled = disabled || interactionCtx.disabled || false;
  const effectiveOnDisabledClick = interactionCtx.onDisabledClick;

  const appleHome = useAppTheme() === 'apple-home';
  // `isReachable` here is already the derived value — useHomeKitData overrides
  // HomeKit's framework flag with value-presence before accessories hit the
  // cache. Widgets just read it as-is.
  // When not responding, default to off state visually
  const effectiveCompact = compact;
  const showTilePreview = !!collapsedPreview && !expanded;
  // The Home app leaves an accessory that is not responding as it last was, and marks it.
  const effectiveIsOn = isReachable || appleHome ? isOn : false;
  const effectiveOnExpandToggle = onExpandToggle;

  // Apple Home reads characteristic values on-demand when it shows a tile.
  // Mirror that: if a tile mounts looking stale, nudge HomeKit to re-read.
  // The scheduler enforces a per-accessory cooldown + global concurrency cap
  // so this is cheap even on a 50-tile dashboard.
  const accessoryId = accessory?.id;
  // homeId is not optional in practice: the server routes this to a relay by
  // home, and without it the request is unaddressable and returns NO_DEVICE.
  const accessoryHomeId = accessory?.homeId;
  useEffect(() => {
    if (!accessoryId || isReachable !== false) return;
    requestAccessoryRefresh(accessoryId, accessoryHomeId ?? undefined);
  }, [accessoryId, accessoryHomeId, isReachable]);

  // Get colors for this service type (used for 'standard' and 'colourful' styles)
  const useServiceColors = (iconStyle === 'standard' || iconStyle === 'colourful') && serviceType;
  const widgetColors = colorOverride ?? (useServiceColors ? getIconColor(serviceType) : DEFAULT_ICON_COLOR);

  // The same decision WidgetWrapper paints the tile with, resolved once here so
  // the ink the children take and the fill they sit on can never disagree.
  //
  // It already accounts for on-ness, so callers must NOT re-gate it on `!isOn`:
  // that is precisely the rule this replaces, and re-applying it would put dark
  // ink back on a dimly-lit tile over a dark wallpaper.
  const { onDark: toneOnDark } = useTileTone({
    colors: widgetColors, iconStyle, intensity, isOn: effectiveIsOn,
  });
  // An opened accessory in the Apple Home theme is dark glass, whatever its state.
  const tileOnDarkWallpaper = (appleHome && expanded && !effectiveCompact) || toneOnDark;

  // The hero only earns its space in the expanded overlay; inline tiles keep
  // the compact stacked controls.
  const appleMac = useAppleMac();
  const isMobile = useIsMobile() && !appleMac;
  const isPhone = useIsPhone() && !appleMac;
  const showHero = !!hero && expanded && !effectiveCompact;
  // The chosen panel: one column, the same width on a phone and a desktop.
  const applePanel = appleHome && expanded && !effectiveCompact && !(!!hero && heroImmersive);
  const tallPanel = !applePanel && panel === 'tall' && expanded && !effectiveCompact;
  // Only a tall panel asks: a camera's card asks for its own width, and a
  // card that sent "no preference" here would clear it.
  useExpandedOverlayWidth(applePanel ? (isPhone ? APPLE_PANEL_WIDTH.phone : APPLE_PANEL_WIDTH.desktop) : TALL_PANEL_WIDTH, tallPanel || applePanel);
  const heroPortrait = heroStack || isMobile !== false;

  // Edit Layout is for arranging, not operating. A tile that still toggled under
  // your thumb while you were trying to drag it made every mis-grab switch a
  // light on. So while editing: no header switch, no secondary controls, and
  // no expand. The header content stays live because it carries the drag handle.
  const effectiveHeaderAction = editModeType || editMode ? undefined : headerAction;
  // If childrenVisible is not explicitly set, default to true when children exist
  // `|| showHero` matters: a hero-only widget (a switch's big rocker) has no
  // children, so without it the collapse stayed shut and the expanded panel
  // showed a title and nothing else — no rocker, no actions. Regressed in
  // f56ec90b; restored here with the hero-only case covered by a test.
  const showChildren = editMode ? false : (childrenVisible ?? (!!children || showHero));
  const characteristics = accessory ? getAllCharacteristics(accessory) : [];
  const hasCharacteristics = characteristics.length > 0;

  // Strip room prefix from title if it matches the accessory's room
  // From context, so every widget type gets it — see VirtualAccessoryEditContext.
  const contextEditor = useVirtualAccessoryEditor(accessory?.id);
  const effectiveOnEdit = onEdit ?? contextEditor;
  // A HomeKit accessory can only be removed from a collection; a virtual one is
  // ours, so the same menu slot genuinely deletes it — hence the distinct label.
  const contextRemover = useVirtualAccessoryRemover(accessory?.id);
  const effectiveOnRemove = onRemove ?? contextRemover;
  const effectiveRemoveLabel = onRemove
    ? (removeLabel || 'Remove Accessory')
    : 'Delete Virtual Accessory';

  // Widgets pass accessory.name, but HomeKit's user-set name lives on the
  // service — so prefer that. Guarded on the two matching, so a widget that
  // deliberately titles itself something else (a group, say) keeps its title.
  const namedTitle = accessory && title === accessory.name ? getAccessoryDisplayName(accessory) : title;
  const displayTitle = accessory ? getDisplayName(namedTitle, accessory.roomName) : namedTitle;

  const handleCardClick = (e: React.MouseEvent) => {
    if (effectiveDisabled || editMode) return;
    // Allow toggling between compact and expanded states
    if (effectiveOnExpandToggle) {
      e.preventDefault();
      e.stopPropagation();
      effectiveOnExpandToggle();
    }
  };

  // Determine icon background and text color classes based on icon style
  // 'standard' and 'colourful' both use service-type colors for icons
  // 'basic' uses primary/muted colors
  const iconColor = colorOverride ?? (useServiceColors ? getIconColor(serviceType) : null);
  const iconBgClass = showTilePreview ? 'bg-white/15 backdrop-blur-md' : iconColor
    ? (effectiveIsOn ? iconColor.bg : iconColor.bgOff)
    : (effectiveIsOn ? 'bg-primary' : 'bg-muted hover:bg-muted/80');
  const iconTextClass = showTilePreview ? 'text-white' : iconColor
    ? (effectiveIsOn ? iconColor.text : iconColor.textOff)
    : (effectiveIsOn ? 'text-primary-foreground' : '');
  const iconShadowClass = effectiveIsOn ? (iconColor ? 'shadow-sm' : 'shadow-sm shadow-primary/25') : '';

  // Determine card background class based on state and icon style
  // Only 'colourful' style uses service-type colored card backgrounds
  // Card is always transparent - background handled externally
  const cardBgClass = '!bg-transparent';

  // Icon opacity: more visible when off but reachable, very faded when not responding
  const iconOpacityClass = !isReachable
    ? 'opacity-20 grayscale'  // No Response: very faded
    : (!effectiveIsOn && !iconNeedsYou ? 'opacity-70' : '');  // Off but reachable: slightly faded, On or needing you: full

  // Effective subtitle - show "No Response" when device is not reachable
  // When locationSubtitle is provided, show it as a second line or after the main subtitle
  const effectiveSubtitle = !isReachable ? 'No Response' : (
    locationSubtitle
      ? (subtitle ? <>{subtitle}<span> {locationSubtitle}</span></> : <span>{locationSubtitle}</span>)
      : subtitle
  );

  const iconSizeClass = effectiveCompact ? 'h-8 w-8' : (expanded ? 'h-11 w-11' : 'h-9 w-9');

  // Icon element (shared between compact and non-compact)
  //
  // PendingRing carries the size and the text colour but NOT the opacity: it
  // draws on the circle's rim, and a No Response tile greys its icon to 20% —
  // which is exactly the tile where "still sending" most needs to be legible.
  const iconElement = (
    <PendingRing
      pendingKey={accessory ? accessoryKey(accessory.id) : undefined}
      // `|| undefined` rather than passing the boolean straight through:
      // PendingRing resolves `pending ?? tracked`, so a literal false would
      // override the registry and silence the ring on a device that is idle but
      // has a write still in flight. Undefined hands the question back.
      pending={busy || undefined}
      className={`${iconSizeClass} ${iconTextClass}`}
    >
      <div className={`shrink-0 items-center justify-center flex rounded-full ${iconSizeClass} ${iconBgClass} ${iconTextClass} ${iconShadowClass} ${iconOpacityClass}`}>
        <div className={!effectiveCompact && expanded ? '[&>svg]:h-5 [&>svg]:w-5' : '[&>svg]:h-4 [&>svg]:w-4'}>
          {icon}
        </div>
      </div>
    </PendingRing>
  );

  // Compact mode header content - vertical layout matching preview style
  // Declared up here because the camera tile's layout below reads it.
  const sized = size !== 'regular';
  // A tile that is both bigger than Regular and showing its picture.
  const sizedPreview = sized && showTilePreview;

  // A camera tile (camera tile design 1, Rob, 2026-12-04): the picture is the
  // tile, the name sits at its foot on the shade the picture already carries,
  // and how old the picture is sits top right. No icon over the sky.
  //
  // The same two rows as every other tile — one the icon's height, then the
  // name and a line — so a camera at Regular is exactly as tall as the tiles
  // beside it at any text size. At Tall or Large the rows spread to the top
  // and the foot. Not positioned itself: the picture fills the card header,
  // and a positioned box here would hold it inside the padding.
  const previewTileContent = (
    <div data-camera-tile-layout="" className={`flex flex-col justify-between gap-2 ${sized ? 'h-full' : ''}`}>
      <div className={`flex min-w-0 items-start justify-end ${effectiveCompact ? 'h-8' : 'h-9'}`}>{collapsedPreview}</div>
      {/* Kept in the layout, so the card is the height of its neighbours, and not drawn. */}
      <div className={previewBare ? 'invisible min-w-0' : 'relative z-10 min-w-0'}>
        <CardTitle className={`truncate font-semibold ${sized ? 'text-base leading-tight' : 'text-xs'}`}>
          {displayTitle}
        </CardTitle>
        <CardDescription data-blank={effectiveSubtitle ? undefined : ''} className={`mt-0.5 truncate ${sized ? 'text-xs' : 'text-[10px]'}`}>
          {effectiveSubtitle || '\u00A0'}
        </CardDescription>
      </div>
    </div>
  );

  // Apple Home's tile: the icon beside the name, and the icon is the switch.
  // Climate and the alarm are two rows tall and have no switch at all; a press
  // opens them, as it does in the Home app.
  const appleTall = isTallAppleTile(serviceType);
  const appleTileContent = (
    <AppleTile
      title={displayTitle}
      tall={appleTall}
      bigReading={isAppleClimate(serviceType) && reading && isReachable ? reading.value : undefined}
      noResponse={!isReachable}
      bigColor={effectiveIsOn ? reading?.color : undefined}
      litType={effectiveIsOn ? (serviceType ?? null) : undefined}
      status={!isReachable ? 'No Response'
        : isAppleClimate(serviceType) && reading ? (effectiveIsOn ? (reading.detail ?? 'On') : 'Off')
        : reading ? <>{reading.value}{reading.detail && serviceType !== 'outlet' ? <> {reading.detail}</> : null}</>
        : (effectiveSubtitle || '\u00A0')}
      glyph={<AppleGlyph serviceType={serviceType} on={effectiveIsOn} disc={!appleTall} fallback={icon} />}
      control={appleTall ? undefined : effectiveHeaderAction}
    />
  );

  const compactHeaderContent = showTilePreview ? previewTileContent : appleHome ? appleTileContent : (
    <div className="space-y-2">
      <div className="flex items-start justify-between">
        <div className={showTilePreview ? 'relative z-10 shrink-0' : undefined}>{iconElement}</div>
        {showTilePreview && collapsedPreview}
        {effectiveHeaderAction && (
          <div
            className={`relative z-10 shrink-0 scale-90 origin-top-right ${effectiveDisabled ? 'pointer-events-none' : ''}`}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {effectiveHeaderAction}
            {effectiveDisabled && effectiveOnDisabledClick && (
              <div
                className="absolute inset-0 z-50 pointer-events-auto cursor-default"
                onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
              />
            )}
          </div>
        )}
      </div>
      <div className={showTilePreview ? 'relative z-10' : undefined}>
        {/* No `selectable` here. That class exists to punch a hole in the Mac
            and iOS shells' global `user-select: none`, and on a tile it did
            exactly that \u2014 a drag or a long-press highlighted the name. The
            wrapper's select-none can't outrank it, so the opt-in has to go. */}
        {reading ? (
          <TileNameAndReading title={displayTitle} reading={reading} isReachable={isReachable} location={locationSubtitle} />
        ) : (
          <>
            <CardTitle className="text-xs font-medium truncate">
              {displayTitle}
            </CardTitle>
            <CardDescription className={`text-[10px] mt-0.5 ${showTilePreview ? 'truncate' : ''}`}>
              {effectiveSubtitle || '\u00A0'}
            </CardDescription>
          </>
        )}
      </div>
    </div>
  );

  // Hide subtitle when multiLineTitle AND reachable (to allow title wrapping)
  // But always show subtitle when not responding (to display "No Response")
  const hideSubtitleForMultiLine = multiLineTitle && isReachable;

  // Non-compact mode header content - horizontal layout
  // `withIcon: false` is for the immersive camera bar, where the accessory's
  // type disc sits on top of its own live picture — the most literal statement
  // of what the accessory is, next to the least. Everything else about the
  // name and subtitle (the two-line clamp, the subtitle collapse) has to stay
  // shared, which is why this is a parameter rather than a second block.
  const renderHeaderContent = (withIcon = true) => (
    <div className="flex min-w-0 gap-2.5 items-center">
      {withIcon && <div className={showTilePreview ? 'relative z-10 shrink-0' : undefined}>{iconElement}</div>}
      <div className={`min-w-0 flex-1 ${showTilePreview ? 'relative z-10' : ''}`}>
        {/* The reading on the tile; the open panel keeps the sentence, because
            the panel's own controls already show the number large. */}
        {reading && !expanded ? (
          <TileNameAndReading title={displayTitle} reading={reading} isReachable={isReachable} location={locationSubtitle} />
        ) : (
        <div className={!effectiveSubtitle && !multiLineTitle ? 'translate-y-2' : 'translate-y-0'}>
          {/* `break-words` is what makes the two-line clamp end in an ellipsis.
              Without it a word longer than the column — "Conditioner" beside a
              thermostat's dial — overflows the box and gets sliced mid-word by
              the clamp's `overflow: hidden`, with no ellipsis to show anything
              was lost. Breaking it lets the clamp do its job. */}
          <CardTitle className={`font-medium leading-tight ${expanded ? 'text-base' : 'text-sm'} ${multiLineTitle ? 'line-clamp-2 break-words' : 'truncate'}`}>
            {displayTitle}
          </CardTitle>
          {/* No height cap when the subtitle is showing. It used to be capped at
              32px, which fits exactly one line — so a tile carrying its location
              as well as its state ("Closed · 57%" over "Clitheroe Road · Bedroom
              1") had the second line sliced in half, and worse in the expanded
              panel where the text is bigger. Nothing animates this height, so
              the cap was only ever clipping. max-h-0 stays: that branch is what
              collapses the subtitle away when the title needs two lines. */}
          <div className={`overflow-hidden ${hideSubtitleForMultiLine ? 'max-h-0 opacity-0' : 'opacity-100'}`}>
            <CardDescription
              className={`${expanded ? 'text-sm' : 'text-xs'} mt-0.5 ${effectiveSubtitle ? 'opacity-100' : 'opacity-0'} ${showTilePreview ? 'truncate' : ''}`}
            >
              {effectiveSubtitle || '\u00A0'}
            </CardDescription>
          </div>
        </div>
        )}
      </div>
    </div>
  );
  const headerContent = renderHeaderContent();

  // Apply No Response styling to inner content only, not the tooltip portal
  const noResponseClass = !isReachable && !appleHome ? 'opacity-50 grayscale' : '';

  // Hidden state styling - applied to content, not visibility button
  // Use isHidden prop (for context menu hide) or isHiddenUi (for edit mode)
  const isCurrentlyHidden = isHidden || (editModeType === 'ui' && isHiddenUi);
  const hiddenClass = isCurrentlyHidden ? 'opacity-40 grayscale' : '';
  /*
   * Handed to WidgetWrapper rather than put on anything here — it owns the two
   * layers that have to leave together, and the reasons are documented on its
   * `hiddenItem` prop. Short version: the Card is transparent, so fading it
   * fades the writing and leaves the tile.
   */

  /**
   * What Edit Layout offers on this tile.
   *
   * The primary action is whatever "get this off my screen" means here: on the
   * dashboard you hide an accessory, in a collection you take it back out. Note
   * `onRemove`, not `effectiveOnRemove` — the latter falls back to a virtual
   * accessory's *delete*, and putting an irreversible delete where every other
   * tile has a reversible hide is how someone loses a helper by aiming badly.
   *
   * The unhide half also shows outside edit mode, on a tile that is hidden and
   * on screen at all: desktop reveals hidden tiles from the context menu and
   * never enters edit mode, so the button has to stand on `isHidden` alone.
   */
  const editPrimaryAction: PrimaryEditAction = onHide
    ? { kind: 'hide', isHidden, onToggle: onHide, name: displayTitle }
    : (editMode && onRemove)
      ? { kind: 'remove', label: removeLabel || 'Remove', onRemove }
      : null;

  const showEditActions = editMode || (isHidden && !!onHide);
  // A tile is not pinned: a pinned tab is found again among the home's
  // accessories, and a tile's stand-in is only ever in its room's grid.
  const isHomecastTile = isTileAccessory(accessory);
  const pinnable = !!accessory && !isHomecastTile;
  const editTab: PinnedTab | null = editMode && accessory && pinnable
    ? { type: 'accessory', id: accessory.id, name: accessory.name, homeId: accessory.homeId }
    : null;

  // Size: a resized tile fills its grid area, and its preview fills the tile.
  //
  // `sized` is deliberately not `size !== 'regular'` at every call site — the
  // card is asked for one decision and reuses it, so the card, the wrapper and
  // the header cannot end up disagreeing about whether this tile stretches.
  const offeredSizes = sizeOptions ?? [];
  const canResize = !!onSizeChange && offeredSizes.length > 1;
  // One round button in a cluster of round buttons, so it cycles rather than
  // opening a picker inside an overlay that is itself a picker. Desktop gets
  // the explicit three-way choice in the context menu below.
  const nextSize = canResize
    ? offeredSizes[(Math.max(0, offeredSizes.indexOf(size)) + 1) % offeredSizes.length]
    : undefined;

  // The Edit Layout badge for resizing, asked for on review: "just have a small
  // circle with the expand and contract icons ... next to the other bubbles".
  //
  // Same cycle as the expanded panel's button, so the two cannot disagree about
  // what one tap does. The glyph is `contract` only on the step that returns to
  // Regular — anything else is growing, whatever it is growing into.
  const sizeEditAction: SizeEditAction = canResize && nextSize
    ? {
        nextLabel: WIDGET_SIZE_LABELS[nextSize],
        direction: nextSize === 'regular' ? 'contract' : 'expand',
        onCycle: () => onSizeChange?.(nextSize),
        name: accessory?.name ?? title,
      }
    : null;

  // Always rendered, gated by `visible`: the badges have to outlive the mode
  // by the length of their exit animation, and a component that is not there
  // cannot animate away.
  const editActions = <TileEditActions action={editPrimaryAction} tab={editTab} size={sizeEditAction} visible={showEditActions} />;

  // A hidden tile with no way to act on it still has to say why it is greyed
  // out. The badge says it whenever there is one, and a pill across the middle
  // covers the name — so this is the fallback for a tile that has no badge at
  // all: no `onHide`, which is a shared home or a view-only member.
  //
  // This was `!editMode`, which was right for the mode and wrong for the
  // desktop: `editPrimaryAction` above stands on `isHidden` alone precisely so
  // Show Hidden Items can offer Unhide without entering a mode, and outside
  // edit mode that left the badge and the pill on the same tile.
  // homecast-cloud#160 reported the pair on the scene cards; this is the same
  // thing on a tile.
  const hiddenLabel = isHidden && !onHide ? <HiddenLabel /> : null;

  /**
   * Virtual accessories are indistinguishable from real ones by design — a
   * virtual switch genuinely carries `power_state` and renders through
   * SwitchWidget. That is the point everywhere except here: you should be able
   * to tell at a glance which things in your home actually exist.
   *
   * Marked in WidgetCard rather than per widget, so it covers every type at
   * once and a new widget can't forget it.
   */
  // Read for the menu label only — there is no longer a badge. Marking these
  // was worth trying, since they are indistinguishable from real accessories by
  // design and a virtual switch really does render through SwitchWidget, but
  // every glyph read as decoration or as somebody else's meaning, and a corner
  // mark on a tile you already recognise earns less than the noise it costs.
  // Edit and Delete stay on the context menu, where a tile's actions live.
  const isVirtualAccessory = Boolean((accessory as { isVirtual?: boolean } | undefined)?.isVirtual);
  // Expanded state styling: just z-index, shadow is on ExpandedOverlay wrapper
  // The press animation, driven from state rather than CSS `:active`.
  //
  // `:active` matches every ancestor of whatever is pressed, so a control
  // inside the tile shrank the whole card and a one-press action looked like
  // it had opened the tile. The CSS answer needs `:has()`, and an unsupported
  // selector invalidates the whole rule — so on anything without it the
  // animation disappeared altogether instead of degrading. This works
  // everywhere.
  //
  // Controls never get here: the header-action wrapper stops pointerdown.
  const [pressed, setPressed] = useState(false);
  const pressHandlers = effectiveCompact ? {
    onPointerDown: () => setPressed(true),
    onPointerUp: () => setPressed(false),
    // Released outside, cancelled by a scroll, or the pointer left mid-press:
    // all of them end the press, and none of them fire pointerup here.
    onPointerLeave: () => setPressed(false),
    onPointerCancel: () => setPressed(false),
  } : {};

  const expandedClass = expanded
    ? 'relative z-50'
    : '';

  // Create color context value
  const colorContextValue: WidgetColorContextType = {
    colors: widgetColors,
    isOn: effectiveIsOn,
    iconStyle,
    expanded,
    heroDense: showHero && !heroPortrait,
    onDark: tileOnDarkWallpaper,
    pendingKey: accessory ? accessoryKey(accessory.id) : undefined,
    tallPanel,
    applePanel,
    appleType: serviceType,
    appleSwitch: isAppleClimate(serviceType) ? 'round' : !hero ? 'slab' : effectiveHeaderAction ? 'bar' : undefined,
    iconControl: appleHome && effectiveCompact,
  };

  // A widget can pass children that render nothing: a fan whose only secondary
  // control is the speed slider the hero already replaced hands over a div with
  // two false branches in it. The prop is truthy, so the flex-1 column beside
  // the hero still claimed two thirds of the panel and left the control pinned
  // to the edge with a void next to it. The prop can't answer this — measure.
  const heroRef = useRef<HTMLDivElement>(null);
  const heroChildrenRef = useRef<HTMLDivElement>(null);
  const [heroChildrenEmpty, setHeroChildrenEmpty] = useState(false);
  useLayoutEffect(() => {
    if (!showHero || heroPortrait || !children) return;
    // A zero-height hero means the subtree isn't laid out (collapsed panel);
    // trusting that reading would centre a row that does have content.
    const heroBox = heroRef.current?.getBoundingClientRect();
    if (!heroBox || heroBox.height === 0) return;
    // Measure the contents, not the column: a flex item stretches to the row,
    // so an empty column reports the hero's own height back at you.
    const inner = Array.from(heroChildrenRef.current?.children ?? []);
    const empty = inner.every(el => el.getBoundingClientRect().height === 0);
    setHeroChildrenEmpty(prev => (prev === empty ? prev : empty));
  });

  // Get drag handle from SortableItem context (if inside a sortable)
  const dragHandle = useDragHandle();
  const isDragging = dragHandle?.isDragging ?? false;

  // Wiggle offset for edit mode — derive from accessory ID for natural variation
  const wiggleOffset = editMode && accessory?.id
    ? `${(accessory.id.charCodeAt(0) % 5) * 0.05}deg`
    : undefined;
  const wiggleClass = editMode ? 'wiggle' : '';

  // Actions offered in the expanded panel: what the context menu already
  // offers, surfaced where a person is actually studying the accessory.
  const expandedActions: ExpandedAction[] = [];
  if (canShowHistory && accessory) {
    expandedActions.push({ key: 'analytics', icon: 'analytics', label: 'Analytics', onClick: () => openHistory(accessory) });
  }
  // Next to Analytics, ahead of edit and share: both are for reading about the
  // accessory, and the deal badge only ever appears on the collapsed tile — so
  // without this the expanded panel offered no way to prices but a right-click.
  if (canShowPrices && accessory) {
    expandedActions.push({ key: 'prices', icon: 'prices', label: 'Prices', ariaLabel: 'Price & Deals', onClick: () => openPriceHistory(accessory) });
  }
  if (effectiveOnEdit) {
    expandedActions.push({ key: 'edit', icon: 'edit', label: 'Edit', ariaLabel: editLabel, onClick: effectiveOnEdit });
  }
  if (onShare) {
    expandedActions.push({ key: 'share', icon: 'share', label: 'Share', onClick: onShare });
  }
  // Tiles manage publication in Edit Tile. Keep the shortcut in both menus
  // for accessories, where it creates a reading tile or shares a virtual one.
  const appleHomeState = appleHomeShow.offered && accessory && !isHomecastTile
    ? appleHomeShow.stateOf(accessory) : null;
  if (appleHomeState && accessory) {
    expandedActions.push({
      key: 'apple-home',
      icon: 'appleHome',
      label: 'Show in Apple Home',
      checked: appleHomeState.shown,
      onClick: () => appleHomeShow.flip(accessory),
    });
  }
  // Ask Agent about this accessory. Only where there is an Agent: a Community
  // build has none, and a cloud account only has it once the server says so.
  //
  // The words are a start, not a question — it names the accessory so the
  // person can finish with "why is this on?" without saying which one. And
  // the panel closes first: Agent's pane sits under it, so opening Agent with
  // the panel still up would look like the button did nothing.
  if (agentAvailable && agentAction) {
    expandedActions.push({
      key: 'agent',
      icon: 'agent',
      label: 'Agent',
      ariaLabel: agentAction.label,
      onClick: () => {
        dismissExpandedOverlays();
        launchAgent(agentAction.launch);
      },
    });
  } else if (agentAvailable && accessory) {
    // The name on the tile, which is the one the person knows it by.
    const about = accessory.roomName ? `About ${displayTitle} in ${accessory.roomName}: ` : `About ${displayTitle}: `;
    expandedActions.push({
      key: 'agent',
      icon: 'agent',
      label: 'Agent',
      ariaLabel: 'Ask Agent',
      onClick: () => {
        dismissExpandedOverlays();
        launchAgent({ text: about, send: false });
      },
    });
  }
  // Pin is deliberately NOT here, for the same reason Size is not: it was a
  // third route to one setting. On a phone — the only place pinning is offered
  // at all, `Dashboard`'s `enabled: isPhone` — Edit Layout's badge already
  // carries Pin/Unpin beside Hide (`EditActions`' `pinButton`), and the tab bar
  // carries its own unpin badge. Reported as homecast-cloud#173: "Remove pin
  // from the options when you expand any widget ... this should only be
  // accessible in editing mode and that's enough".
  //
  // Removing it closes no door, and it makes an accessory tile agree with the
  // scene and shortcut cards, which have pinned from the badge alone since
  // touch lost its context menus (`ShortcutCards.test.tsx`).
  //
  // Size is deliberately NOT here either. It was, and by the time #197 had also
  // put the same cycle on Edit Layout's badge beside Hide and Pin, the panel was
  // the third route to one setting — reported as redundant in
  // homecast-cloud#162. `nextSize` stays because `sizeEditAction` above is
  // that badge, driving the identical cycle, and the desktop context menu
  // below still lists all three sizes with the current one ticked. One route
  // per platform, which is the rule that matters.
  // Deleting a virtual accessory, and only that.
  //
  // It shares WidgetCard's `onRemove` slot with a collection's "remove from
  // this collection", but the two are not the same act: a collection's remove
  // is reversible and Edit Layout's badge already offers it, while this one
  // destroys a helper. `EditActions` deliberately refuses to put it on a badge,
  // where a mis-grab on the way to a drag would find it — and that was the only
  // route touch had left once the context menu went.
  //
  // Here it is safe for the reason the badge was not: you arrive by tapping the
  // tile open and studying it, and the button raises a confirmation.
  if (effectiveOnRemove && !onRemove) {
    expandedActions.push({
      key: 'delete',
      icon: 'delete',
      label: 'Delete',
      ariaLabel: effectiveRemoveLabel,
      onClick: effectiveOnRemove,
    });
  }

  // Camera controls float over the feed. A tile can draw right up to its
  // edges, so its header takes its natural height above the drawing.
  const immersive = showHero && heroImmersive;
  const roomLine = locationSubtitle ?? accessory?.roomName ?? null;
  const immersiveActions = (
    <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
      {expandedActions.length > 0 && (
        <ExpandedActionMenu actions={expandedActions} title={displayTitle} onDark />
      )}
      {effectiveHeaderAction}
    </div>
  );

  const immersiveInner = (
    // Keep the picture and its letterboxing dark. Room controls have their own surface.
    <div
      className="relative overflow-hidden rounded-[inherit] bg-[#0b0f14]"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className={`relative ${noResponseClass} ${hiddenClass}`}>
        {isHomecastTile && (
          <div data-tile-header className="flex items-center justify-between gap-2 py-3 pl-4 pr-3 text-white">
            <div className="min-w-0">
              <CardTitle className="line-clamp-2 break-words text-[18px] leading-tight">{displayTitle}</CardTitle>
              {roomLine && <p className="mt-0.5 break-words text-xs leading-tight text-white/70">{roomLine}</p>}
            </div>
            {immersiveActions}
          </div>
        )}
        {hero}
        {!isHomecastTile && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 bg-gradient-to-b from-black/75 via-black/40 to-transparent px-3 pb-10 pt-2 [&_.text-muted-foreground]:!text-white/80 [&_h3]:!text-[18px] [&_h3]:!font-semibold [&_h3]:!text-white [&_p]:!text-white/80">
            <div className="pointer-events-auto min-w-0 flex-1 pl-1 pt-1">{renderHeaderContent(false)}</div>
            {immersiveActions}
          </div>
        )}
      </div>
      {/* What sits under the picture: a camera's room. White ink on the dark
          card, whatever the tile around it would have chosen. */}
      {children && showChildren && (
        <div
          data-immersive-below=""
          style={{ ['--tile-ink' as string]: '#ffffff', ['--tile-secondary' as string]: 'rgba(255,255,255,0.68)', ['--tile-alert' as string]: '#fcd34d' }}
          className="text-white"
        >
          {children}
        </div>
      )}
    </div>
  );

  // The chosen panel (see `panel`). One column, top to bottom, and nothing in
  // the header's corner but ⋯: the power control is under the hero, where the
  // thumb already is, instead of crowding the name until it was cut off
  // ("Ceiling L…", Rob's screenshot of 2026-12-04).
  const tallReading = panelReading ?? reading;
  const tallInner = (
    <div
      data-tall-panel=""
      className="relative flex flex-col gap-4 p-5"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className={`flex items-start gap-3 ${expandedActions.length > 0 ? 'pr-11' : ''}`}>
        {iconElement}
        <div className="min-w-0 pt-0.5">
          <CardTitle className="break-words text-[17px] font-semibold leading-tight tracking-normal">{displayTitle}</CardTitle>
          {roomLine && <p className="mt-0.5 truncate text-[13px]">{roomLine}</p>}
        </div>
      </div>
      {expandedActions.length > 0 && (
        <div className="absolute right-5 top-5">
          <ExpandedActionMenu actions={expandedActions} title={displayTitle} onDark={tileOnDarkWallpaper} />
        </div>
      )}
      <div className={`relative flex flex-col gap-4 ${noResponseClass} ${hiddenClass} ${effectiveDisabled ? 'pointer-events-none' : ''}`}>
        {tallReading && <PanelReading reading={tallReading} isReachable={isReachable} />}
        {hero && <div className="flex justify-center">{hero}</div>}
        {effectiveHeaderAction && <div className="flex justify-center">{effectiveHeaderAction}</div>}
        {children && showChildren && <div className="space-y-3">{children}</div>}
      </div>
      {effectiveDisabled && effectiveOnDisabledClick && (
        <div
          className="absolute inset-0 z-50 pointer-events-auto cursor-default"
          onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
        />
      )}
    </div>
  );

  // The Home app's card: the name and state centred at the top, one large
  // control, whatever else it does under that, and a gear in the corner. The
  // gear opens what Homecast adds (Analytics, Edit, Share…).
  const appleState = !isReachable ? 'No Response'
    : tallReading ? <>{tallReading.value}{tallReading.detail && serviceType !== 'outlet' ? <> {tallReading.detail}</> : null}</>
    : effectiveSubtitle;
  const appleInner = (
    <div
      className="ah-panel"
      style={{ ['--ah-fill' as string]: applePanelFill(serviceType), ['--ah-bar-ink' as string]: serviceType === 'speaker' ? '#8e8e93' : '#ffffff' }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <h3 className="ah-panel-title">{displayTitle}</h3>
      <p className="ah-panel-state">{appleState}</p>
      <div className={`ah-panel-body ${hiddenClass} ${effectiveDisabled ? 'pointer-events-none' : ''}`}>
        {(hero || effectiveHeaderAction) && (
          <div className="ah-panel-hero">
            {hero}
            {effectiveHeaderAction}
          </div>
        )}
        {children && showChildren && <div className="ah-panel-more">{children}</div>}
      </div>
      <AppleSettingsSheet
        title={displayTitle}
        state={appleState}
        type={serviceType}
        fallback={icon}
        room={accessory?.roomName}
        accessory={accessory}
        home={onHide ? { shown: !isHidden, onChange: onHide } : undefined}
        actions={expandedActions}
      />
      {effectiveDisabled && effectiveOnDisabledClick && (
        <div
          className="absolute inset-0 z-50 pointer-events-auto cursor-default"
          onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
        />
      )}
    </div>
  );

  // An open classic panel — a switch, a sensor, a speaker, a virtual
  // accessory — carries the same ⋯ as the tall ones, in the header's corner.
  // When it does, a control that used to stand there (an Off | On) moves to
  // its own centred row under the header, as on the tall panels: the corner
  // holding both cut the name short on a phone.
  const panelMenu = expanded && !effectiveCompact && expandedActions.length > 0;
  const headerActionBelow = panelMenu && !!effectiveHeaderAction && !showTilePreview;
  const headerActionNode = effectiveHeaderAction && (
    <div
      className={`relative z-10 shrink-0 ${effectiveDisabled ? 'pointer-events-none' : ''}`}
      onClick={headerActionBelow ? (e) => e.stopPropagation() : undefined}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {effectiveHeaderAction}
      {effectiveDisabled && effectiveOnDisabledClick && (
        <div
          className="absolute inset-0 z-50 pointer-events-auto cursor-default"
          onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
        />
      )}
    </div>
  );

  const cardInner = appleHome && expanded && appleView ? appleView(expandedActions) : applePanel ? appleInner : tallPanel ? tallInner : immersive ? immersiveInner : (
    <>
      {/* `h-full` on a sized tile is what turns a bigger cell into a bigger
          picture. `collapsedPreview` is `absolute inset-0`, so it fills its
          nearest positioned ancestor — this header. Left at content height it
          would draw the same small strip at the top of a 2×2 area, which is
          the "expanded and nothing got bigger" failure this feature is for.
          Nothing else changes: the title and the age caption stay in the
          header row exactly where they already sit. */}
      <CardHeader className={`${sized ? 'h-full' : ''} ${effectiveCompact ? (appleHome && !showTilePreview ? 'p-0' : 'p-3') : `${expanded ? 'p-5' : 'p-4'} ${showChildren ? (tightContent ? 'pb-0' : 'pb-2') : (expanded ? 'pb-5' : 'pb-4')}`} ${showTilePreview ? 'relative [&_h3]:!text-white [&_p]:!text-white/80 [&_.text-muted-foreground]:!text-white/80' : ''}`}>
        {effectiveCompact || sizedPreview || (previewBare && showTilePreview) ? (
          // Compact mode - vertical layout with switch inside.
          // Also a sized camera tile with compact tiles off: the full-size row
          // (disc, name, age, all on one line) is a strip across the top of a
          // picture several times its height, so the bigger tile takes the
          // layout the compact one already has — age top right, name at the
          // foot — which `compactHeaderContent` is whenever there is a preview.
          <div
            // Full height on a resized tile, so a camera's name can sit at the foot.
            className={`${sized ? 'h-full' : ''} ${noResponseClass} ${hiddenClass} ${isDragging ? '!cursor-grabbing' : '!cursor-pointer'}`}
            {...(dragHandle?.attributes || {})}
            {...(dragHandle?.listeners || {})}
          >
            {compactHeaderContent}
          </div>
        ) : (
          // Non-compact mode - horizontal layout with separate switch
          <div className="flex items-center justify-between gap-2">
            <div
              className={`min-w-0 flex-1 ${noResponseClass} ${hiddenClass} ${isDragging ? '!cursor-grabbing' : '!cursor-default'}`}
              {...(dragHandle?.attributes || {})}
              {...(dragHandle?.listeners || {})}
            >
              {headerContent}
            </div>
            {((effectiveHeaderAction && !headerActionBelow) || showTilePreview) && (
              <div className={`min-w-0 shrink-0 ${showTilePreview ? 'flex max-w-[35%] flex-col items-end' : ''}`}>
                {!headerActionBelow && headerActionNode}
                {showTilePreview && collapsedPreview}
              </div>
            )}
            {panelMenu && (
              <ExpandedActionMenu actions={expandedActions} title={displayTitle} onDark={tileOnDarkWallpaper} />
            )}
          </div>
        )}
      </CardHeader>
      {headerActionBelow && (
        // Above the content, not after it: a speaker's volume or a purifier's
        // modes follow from whether it is on at all.
        <div className={`flex justify-center px-5 ${(children || showHero) && showChildren ? 'pb-1' : 'pb-5'}`}>
          {headerActionNode}
        </div>
      )}
      {(children || showHero) && (
        <AnimatedCollapse open={!effectiveCompact && showChildren}>
          <CardContent
            className={`${expanded ? 'px-5 pb-5' : 'px-4 pb-4'} ${tightContent ? 'pt-0' : 'pt-2'}`}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className={`relative z-10 ${effectiveDisabled ? 'pointer-events-none' : 'pointer-events-auto cursor-auto'} ${noResponseClass} ${hiddenClass}`}>
              {showHero ? (
                // Portrait puts the hero control front and centre with the
                // secondary controls beneath; landscape stands it alongside
                // them, because a tall bar in a short panel is unusable.
                heroPortrait ? (
                  <div className="flex flex-col gap-4">
                    <div className={heroShape === 'block' ? 'flex justify-center' : 'h-[260px]'}>{hero}</div>
                    {children && <div className="space-y-3">{children}</div>}
                  </div>
                ) : (
                  // With no secondary controls there is nothing to stand
                  // beside: a lone rocker pinned left left two thirds of the
                  // panel empty. Centre it — the same thing portrait already did.
                  <div className={`flex gap-4 ${children && !heroChildrenEmpty ? '' : 'justify-center'}`}>
                    {/* shrink-0 is for the ROCKER — a fixed 84px bar that must
                        not be squeezed. A block hero is a row of readings that
                        already knows how to wrap, and refusing to shrink it
                        sized this column to all of them side by side, shoving
                        the panel beside it clean off the right edge of the
                        card. Let it shrink and its own flex-wrap does the job. */}
                    <div ref={heroRef} className={heroShape === 'block' ? 'min-w-0' : 'h-[190px] w-[84px] shrink-0'}>{hero}</div>
                    {children && (
                      <div
                        ref={heroChildrenRef}
                        className={`min-w-0 space-y-3 ${heroChildrenEmpty ? '' : 'flex-1'}`}
                      >
                        {children}
                      </div>
                    )}
                  </div>
                )
              ) : (
                children
              )}
              {effectiveDisabled && effectiveOnDisabledClick && (
                <div
                  className="absolute inset-0 z-50 pointer-events-auto cursor-default"
                  onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
                />
              )}
            </div>
          </CardContent>
        </AnimatedCollapse>
      )}
      {/* Overlay content renders outside AnimatedCollapse to allow overflow */}
      {overlayContent}
    </>
  );


  // Wrap with context menu if we have characteristics, location info, or actions to show
  // Context menu appears on right-click — a mouse only. On touch a long press
  // enters Edit Layout and lifts the tile, so there is no menu to open: Radix
  // opens one on a native `contextmenu` as well as its own timer, and an open
  // menu puts `pointer-events: none` on the body, which would kill the drag.
  // By context, not by prop — same reasoning as useDeals above.
  const pins = usePinnedTabs();
  const canPin = pins.enabled && pinnable;
  // On touch, hiding is Edit Layout's job — the tile carries a ⊘ badge there, so
  // the menu doesn't repeat it. Desktop has no edit mode and keeps Hide here.
  // Show Hidden Items is not a tile's business: it is one switch for the whole
  // dashboard, and it lives in the top-right menu.
  const { touchMode } = useLayoutEdit();
  const menuOnHide = touchMode ? undefined : onHide;
  const developerMode = useDeveloperMode();

  // `canResize` belongs in this list or Size is unreachable on the one tile
  // that has nothing else in its menu — the menu is not rendered at all unless
  // something wants to be in it, so a size-only widget would silently have no
  // desktop route. Caught by a fixture whose camera had no other menu items.
  // Developer Mode only: see the menu below.
  const showReadout = developerMode && hasCharacteristics;
  // What the menu is about, said once at the top: the tile, then where it is.
  const menuTitle = [accessory?.name, homeName, accessory?.roomName].filter(Boolean).join(' · ');
  const hasContextMenuContent = showReadout || menuTitle || effectiveOnRemove || effectiveOnEdit || menuOnHide || onShare || onDebug || canShowPrices || canShowHistory || canPin || canResize;
  if (hasContextMenuContent && !touchMode && !editMode && !isDragging && !disableTooltip) {
    return (
      <WidgetColorContext.Provider value={colorContextValue}>
        <WidgetWrapper isOn={effectiveIsOn} iconStyle={iconStyle} tint={widgetColors?.tint} tintAlpha={widgetColors?.tintAlpha} intensity={intensity} pressed={pressed} hiddenItem={isCurrentlyHidden} fill={sized} panel={applePanel}>
          <ContextMenu>
            <ContextMenuTrigger asChild>
              <Card
                ref={ref}
                onClick={handleCardClick}
                {...pressHandlers}
                className={`relative ${sized ? 'h-full' : ''} ${cardBgClass} ${effectiveCompact ? 'cursor-pointer' : 'cursor-default'} transition-[transform,opacity] duration-fast ease-standard ${appleHome ? '' : 'hover:opacity-80'} ${expandedClass} ${hiddenClass} ${className}`}
                style={style}
              >
                {cardInner}
              </Card>
            </ContextMenuTrigger>
            {/* A click in the tile's menu is not a click on the tile. The menu is
                portalled, but React bubbles through portals, so without this
                every choice also reached whatever the tile sits in — and the
                compact dashboard opens a tile from its wrapper's click. Choosing
                a size opened the camera's viewer on top of the tile being
                resized. */}
            <ContextMenuContent className="w-56" onClick={(e) => e.stopPropagation()}>
              {menuTitle && (
                <>
                  <ContextMenuLabel className="text-xs text-muted-foreground font-normal">
                    {menuTitle}
                  </ContextMenuLabel>
                  <ContextMenuSeparator />
                </>
              )}
              {/* The raw readout — "Power State: Yes", "Color Temperature: 320".
                  It used to open every tile's menu, above the two or three
                  things the menu is for; the tile already says what a person
                  wants to know ("80% brightness"). It is still one switch away
                  for anyone checking what the relay reports. */}
              {showReadout && (characteristics.length > 5 ? (
                <ScrollArea className="h-[180px]">
                  {characteristics.map((char, i) => (
                    <div key={i} className="flex justify-between px-2 py-1.5 text-sm">
                      <span className="text-muted-foreground">
                        {formatCharacteristicType(char.type)}
                      </span>
                      <span>{formatCharacteristicValue(char.type, char.value)}</span>
                    </div>
                  ))}
                </ScrollArea>
              ) : (
                characteristics.map((char, i) => (
                  <div key={i} className="flex justify-between px-2 py-1.5 text-sm">
                    <span className="text-muted-foreground">
                      {formatCharacteristicType(char.type)}
                    </span>
                    <span>{formatCharacteristicValue(char.type, char.value)}</span>
                  </div>
                ))
              ))}
              {(onShare || effectiveOnRemove || effectiveOnEdit || onHide || onDebug) && showReadout && <ContextMenuSeparator />}
              {effectiveOnEdit && (
                <ContextMenuItem onClick={effectiveOnEdit}>
                  <Pencil className="h-4 w-4 mr-2" />
                  {/* Named for what it is. The generic label came from the
                      per-widget prop; now the editor arrives by context, and
                      the card already knows whether this is one of ours. */}
                  {editLabel || (isVirtualAccessory ? 'Edit Virtual Accessory' : 'Edit Accessory')}
                </ContextMenuItem>
              )}
              {agentAvailable && agentAction && (
                <ContextMenuItem onClick={() => launchAgent(agentAction.launch)}>
                  <AgentIcon className="h-4 w-4 mr-2" />
                  {agentAction.label}
                </ContextMenuItem>
              )}
              {onShare && (
                <ContextMenuItem onClick={onShare}>
                  <Share2 className="h-4 w-4 mr-2" />
                  Share Accessory
                </ContextMenuItem>
              )}
              {/* The desktop half of Size. A menu can show all three at once
                  with the current one marked, which the round cluster button
                  cannot — it cycles. Both halves have to exist for the reason
                  the Automations grid documents: whichever route a platform
                  has must be able to get back, or the setting is a one-way
                  door on that platform. */}
              {canResize && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuLabel className="text-xs text-muted-foreground font-normal">Size</ContextMenuLabel>
                  {offeredSizes.map(option => (
                    <ContextMenuItem key={option} onClick={() => onSizeChange?.(option)}>
                      <Check className={`h-4 w-4 mr-2 ${option === size ? 'opacity-100' : 'opacity-0'}`} />
                      {WIDGET_SIZE_LABELS[option]}
                    </ContextMenuItem>
                  ))}
                </>
              )}
              {canPin && accessory && (
                <PinTabMenuItem
                  tab={{
                    type: 'accessory',
                    id: accessory.id,
                    name: accessory.name,
                    homeId: accessory.homeId,
                  }}
                />
              )}
              {canShowHistory && accessory && (
                <ContextMenuItem onClick={() => openHistory(accessory)}>
                  <LineChart className="h-4 w-4 mr-2" />
                  Analytics
                </ContextMenuItem>
              )}
              {canShowPrices && accessory && (
                <ContextMenuItem onClick={() => openPriceHistory(accessory)}>
                  <Tag className="h-4 w-4 mr-2" />
                  Price &amp; Deals
                </ContextMenuItem>
              )}
              {appleHomeState && accessory && (
                <ContextMenuItem onClick={() => appleHomeShow.flip(accessory)}>
                  <House className="h-4 w-4 mr-2" />
                  {appleHomeState.shown ? 'Remove from Apple Home' : 'Show in Apple Home'}
                </ContextMenuItem>
              )}
              {menuOnHide && (
                <ContextMenuItem onClick={menuOnHide}>
                  {isHidden ? <Eye className="h-4 w-4 mr-2" /> : <EyeOff className="h-4 w-4 mr-2" />}
                  {hideLabel || (isHidden ? 'Unhide Accessory' : 'Hide Accessory')}
                </ContextMenuItem>
              )}
              {onDebug && (
                <ContextMenuItem onClick={onDebug}>
                  <Bug className="h-4 w-4 mr-2" />
                  Debug Accessory
                </ContextMenuItem>
              )}
              {effectiveOnRemove && (
                <ContextMenuItem onClick={effectiveOnRemove} className="text-destructive focus:text-destructive">
                  <Trash2 className="h-4 w-4 mr-2" />
                  {effectiveRemoveLabel}
                </ContextMenuItem>
              )}
            </ContextMenuContent>
          </ContextMenu>
          {/* Outside Card so the hidden dimming doesn't grey out its own undo */}
          {hiddenLabel}
          {editActions}
        </WidgetWrapper>
      </WidgetColorContext.Provider>
    );
  }

  return (
    <WidgetColorContext.Provider value={colorContextValue}>
      {/* `h-full` here too: this div sits between the grid cell and the
          wrapper, so without it the wrapper's own `h-full` resolves against a
          content-height parent and nothing stretches. */}
      <div className={`${wiggleClass} ${sized ? 'h-full' : ''}`} style={{ '--wiggle-offset': wiggleOffset } as React.CSSProperties}>
        <WidgetWrapper isOn={effectiveIsOn} iconStyle={iconStyle} tint={widgetColors?.tint} tintAlpha={widgetColors?.tintAlpha} intensity={intensity} pressed={pressed} hiddenItem={isCurrentlyHidden} fill={sized} panel={applePanel}>
          <Card
            ref={ref}
            onClick={handleCardClick}
            {...pressHandlers}
            className={`relative ${sized ? 'h-full' : ''} ${cardBgClass} ${effectiveCompact ? 'cursor-pointer' : 'cursor-default'} transition-[transform,opacity] duration-fast ease-standard ${appleHome ? '' : 'hover:opacity-80'} ${expandedClass} ${hiddenClass} ${className}`}
          >
            {cardInner}
          </Card>
          {/* Outside Card so the hidden dimming doesn't grey out its own undo */}
          {hiddenLabel}
          {editActions}
        </WidgetWrapper>
      </div>
    </WidgetColorContext.Provider>
  );
}));

WidgetCard.displayName = 'WidgetCard';
