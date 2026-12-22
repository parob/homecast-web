import { useAppTheme } from '@/contexts/ThemeContext';
import { AppleGlyph, AppleTile } from './shared/AppleTile';
import { AppleColours } from './shared/AppleColours';
import { hsvCss, miredCss } from './shared/appleColour';
import { AppleSettingsSheet } from './AppleSettingsSheet';
import { applePanelFill } from '@/lib/app-theme';
import React, { useState, useCallback, useContext, useMemo, useLayoutEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PowerSegments } from '@/components/ui/power-segments';
import { ColoredSwitch } from './shared/ColoredSwitch';
import { useIsPhone } from '@/hooks/use-mobile';
import { useAppleMac } from '@/hooks/useAppleMac';
import { isOn as isPowerOn, triState, powerCountDescription } from '@/components/widgets/shared/powerState';
import { TileNameAndReading, coveringReading, type TileReading } from '@/components/widgets/shared/TileReading';
import { Slider } from '@/components/ui/slider';
import { AnimatedCollapse } from '@/components/ui/animated-collapse';
import { SliderControl } from '@/components/widgets/shared/SliderControl';
import { VerticalSlider } from '@/components/widgets/shared/VerticalSlider';
import { ColorSwatchRow } from '@/components/widgets/shared/ColorSwatchRow';
import { ColorControl } from '@/components/widgets/shared/ColorControl';
import { mirrorMired, formatMirroredAsKelvin } from '@/components/widgets/shared/colorTemp';
import { combineCoveringStates, coveringStateOf, coveringStatusText, coveringStopWrite, standardLogicOf, fromOpenness, type CoveringState } from '@/components/widgets/shared/coveringStatus';
import { CoveringPanelButtons, CoveringToggleButton } from '@/components/widgets/shared/CoveringButtons';
import { endTransit } from '@/lib/transit';
import { useTransitsVersion } from '@/hooks/useTransit';
import { ExpandedOverlay } from '@/components/shared/ExpandedOverlay';
// Import directly from source files to avoid circular dependency with barrel export
import { AccessoryWidget } from '@/components/widgets/AccessoryWidget';
import { getCharacteristic, getPrimaryServiceType } from '@/components/widgets/types';
import { getIconColor, type IconStyle, DEFAULT_ICON_COLOR } from '@/components/widgets/iconColors';
import { WidgetColorContext, WidgetInteractionContext } from '@/components/widgets/WidgetCard';
import { PendingRing } from '@/components/widgets/shared/PendingRing';
import { accessoryKey, groupKey } from '@/lib/pending-writes';
import { usePinnedTabs } from '@/contexts/PinnedTabsContext';
import { useLayoutEdit } from '@/contexts/LayoutEditContext';
import { useDeveloperMode } from '@/contexts/DeveloperModeContext';
import { PinTabMenuItem } from '@/components/shared/PinTabMenuItem';
import { TileEditActions, HiddenLabel, type PrimaryEditAction } from '@/components/shared/EditActions';
import type { PinnedTab } from '@/lib/pinned-tabs';
import { WidgetWrapper } from '@/components/widgets/WidgetWrapper';
import { useDragHandle } from '@/components/shared/SortableItem';
import { useBackgroundContext } from '@/contexts/BackgroundContext';
import { useTileTone } from './useTileTone';
import { useHistory } from '@/contexts/HistoryContext';
import { useDeals } from '@/contexts/DealsContext';
import { findDealForAccessory, pickGroupPriceAccessory } from '@/lib/deals';
// Direct from source, like AccessoryWidget above — the barrel export cycles.
import { DealBadge } from '@/components/widgets/DealBadge';
import { ExpandedActionMenu, type ExpandedAction } from './ExpandedActionMenu';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuLabel,
} from '@/components/ui/context-menu';
import type { HomeKitServiceGroup, HomeKitAccessory } from '@/lib/graphql/types';
import { getDisplayName } from '@/lib/graphql/types';
import {
  Lightbulb,
  Blinds,
  Palette,
  Power,
  Plug,
  Wind,
  Lock,
  Thermometer,
  Speaker,
  Eye,
  EyeOff,
  Trash2,
  Share2,
  Bug,
  LineChart,
  Tag,
} from 'lucide-react';

/**
 * "5 accessories" — what a group says when it has nothing more specific to
 * report. It said "devices", which is the one word this app does not use for
 * the things in a home.
 */
const memberCountLabel = (count: number) => `${count} ${count === 1 ? 'accessory' : 'accessories'}`;

/**
 * The group header's status line: how many members are on, and how many are
 * not answering.
 *
 * This was two filled `Badge` pills sitting inline after the subtitle —
 * "130/136 reachable" and "4/9 on". They were the only containers in a card
 * whose title and subtitle are plain type, so the least important fact on the
 * card was the loudest thing on it; over a home's worth of lights the first
 * wrapped onto a line of its own and aligned with nothing, and with some of
 * the group switched on you got two grey boxes crowding one row. See
 * homecast-cloud#56.
 *
 * Words rather than a ratio, for the reason `compactSubtitle` already gives
 * below: the arithmetic is slower to read and grows with the group. And the
 * number worth acting on is the exception, not the total — the total is on the
 * line above, so "6 not responding" beats "130/136 reachable", which makes you
 * subtract. `No Response`, the all-unreachable case, has always been plain
 * text; this makes the partial case speak the same way.
 *
 * The warning is carried by a dot rather than by colouring the words:
 * `CardDescription` sets `text-muted-foreground` on the paragraph, and tinting
 * these words while `No Response` stays grey would swap one inconsistency for
 * another.
 *
 * `whitespace-nowrap` survives from the pills, and for the same reason: this is
 * a flex row whose `min-width: auto` resolves to its widest *word*, so without
 * it "not responding" is free to break across lines mid-phrase.
 */
const GroupStatusLine: React.FC<{
  onCount: number;
  showOn: boolean;
  unreachableCount: number;
}> = ({ onCount, showOn, unreachableCount }) => {
  if (!showOn && unreachableCount <= 0) return null;
  return (
    <span className="flex items-center gap-1.5 mt-0.5 whitespace-nowrap">
      {/* A bare text node, not a span: wrapping it would put an element with
          the line's exact text inside the line, which is one ambiguous node
          for every "what does the header say" query to trip over. */}
      {showOn && `${onCount} on`}
      {showOn && unreachableCount > 0 && <span aria-hidden="true">·</span>}
      {unreachableCount > 0 && (
        <>
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
          <span>{unreachableCount} not responding</span>
        </>
      )}
    </span>
  );
};

/** The member grid scrolls past this many rows — an expanded group that grows
 *  with its membership stops being a panel and becomes a page. */
const MEMBER_ROWS_VISIBLE = 2;
const MEMBER_GRID_COLUMNS = 2;
/** The inline (non-compact) card lists members one per row instead. */
const MEMBER_LIST_COLUMNS = 1;

/**
 * Max-height of the first `visibleRows` rows of a grid, measured from the DOM
 * rather than written down as a rem value.
 *
 * The tiles are not a uniform height — a light that is on carries a brightness
 * slider and a switch does not — so any fixed height either clips a tall row or
 * leaves a short one floating above dead space. Measuring to the top of the
 * first row we mean to hide cuts exactly between two rows, whatever they are.
 */
function useGridRowCap(itemCount: number, columns: number, visibleRows: number) {
  // A callback ref, not useRef: the grid lives inside a collapse and an overlay
  // that mount it a render or two after the tile is asked to expand, and a
  // plain ref would still be null the one time the effect ran.
  const [grid, setGrid] = useState<HTMLDivElement | null>(null);
  const [maxHeight, setMaxHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const firstHiddenIndex = columns * visibleRows;
    if (!grid || itemCount <= firstHiddenIndex) {
      setMaxHeight(null);
      return;
    }
    const measure = () => {
      const visible = Array.from(grid.children).slice(0, firstHiddenIndex) as HTMLElement[];
      if (!visible.length || !grid.children[firstHiddenIndex]) return;
      // Bottom edge of the tallest tile in the last visible row, rather than
      // the top of the first hidden one minus a gap: that arithmetic only works
      // for a gap, and the list variant spaces its rows with margins.
      const top = visible[0].offsetTop;
      const bottom = Math.max(...visible.map(c => c.offsetTop + c.offsetHeight));
      const style = getComputedStyle(grid);
      // The cap is the element's own box, so its padding rides along with it.
      const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      const height = bottom - top + padding;
      if (height > 0) setMaxHeight(height);
    };
    measure();
    // Re-measure as tiles grow: switching a member on opens its slider, which
    // makes its row taller than the one just measured.
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    for (const child of Array.from(grid.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [grid, itemCount, columns, visibleRows]);

  return [setGrid, maxHeight] as const;
}

export interface ServiceGroupWidgetProps {
  group: HomeKitServiceGroup;
  accessories: HomeKitAccessory[];
  compact?: boolean;
  /**
   * Render the big card this widget normally shows inside its own overlay —
   * larger icon and title, the hero controls, no tile chrome.
   *
   * For a caller that is already a panel and supplies its own overlay, which is
   * the pinned tab bar. Without it a pin got the plain inline tile, which is a
   * smaller thing wearing the same colours: the icon dropped from h-11 to h-9,
   * the title from text-base to text-sm, and the hero never appeared at all.
   */
  expanded?: boolean;
  roomName?: string;
  homeName?: string;
  onToggle: (checked: boolean) => void;
  onSlider: (characteristicType: string, value: number) => void;
  onAccessoryToggle?: (accessoryId: string, characteristicType: string, currentValue: boolean) => void;
  onAccessorySlider?: (accessoryId: string, characteristicType: string, value: number) => void;
  getEffectiveValue?: (accessoryId: string, characteristicType: string, currentValue: unknown) => unknown;
  disableTooltip?: boolean;
  /** Callback to remove service group from collection/group */
  onRemove?: () => void;
  /** Label for remove action */
  removeLabel?: string;
  /** Callback to hide/unhide the service group */
  onHide?: () => void;
  /** Label for hide action */
  hideLabel?: string;
  /** Whether the service group is currently hidden */
  isHidden?: boolean;
  /** Whether hidden items are currently being shown */
  showHiddenItems?: boolean;
  /** Callback to toggle showing hidden items */
  /** Icon style for colourful theme */
  iconStyle?: IconStyle;
  /** Callback to share this service group */
  onShare?: () => void;
  /**
   * Share one member, from the panel it opens into here. Without it a light
   * opened from inside its group offered no Share, though the same light
   * opened from the dashboard did.
   */
  onShareAccessory?: (accessory: HomeKitAccessory) => void;
  /** The caller's own actions, added to the panel's ⋯ menu after the group's. */
  extraActions?: ExpandedAction[];
  /** Callback to debug this service group */
  onDebug?: () => void;
  /** When true, controls are disabled and show as view-only */
  disabled?: boolean;
  /** Location subtitle (e.g., "Room · Home") shown after main subtitle */
  locationSubtitle?: string;
  /** Whether edit mode is active (enables wiggle animation) */
  editMode?: boolean;
}

export const ServiceGroupWidget: React.FC<ServiceGroupWidgetProps> = ({
  group,
  accessories,
  compact = false,
  expanded = false,
  roomName,
  homeName,
  onToggle,
  onSlider,
  onAccessoryToggle,
  onAccessorySlider,
  getEffectiveValue,
  disableTooltip = false,
  onRemove,
  removeLabel,
  onHide,
  hideLabel,
  isHidden,
  showHiddenItems,
  iconStyle = 'standard',
  onShare,
  onShareAccessory,
  extraActions,
  onDebug,
  disabled = false,
  locationSubtitle,
  editMode = false,
}) => {
  // accessory.isReachable here is already the derived value (see useHomeKitData).
  const reachableCount = accessories.filter(a => a.isReachable).length;
  const allNoResponse = accessories.length > 0 && reachableCount === 0;
  const someNoResponse = reachableCount > 0 && reachableCount < accessories.length;
  const unreachableCount = accessories.length - reachableCount;

  // Read interaction context (provided by shared views for view-only mode)
  const interactionCtx = useContext(WidgetInteractionContext);
  const effectiveDisabled = disabled || interactionCtx.disabled || allNoResponse || false;
  const effectiveOnDisabledClick = interactionCtx.onDisabledClick;

  const [isExpanded, setIsExpanded] = useState(false);
  const [expandedAccessoryId, setExpandedAccessoryId] = useState<string | null>(null);
  const [isWidgetExpanded, setIsWidgetExpanded] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Two caps, because the expanded card has two shapes: a compact tile opens
  // into an overlay with a two-column grid of member tiles, and the full-size
  // card expands in place into a one-per-row list. Both stop at two rows.
  const [membersGridRef, membersGridMaxHeight] = useGridRowCap(
    accessories.length,
    MEMBER_GRID_COLUMNS,
    MEMBER_ROWS_VISIBLE,
  );
  const [membersListRef, membersListMaxHeight] = useGridRowCap(
    accessories.length,
    MEMBER_LIST_COLUMNS,
    MEMBER_ROWS_VISIBLE,
  );
  const { isDarkBackground } = useBackgroundContext();

  // Get drag handle from SortableItem context (if inside a sortable)
  const dragHandle = useDragHandle();
  const showCompact = compact;

  // Determine group type
  const isBlindsGroup = accessories.some(acc =>
    acc.services?.some(s => s.serviceType === 'window_covering')
  );
  const isLightsGroup = accessories.some(acc =>
    acc.services?.some(s => s.serviceType === 'lightbulb') &&
    acc.services?.some(s => s.characteristics?.some(c => c.characteristicType === 'brightness'))
  );
  const hasColorTemp = accessories.some(acc =>
    acc.services?.some(s => s.characteristics?.some(c => c.characteristicType === 'color_temperature' && c.isWritable))
  );
  // Colour needs both: hue without saturation cannot express a colour, and a
  // group write has to set the pair or the members land somewhere arbitrary.
  const hasColorControl = accessories.some(acc =>
    acc.services?.some(sv => sv.characteristics?.some(c => c.characteristicType === 'hue' && c.isWritable)) &&
    acc.services?.some(sv => sv.characteristics?.some(c => c.characteristicType === 'saturation' && c.isWritable))
  );

  const averageOf = (type: string): number => {
    let total = 0;
    let count = 0;
    for (const acc of accessories) {
      for (const sv of acc.services || []) {
        for (const c of sv.characteristics || []) {
          if (c.characteristicType === type) {
            const raw = getEffectiveValue ? getEffectiveValue(acc.id, type, c.value) : c.value;
            const n = raw !== null && raw !== undefined ? Number(raw) : NaN;
            if (!isNaN(n)) { total += n; count++; }
          }
        }
      }
    }
    return count > 0 ? Math.round(total / count) : 0;
  };

  // How many members are on, out of how many carry a power characteristic at
  // all. One traversal answers every question the tile asks — whether anything
  // is on, whether everything is, and the count in the badge — which used to be
  // two near-identical loops that could drift apart.
  const getPowerCounts = () => {
    let onCount = 0;
    let total = 0;
    for (const accessory of accessories) {
      let powered = false;
      let hasPower = false;
      for (const service of accessory.services || []) {
        for (const char of service.characteristics || []) {
          if (char.characteristicType === 'on' || char.characteristicType === 'power_state') {
            hasPower = true;
            const value = getEffectiveValue ? getEffectiveValue(accessory.id, char.characteristicType, char.value) : char.value;
            if (isPowerOn(value)) powered = true;
          }
        }
      }
      if (hasPower) total++;
      if (powered) onCount++;
    }
    return { onCount, total };
  };

  // Get average brightness
  const getAverageBrightness = useCallback(() => {
    let total = 0;
    let count = 0;
    for (const accessory of accessories) {
      for (const service of accessory.services || []) {
        for (const char of service.characteristics || []) {
          if (char.characteristicType === 'brightness') {
            const value = getEffectiveValue ? getEffectiveValue(accessory.id, char.characteristicType, char.value) : char.value;
            const numValue = value !== null && value !== undefined ? Number(value) : null;
            if (numValue !== null && !isNaN(numValue)) {
              total += numValue;
              count++;
            }
          }
        }
      }
    }
    return count > 0 ? Math.round(total / count) : null;
  }, [accessories, getEffectiveValue]);

  // Get average color temperature and range
  const getColorTempInfo = useCallback(() => {
    let total = 0;
    let count = 0;
    let minTemp = 140;
    let maxTemp = 500;
    for (const accessory of accessories) {
      for (const service of accessory.services || []) {
        for (const char of service.characteristics || []) {
          if (char.characteristicType === 'color_temperature' && char.isWritable) {
            const value = getEffectiveValue ? getEffectiveValue(accessory.id, char.characteristicType, char.value) : char.value;
            const numValue = value !== null && value !== undefined ? Number(value) : null;
            if (numValue !== null && !isNaN(numValue)) {
              total += numValue;
              count++;
            }
            // Track min/max from characteristic metadata
            if (char.minValue !== undefined) {
              minTemp = Math.max(minTemp, char.minValue);
            }
            if (char.maxValue !== undefined) {
              maxTemp = Math.min(maxTemp, char.maxValue);
            }
          }
        }
      }
    }
    return count > 0 ? { value: Math.round(total / count), min: minTemp, max: maxTemp } : null;
  }, [accessories, getEffectiveValue]);


  // True when every member counts the same way, so one written value suits them
  // all and the group can stay a single call.
  const blindsShareConvention = useMemo(() => {
    const conventions = new Set(accessories.filter(a =>
      a.services?.some(sv => sv.serviceType === 'window_covering')).map(standardLogicOf));
    return conventions.size <= 1;
  }, [accessories]);

  const blindsConvention = useMemo(() => {
    const first = accessories.find(a => a.services?.some(sv => sv.serviceType === 'window_covering'));
    return first ? standardLogicOf(first) : true;
  }, [accessories]);

  // The blinds as one: where they are, where they are heading, whether any is
  // on its way — each member read exactly as its own tile reads it, so the
  // group cannot say one thing while a member inside it says another.
  const transitsVersion = useTransitsVersion();
  const blinds = useMemo(() => {
    if (!isBlindsGroup) return null;
    const states = accessories
      .filter(a => a.services?.some(sv => sv.serviceType === 'window_covering'))
      .map(coveringStateOf)
      .filter((state): state is CoveringState => state !== null);
    return combineCoveringStates(states);
    // transitsVersion: a move beginning or ending changes the answer without
    // changing the accessories.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessories, isBlindsGroup, transitsVersion]);

  const { onCount, total: powerTotal } = getPowerCounts();

  // Any-on, as it has always been: the icon tint, the wrapper and every
  // "is there anything to show" branch below key off this, and a group with one
  // lamp lit is not an off group.
  const appleHome = useAppTheme() === 'apple-home';
  // The Home app leaves a group that is not responding as it last was, and marks it.
  const groupOn = allNoResponse && !appleHome ? false : onCount > 0;
  const brightness = isLightsGroup ? getAverageBrightness() : null;
  const colorTempInfo = hasColorTemp ? getColorTempInfo() : null;
  const position = blinds?.openness ?? 0;
  // Same vocabulary as a single blind.
  const blindsStatus = blinds ? coveringStatusText(blinds.moving, blinds.opening, position, blinds.started) : '';

  /**
   * Send an openness to the group's blinds, in whatever each one counts in.
   * Both the compact slider and the expanded bar go through here — they used to
   * carry their own copy, and only one of them got the conversion.
   */
  const commitBlindsOpenness = useCallback((openness: number) => {
    if (blindsShareConvention || !onAccessorySlider) {
      onSlider('target_position', fromOpenness(openness, blindsConvention));
      return;
    }
    for (const acc of accessories) {
      if (!acc.services?.some(sv => sv.serviceType === 'window_covering')) continue;
      onAccessorySlider(acc.id, 'target_position', fromOpenness(openness, standardLogicOf(acc)));
    }
  }, [accessories, blindsShareConvention, blindsConvention, onAccessorySlider, onSlider]);

  // A group of blinds nobody can move — a shared view's sensor-only copy, a
  // bridge that publishes position and takes no orders — gets no buttons.
  const blindsWritable = isBlindsGroup && accessories.some(a =>
    getCharacteristic(a, 'target_position')?.isWritable === true);

  /**
   * Stop the ones that are travelling, each where it stands.
   *
   * There is no group write for this: every blind is somewhere different, so
   * each is told the position it is passing through — see coveringStopWrite.
   * The move is called off first, as on a single blind, or one that reports no
   * position_state would go on reading as travelling to where it was sent.
   */
  const stopBlinds = useCallback(() => {
    if (!onAccessorySlider) return;
    for (const acc of accessories) {
      if (!coveringStateOf(acc)?.moving) continue;
      const reading = getCharacteristic(acc, 'current_position')?.value;
      const raw = typeof reading === 'number' || typeof reading === 'string' ? Number(reading) : NaN;
      if (Number.isNaN(raw)) continue;
      endTransit(acc.id, 'target_position', 'stopped');
      onAccessorySlider(acc.id, 'target_position', coveringStopWrite(raw, false).value as number);
    }
  }, [accessories, onAccessorySlider]);

  /**
   * The tile's one press — Open or Close — standing where a group of lights
   * has its Off | On. A group of blinds had nothing there at all, so a closed
   * group could only be opened by dragging the bar in its panel.
   */
  const blindsToggle = (className = '') => blinds && blindsWritable && !editMode && (
    <div
      className={`relative shrink-0 ${className} ${effectiveDisabled ? 'pointer-events-none' : ''}`}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <CoveringToggleButton
        state={blinds}
        onPress={commitBlindsOpenness}
        disabled={allNoResponse}
        viewOnly={effectiveDisabled && !allNoResponse}
        accentClass={iconStyle === 'colourful' ? getIconColor('window_covering')?.accent : undefined}
      />
      {effectiveDisabled && effectiveOnDisabledClick && (
        <div
          className="absolute inset-0 z-50 pointer-events-auto cursor-default"
          onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
        />
      )}
    </div>
  );

  /** The blind drawn as itself: colour is material, hanging from the top. */
  const blindsReadout = (coverageValue: number) => {
    const open = Math.round(100 - coverageValue);
    return open >= 100 ? 'Open' : open <= 0 ? 'Closed' : `${open}%`;
  };
  // The denominator is what *can* be on, not what is in the group: a group
  // holding three lights and a motion sensor could otherwise never read as fully
  // on, and its badge counted the sensor as an unlit lamp.
  const groupState = triState(allNoResponse ? 0 : onCount, powerTotal);
  const isPartiallyOn = !isBlindsGroup && groupState === 'mixed';
  // Only when it adds something. At either end the control's own state already
  // says it, and a screen reader would hear "on, 4 of 4 on".
  const powerDescription = groupState === 'mixed'
    ? powerCountDescription(onCount, powerTotal)
    : undefined;

  // Use white text when group is off and there's a DARK background (not light)
  // Determine the primary service type for the group
  const groupServiceType = isBlindsGroup
    ? 'window_covering'
    : (accessories[0] ? getPrimaryServiceType(accessories[0]) : 'lightbulb') || 'lightbulb';

  // Get colors based on icon style
  const useServiceColors = iconStyle === 'standard' || iconStyle === 'colourful';
  const iconColor = useServiceColors ? getIconColor(groupServiceType) : null;

  // Card and wrapper backgrounds are transparent - handled externally
  const groupCardBgClass = '!bg-transparent';
  const expandedCardBgClass = '!bg-transparent';

  // Create color context value for SliderControl
  const widgetColors = iconColor || DEFAULT_ICON_COLOR;

  // How far on the group is, averaged across its members: a room of lights at
  // half brightness tints half as strongly as one at full. Groups of anything
  // else are binary, and pass null so they paint exactly as they always did.
  const groupIntensity =
    isLightsGroup && brightness !== null ? brightness / 100
      : isBlindsGroup ? position / 100
      : null;

  // This widget renders WidgetWrapper directly rather than through WidgetCard,
  // so it resolves the same tint decision itself. Inputs must match the
  // wrapper's exactly or the ink and the fill will disagree.
  const { onDark: toneOnDark } = useTileTone({
    colors: widgetColors, iconStyle, intensity: groupIntensity, isOn: groupOn,
  });
  const groupOnDark = appleHome || toneOnDark;
  const appleMac = useAppleMac();
  const isPhone = useIsPhone() && !appleMac;

  // One provider serves both the inline card and the overlay, so it stays
  // false — the overlay's own controls opt into the larger sizing explicitly.
  const colorContextValue = {
    colors: widgetColors,
    isOn: groupOn,
    iconStyle,
    expanded: false,
    heroDense: false,
    onDark: groupOnDark,
  };

  // Icon background and text colors
  const groupIconBgClass = iconColor
    ? (groupOn ? iconColor.bg : iconColor.bgOff)
    : (groupOn ? 'bg-primary shadow-sm' : 'bg-muted opacity-30');
  const groupIconTextClass = iconColor
    ? (groupOn ? iconColor.text : iconColor.textOff)
    : (groupOn ? 'text-primary-foreground' : '');

  // Get icon for accessory
  const getServiceIcon = (serviceType: string | null) => {
    switch (serviceType) {
      case 'lightbulb': return <Lightbulb className="h-3 w-3" />;
      case 'switch': return <Power className="h-3 w-3" />;
      case 'outlet': return <Plug className="h-3 w-3" />;
      case 'fan': return <Wind className="h-3 w-3" />;
      case 'window_covering': return <Blinds className="h-3 w-3" />;
      case 'lock': return <Lock className="h-3 w-3" />;
      case 'thermostat': return <Thermometer className="h-3 w-3" />;
      case 'speaker': return <Speaker className="h-3 w-3" />;
      default: return <Power className="h-3 w-3" />;
    }
  };

  const isDragging = dragHandle?.isDragging ?? false;
  // Read from context, not props — same reasoning as WidgetCard's menu items.
  const { historyAvailable, openGroupHistory } = useHistory();
  const canShowHistory = accessories.some(a => historyAvailable(a));
  // A group has no identity of its own — no manufacturer, no model — so prices
  // are those of the product it is mostly made of. Groups had no price surface
  // at all before this, even when every member was a product we track.
  const { deals, isTracked, openPriceHistory } = useDeals();
  const priceMember = useMemo(
    () => pickGroupPriceAccessory(accessories, isTracked, deals),
    [accessories, isTracked, deals],
  );
  // The member tiles live inside the group, so a member's own badge is not on
  // the dashboard to be seen — the group has to carry it.
  const groupDeal = useMemo(
    () => (priceMember ? findDealForAccessory(priceMember, deals)?.deal ?? null : null),
    [priceMember, deals],
  );
  const pins = usePinnedTabs();
  // On touch, hiding is Edit Layout's job — see WidgetCard.
  const { touchMode } = useLayoutEdit();
  const menuOnHide = touchMode ? undefined : onHide;
  const developerMode = useDeveloperMode();

  // Right-click only. On touch a long press lifts the tile into Edit Layout, and
  // an open Radix menu would take the pointer with it — see WidgetCard.
  const hasContextMenu = !disableTooltip && !isDragging && !touchMode;


  // No Response styling (same as WidgetCard)
  const noResponseClass = allNoResponse && !appleHome ? 'opacity-50 grayscale' : '';

  // Hidden styling
  const hiddenClass = isHidden ? 'opacity-40 grayscale' : '';

  // Same actions as an accessory tile — see WidgetCard for why the primary one
  // is hide on the dashboard and remove inside a collection.
  const editPrimaryAction: PrimaryEditAction = onHide
    ? { kind: 'hide', isHidden: !!isHidden, onToggle: onHide, name: group.name }
    : (editMode && onRemove)
      ? { kind: 'remove', label: removeLabel || 'Remove', onRemove }
      : null;

  const showEditActions = editMode || (!!isHidden && !!onHide);
  const editTab: PinnedTab | null = editMode
    ? { type: 'serviceGroup', id: group.id, name: group.name, homeId: accessories[0]?.homeId }
    : null;

  // Always rendered, gated by `visible` — see WidgetCard.
  const editActions = <TileEditActions action={editPrimaryAction} tab={editTab} visible={showEditActions} />;

  // The fallback for a group with no badge to say it for them — see WidgetCard,
  // and homecast-cloud#160 for why it is `!onHide` rather than `!editMode`.
  const hiddenLabel = isHidden && !onHide ? <HiddenLabel /> : null;

  // The press shrink, same as an accessory tile — see WidgetCard for why this
  // is state rather than CSS `:active`. Compact only: the inline card has its
  // sliders and member list inside it, and shrinking those under a drag reads
  // as the card collapsing.
  //
  // The group's own controls never get here — the toggle's wrapper stops
  // pointerdown, and both CardContents stop the click.
  const [pressed, setPressed] = useState(false);
  const pressHandlers = showCompact ? {
    onPointerDown: () => setPressed(true),
    onPointerUp: () => setPressed(false),
    onPointerLeave: () => setPressed(false),
    onPointerCancel: () => setPressed(false),
  } : {};

  const handleCardClick = useCallback(() => {
    if (isDragging || editMode) return;
    if (showCompact) {
      if (!isWidgetExpanded) {
        setIsWidgetExpanded(true);
        setIsExpanded(true);
      } else {
        setIsExpanded(false);
        setIsWidgetExpanded(false);
      }
    } else {
      setIsExpanded(prev => !prev);
    }
  }, [isDragging, editMode, showCompact, isWidgetExpanded]);

  // Compact subtitle text.
  //
  // Mixed is the case the thumb is deliberately vague about — it says "some",
  // so the line says which some. At either end it is precise already, and
  // "4 of 4 on" is that same fact done as arithmetic; the word is quicker to
  // read and does not grow with the group.
  const compactSubtitle = allNoResponse
    ? 'No Response'
    : isBlindsGroup ? blindsStatus
    : powerTotal === 0 ? memberCountLabel(accessories.length)
    : groupState === 'mixed' ? powerCountDescription(onCount, powerTotal)
    : groupState === 'on' ? 'On'
    : 'Off';

  // The same, as the tile's reading — the large words an accessory tile shows,
  // so a group sitting among accessories reads the same way. A group with no
  // power to report keeps its member count as a plain subtitle.
  const compactReading: TileReading | undefined = isBlindsGroup
    ? coveringReading(blinds ?? { openness: 0, target: 0, moving: false, opening: false, headingKnown: false })
    : powerTotal === 0 ? undefined
    : groupState === 'mixed' ? { value: `${onCount} of ${powerTotal}`, detail: 'on' }
    : { value: groupState === 'on' ? 'On' : 'Off' };

  // Editing is for arranging, not operating. The group's switches and sliders are
  // scattered through this card, so rather than gate each one, the whole card goes
  // inert and the drag handle alone is given its pointer events back. The
  // visibility button is a sibling of the Card, so it keeps working either way.
  // What the group is made of, for its icon: a group of sockets is not a light.
  const groupType = isBlindsGroup ? 'window_covering' : isLightsGroup ? 'lightbulb' : (accessories[0] ? getPrimaryServiceType(accessories[0]) : null) ?? 'switch';
  const appleGroupTile = (
    <AppleTile
      title={getDisplayName(group.name, roomName)}
      litType={groupOn ? groupType : undefined}
      noResponse={allNoResponse}
      status={!allNoResponse && compactReading
        ? <>{compactReading.value}{compactReading.detail ? <> {compactReading.detail}</> : null}</>
        : compactSubtitle}
      glyph={(
        <AppleGlyph
          serviceType={groupType}
          on={groupOn}
          disc
          fallback={<Power />}
        />
      )}
      control={isBlindsGroup ? blindsToggle() : editMode ? undefined : (
        <button
          type="button"
          role="switch"
          aria-checked={groupState === 'mixed' ? 'mixed' : groupState === 'on'}
          aria-label={getDisplayName(group.name, roomName)}
          aria-description={powerDescription}
          disabled={effectiveDisabled}
          onClick={() => onToggle(groupState !== 'on')}
        />
      )}
    />
  );

  const cardContent = (
    <Card
      className={`relative ${groupCardBgClass} ${noResponseClass} ${hiddenClass} ${editMode ? 'pointer-events-none' : 'cursor-pointer'}`}
      onClick={handleCardClick}
      {...pressHandlers}
    >
      {/* p-3, not a fixed 14px. An accessory tile uses p-3 — 0.75rem — and a
          hard-coded 14px sat beside it in the same grid at a visibly different
          size, and by a different amount at each text size back when the setting
          still moved the root font size. Same unit, same tile. */}
      <CardHeader className={`relative ${showCompact ? (appleHome ? 'p-0' : 'p-3') : `p-4 ${(isBlindsGroup || (isLightsGroup && groupOn && (brightness !== null || colorTempInfo))) ? 'pb-2' : 'pb-4'}`}`}>
        {/* On the header, not the Card: this card grows in place when the group
            is opened inline, and a badge anchored to the Card would ride down
            to the bottom of the member list. An accessory tile has no such
            problem — it expands into an overlay and never changes size. */}
        {groupDeal && priceMember && (
          <DealBadge deal={groupDeal} onSeeFullHistory={() => openPriceHistory(priceMember)} />
        )}
        {showCompact ? (
          // Compact mode - vertical layout matching preview style
          <div
            className={`${isDragging ? 'cursor-grabbing' : 'cursor-pointer'} ${editMode ? 'pointer-events-auto' : ''}`}
            {...(dragHandle?.attributes || {})}
            {...(dragHandle?.listeners || {})}
          >
            {appleHome ? appleGroupTile : <div className="space-y-2">
              <div className="flex items-start justify-between">
                <PendingRing pendingKey={groupKey(group.id)} pending={blinds?.moving || undefined} className={`h-8 w-8 ${groupIconTextClass}`}>
                  <div className={`shrink-0 flex items-center justify-center h-8 w-8 rounded-full ${groupIconBgClass} ${groupIconTextClass}`}>
                    {isBlindsGroup
                      ? <Blinds className="h-4 w-4" />
                      : <Lightbulb className="h-4 w-4" />
                    }
                  </div>
                </PendingRing>
                {blindsToggle('scale-90 origin-top-right')}
                {!isBlindsGroup && !editMode && (
                  <div
                    className={`relative shrink-0 scale-90 origin-top-right ${effectiveDisabled ? 'pointer-events-none' : ''}`}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <PowerSegments
                      state={groupState}
                      onCheckedChange={onToggle}
                      disabled={effectiveDisabled}
                      className="shrink-0"
                      label={getDisplayName(group.name, roomName)}
                      description={powerDescription}
                      pendingKey={groupKey(group.id)}
                      checkedColorClass={iconStyle === 'colourful' && iconColor ? iconColor.switchBg : undefined}
                    />
                    {effectiveDisabled && effectiveOnDisabledClick && (
                      <div
                        className="absolute inset-0 z-50 pointer-events-auto cursor-default"
                        onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
                      />
                    )}
                  </div>
                )}
              </div>
              <div>
                {compactReading ? (
                  <TileNameAndReading
                    title={getDisplayName(group.name, roomName)}
                    reading={compactReading}
                    isReachable={!allNoResponse}
                    location={locationSubtitle}
                  />
                ) : (
                  <>
                    <CardTitle className={`text-xs font-medium truncate `}>
                      {getDisplayName(group.name, roomName)}
                    </CardTitle>
                    <CardDescription className={`text-[10px] mt-0.5 truncate `}>
                      {locationSubtitle
                        ? <>{compactSubtitle}<span className="opacity-60"> {locationSubtitle}</span></>
                        : compactSubtitle}
                    </CardDescription>
                  </>
                )}
              </div>
            </div>}
          </div>
        ) : (
          // Non-compact mode - horizontal layout
          <div className="flex items-center justify-between gap-2">
            <div
              className={`flex items-center min-w-0 flex-1 gap-2 ${isDragging ? 'cursor-grabbing' : 'cursor-pointer'} ${editMode ? 'pointer-events-auto' : ''}`}
              {...(dragHandle?.attributes || {})}
              {...(dragHandle?.listeners || {})}
            >
              <PendingRing pendingKey={groupKey(group.id)} pending={blinds?.moving || undefined} className={`h-8 w-8 ${groupIconTextClass}`}>
                <div className={`shrink-0 flex items-center justify-center h-8 w-8 rounded-full ${groupIconBgClass} ${groupIconTextClass}`}>
                  {isBlindsGroup
                    ? <Blinds className="h-4 w-4" />
                    : <Lightbulb className="h-4 w-4" />
                  }
                </div>
              </PendingRing>
              <div className="min-w-0">
                <CardTitle className={`truncate font-medium leading-tight text-sm `}>
                  {getDisplayName(group.name, roomName)}
                </CardTitle>
                <CardDescription className={`text-xs mt-0.5 `}>
                  <span className="flex flex-wrap items-center gap-x-1.5">
                    <span className="whitespace-nowrap">
                      {allNoResponse
                        ? 'No Response'
                        : isBlindsGroup ? blindsStatus : memberCountLabel(accessories.length)}
                    </span>
                    {locationSubtitle && <span className="opacity-60">{locationSubtitle}</span>}
                  </span>
                  {!allNoResponse && (
                    <GroupStatusLine
                      onCount={onCount}
                      showOn={isPartiallyOn}
                      unreachableCount={someNoResponse ? unreachableCount : 0}
                    />
                  )}
                </CardDescription>
              </div>
            </div>
            {blindsToggle()}
            {!isBlindsGroup && !editMode && (
              <div
                className={`relative shrink-0 ${effectiveDisabled ? 'pointer-events-none' : ''}`}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <PowerSegments
                  state={groupState}
                  onCheckedChange={onToggle}
                  disabled={effectiveDisabled}
                  className="shrink-0"
                  label={getDisplayName(group.name, roomName)}
                  description={powerDescription}
                  pendingKey={groupKey(group.id)}
                  checkedColorClass={iconStyle === 'colourful' && iconColor ? iconColor.switchBg : undefined}
                />
                {effectiveDisabled && effectiveOnDisabledClick && (
                  <div
                    className="absolute inset-0 z-50 pointer-events-auto cursor-default"
                    onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </CardHeader>
      <AnimatedCollapse open={!editMode && !showCompact && !allNoResponse && (isBlindsGroup || (isLightsGroup && groupOn && (brightness !== null || colorTempInfo !== null)))}>
        <CardContent className={`relative px-4 pb-3 pt-1 space-y-2 ${effectiveDisabled ? 'pointer-events-none' : ''}`} onClick={(e) => e.stopPropagation()}>
          {isBlindsGroup && (
            <SliderControl
              label="All Blinds"
              value={position}
              step={5}
              unit="%"
              // The bar is openness; the devices are not, necessarily. When the
              // members agree the group write carries one converted number, as
              // before. When they disagree no single number can serve them, so
              // each is written its own — correctness over one round trip.
              onCommit={commitBlindsOpenness}
              disabled={effectiveDisabled}
              trackBgClass="bg-muted/25"
            />
          )}
          {isLightsGroup && groupOn && brightness !== null && (
            <SliderControl
              label="All Lights"
              value={brightness}
              step={1}
              unit="%"
              onCommit={(v) => onSlider('brightness', v)}
              disabled={effectiveDisabled}
              trackBgClass="bg-muted/25"
            />
          )}
          {isLightsGroup && groupOn && colorTempInfo && (
            <SliderControl
              label="Color Temp"
              // Mirrored axis — warm left, cool right. See shared/colorTemp.
              value={mirrorMired(colorTempInfo.value, colorTempInfo.min, colorTempInfo.max)}
              min={colorTempInfo.min}
              max={colorTempInfo.max}
              step={10}
              formatValue={(v) => formatMirroredAsKelvin(v, colorTempInfo.min, colorTempInfo.max)}
              onCommit={(v) => onSlider('color_temperature', mirrorMired(v, colorTempInfo.min, colorTempInfo.max))}
              disabled={effectiveDisabled}
              trackBgClass={iconStyle === 'colourful' ? "bg-gradient-to-r from-orange-200/60 to-sky-200/60" : "bg-muted/25"}
              trackColorClass={iconStyle === 'colourful' ? "bg-gradient-to-r from-orange-400 to-sky-400" : undefined}
              fixedGradient={iconStyle === 'colourful'}
            />
          )}
          {effectiveDisabled && effectiveOnDisabledClick && (
            <div
              className="absolute inset-0 z-50 pointer-events-auto cursor-default"
              onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
            />
          )}
        </CardContent>
      </AnimatedCollapse>
      <AnimatedCollapse open={isExpanded && !showCompact}>
        {/* px-4 to match this card's own header and slider content — the same
            one-margin rule as the overlay panel, one rung down. */}
        <CardContent className={`relative px-4 pb-3 pt-0 ${effectiveDisabled ? 'pointer-events-none' : ''}`} onClick={(e) => e.stopPropagation()}>
          <div
            ref={membersListRef}
            className={`space-y-2 pt-1 ${membersListMaxHeight !== null ? 'overflow-y-auto [scrollbar-gutter:stable_both-edges]' : ''}`}
            style={membersListMaxHeight !== null ? { maxHeight: membersListMaxHeight } : undefined}
          >
            {accessories.map((accessory) => {
              const isBlind = accessory.services?.some(s => s.serviceType === 'window_covering');
              const serviceType = getPrimaryServiceType(accessory);

              // Get power state
              let powerCharType: string | null = null;
              let accIsOn = false;
              for (const service of accessory.services || []) {
                for (const char of service.characteristics || []) {
                  if (char.characteristicType === 'on' || char.characteristicType === 'power_state') {
                    powerCharType = char.characteristicType;
                    const value = getEffectiveValue ? getEffectiveValue(accessory.id, char.characteristicType, char.value) : char.value;
                    accIsOn = value === true || value === 1 || value === '1' || value === 'true';
                    break;
                  }
                }
              }

              // Get position for blinds
              let accPosition = 0;
              if (isBlind) {
                for (const service of accessory.services || []) {
                  for (const char of service.characteristics || []) {
                    if (char.characteristicType === 'current_position') {
                      const value = getEffectiveValue ? getEffectiveValue(accessory.id, char.characteristicType, char.value) : char.value;
                      accPosition = Number(value) || 0;
                      accIsOn = accPosition > 50;
                      break;
                    }
                  }
                }
              }

              // Get accessory-specific icon color for colourful mode
              const accIconColor = getIconColor(serviceType);

              // Use colorful theme colors for inline accessories
              const accCardBgClass = iconStyle === 'colourful' && accIconColor && accIsOn
                ? accIconColor.cardBg
                : isDarkBackground
                  ? (accIsOn ? 'bg-white/20' : 'bg-white/10')
                  : (accIsOn ? 'bg-primary/10' : 'bg-muted/30');
              const accIconBgClass = iconStyle === 'colourful' && accIconColor
                ? (accIsOn ? `${accIconColor.bg} ${accIconColor.text}` : `${accIconColor.bgOff} ${accIconColor.textOff}`)
                : (accIsOn ? 'bg-primary/20 text-primary' : 'bg-muted');
              const isAccessoryExpanded = expandedAccessoryId === accessory.id;

              // Blur tint for expanded overlay

              return (
                <div
                  key={accessory.id}
                  className="relative cursor-pointer"
                  onClick={() => setExpandedAccessoryId(isAccessoryExpanded ? null : accessory.id)}
                >
                  <div className={`rounded-md px-2 py-1.5 ${accCardBgClass} ${isBlind ? 'space-y-2' : ''}`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className={`flex h-6 w-6 shrink-0 items-center justify-center rounded ${accIconBgClass}`}>
                          {getServiceIcon(serviceType)}
                        </div>
                        <span className="truncate text-xs">{getDisplayName(accessory.name, accessory.roomName)}</span>
                        {isBlind && (
                          <span className="text-[10px] text-muted-foreground">{accPosition}%</span>
                        )}
                      </div>
                      {!isBlind && powerCharType && onAccessoryToggle && (
                        <PowerSegments
                          state={accIsOn ? 'on' : 'off'}
                          onCheckedChange={() => onAccessoryToggle(accessory.id, powerCharType!, accIsOn)}
                          disabled={effectiveDisabled || !accessory.isReachable}
                          size="compact"
                          pendingKey={accessoryKey(accessory.id)}
                          label={getDisplayName(accessory.name, accessory.roomName)}
                          checkedColorClass={iconStyle === 'colourful' && iconColor ? iconColor.switchBg : undefined}
                        />
                      )}
                    </div>
                    {isBlind && onAccessorySlider && (
                      <div className="pl-8" onClick={(e) => e.stopPropagation()}>
                        <Slider
                          value={[accPosition]}
                          min={0}
                          max={100}
                          step={5}
                          onValueCommit={(v) => onAccessorySlider(accessory.id, 'target_position', v[0])}
                          disabled={effectiveDisabled || !accessory.isReachable}
                          className="w-full"
                          trackColorClass={iconStyle === 'colourful' && iconColor ? iconColor.sliderTrack : undefined}
                          trackBgClass="bg-muted/25"
                        />
                      </div>
                    )}
                  </div>
                  {onAccessoryToggle && onAccessorySlider && getEffectiveValue && (
                    <ExpandedOverlay
                      isExpanded={isAccessoryExpanded}
                      onClose={() => setExpandedAccessoryId(null)}
                     
                    >
                      {/* expanded renders the larger overlay layout; the card stays transparent so ExpandedOverlay's blur layer shows through */}
                      <AccessoryWidget
                        accessory={accessory}
                        onToggle={onAccessoryToggle}
                        onSlider={onAccessorySlider}
                        getEffectiveValue={getEffectiveValue}
                        compact={false}
                        iconStyle={iconStyle}
                        disabled={effectiveDisabled}
                        expanded={true}
                        onShare={onShareAccessory ? () => onShareAccessory(accessory) : undefined}
                      />
                    </ExpandedOverlay>
                  )}
                </div>
              );
            })}
          </div>
        </CardContent>
      </AnimatedCollapse>
    </Card>
  );

  const handleExpandedCardClick = useCallback(() => {
    setIsExpanded(false);
    setIsWidgetExpanded(false);
  }, []);

  // Expanded card content for the overlay (non-compact, shares state with parent)
  // Group panels offer the same actions as accessory panels.
  const groupActions: ExpandedAction[] = [];
  if (canShowHistory) {
    groupActions.push({ key: 'analytics', icon: 'analytics', label: 'Analytics', onClick: () => openGroupHistory(group, accessories) });
  }
  if (priceMember) {
    groupActions.push({ key: 'prices', icon: 'prices', label: 'Prices', ariaLabel: 'Price & Deals', onClick: () => openPriceHistory(priceMember) });
  }
  if (onShare) {
    groupActions.push({ key: 'share', icon: 'share', label: 'Share', onClick: onShare });
  }
  // No Pin here, for the reason WidgetCard states at length: Edit Layout's
  // badge is where a phone pins from, and the panel was a second route to it.
  // homecast-cloud#173.
  //
  // All of it behind the header's ⋯, whether the members are showing or not.
  // It was a row of words after the member tiles, inside their collapse — so a
  // group with its accessories folded away offered none of it at all.
  const menuActions = extraActions?.length ? [...groupActions, ...extraActions] : groupActions;

  const memberTiles = (
    <div
      ref={membersGridRef}
      // A scrollbar allowance belongs on both edges or neither: padding
      // only the right shifts the tiles off the panel's centre line even
      // where the scrollbar is an overlay and costs no width at all —
      // which is every Mac. `stable both-edges` reserves the gutter
      // symmetrically where one is really taken, and nothing where it is
      // not. Ignored on WebKit before 18.2, which lands back on "no
      // gutter" — still centred, which is the half that mattered.
      className={`grid grid-cols-2 gap-[10px] pt-1 ${membersGridMaxHeight !== null ? 'overflow-y-auto [scrollbar-gutter:stable_both-edges]' : ''}`}
      style={membersGridMaxHeight !== null ? { maxHeight: membersGridMaxHeight } : undefined}
    >
      {accessories.map((accessory) => {
        const isAccessoryExpanded = expandedAccessoryId === accessory.id;
        return (
          <div
            key={accessory.id}
            data-expandable-widget
            className="relative cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              setExpandedAccessoryId(isAccessoryExpanded ? null : accessory.id);
            }}
          >
            {onAccessoryToggle && onAccessorySlider && getEffectiveValue && (
              <>
                <AccessoryWidget
                  accessory={accessory}
                  onToggle={onAccessoryToggle}
                  onSlider={onAccessorySlider}
                  getEffectiveValue={getEffectiveValue}
                  compact
                  iconStyle={iconStyle}
                  disabled={effectiveDisabled}
                />
                <ExpandedOverlay
                  isExpanded={isAccessoryExpanded}
                  onClose={() => setExpandedAccessoryId(null)}
                >
                  <AccessoryWidget
                    accessory={accessory}
                    onToggle={onAccessoryToggle}
                    onSlider={onAccessorySlider}
                    getEffectiveValue={getEffectiveValue}
                    compact={false}
                    expanded
                    iconStyle={iconStyle}
                    disabled={effectiveDisabled}
                    onShare={onShareAccessory ? () => onShareAccessory(accessory) : undefined}
                  />
                </ExpandedOverlay>
              </>
            )}
          </div>
        );
      })}
    </div>
  );

  const appleName = getDisplayName(group.name, roomName);
  const appleState = !allNoResponse && compactReading
    ? <>{compactReading.value}{compactReading.detail ? <> {compactReading.detail}</> : null}</>
    : compactSubtitle;
  const lightHue = hasColorControl ? { h: averageOf('hue'), s: averageOf('saturation') } : null;
  // As one accessory's card is: a control, its colours, and a gear. Who is in
  // the group is behind the gear, where the Home app keeps it.
  const appleCard = () => (
    <Card
      className="ah-panel"
      style={{ ['--ah-fill' as string]: applePanelFill(groupType) }}
      onClick={(e) => e.stopPropagation()}
    >
      <h3 className="ah-panel-title">{appleName}</h3>
      <p className="ah-panel-state">{appleState}</p>
      <div className={`ah-panel-body ${effectiveDisabled ? 'pointer-events-none' : ''}`}>
        <div className="ah-panel-hero">
          {isBlindsGroup ? (
            <VerticalSlider
              value={100 - (blinds?.target ?? position)}
              ghostValue={100 - position}
              readoutValue={100 - position}
              pending={!!blinds?.moving && !blinds.started}
              commitMode="release"
              invert
              step={5}
              onCommit={(v) => commitBlindsOpenness(100 - v)}
              disabled={effectiveDisabled}
              icon={Blinds}
              label={appleName}
              formatValue={blindsReadout}
              fillClassName=""
            />
          ) : isLightsGroup && brightness !== null ? (
            <VerticalSlider
              value={groupOn ? brightness : 0}
              onCommit={(v) => { if (!groupOn && v > 0) onToggle(true); onSlider('brightness', v); }}
              disabled={effectiveDisabled}
              icon={Lightbulb}
              label="Brightness"
              fillClassName=""
              fillStyle={{ backgroundColor: lightHue ? hsvCss(lightHue.h, lightHue.s) : colorTempInfo ? miredCss(colorTempInfo.value, colorTempInfo.min, colorTempInfo.max) : '#ffd94a' }}
            />
          ) : null}
          {!isBlindsGroup && (
            <ColoredSwitch state={groupState} onCheckedChange={onToggle} disabled={effectiveDisabled} aria-label={appleName} description={powerDescription} />
          )}
        </div>
        {isLightsGroup && brightness !== null && (lightHue || colorTempInfo) && (
          <div className="ah-panel-more">
            <div>
              <AppleColours
                colour={lightHue ?? undefined}
                onColour={(c) => { onSlider('hue', c.h); onSlider('saturation', c.s); }}
                temperature={colorTempInfo ? { mired: colorTempInfo.value, min: colorTempInfo.min, max: colorTempInfo.max } : undefined}
                onTemperature={(m) => onSlider('color_temperature', m)}
                brightness={groupOn ? brightness : 0}
                onBrightness={(v) => { if (!groupOn && v > 0) onToggle(true); onSlider('brightness', v); }}
                disabled={effectiveDisabled}
              />
            </div>
          </div>
        )}
        {blinds?.moving && blindsWritable && (
          <CoveringPanelButtons state={blinds} onOpen={() => commitBlindsOpenness(100)} onClose={() => commitBlindsOpenness(0)}
            onStop={onAccessorySlider ? stopBlinds : undefined} disabled={allNoResponse} viewOnly={effectiveDisabled && !allNoResponse} onDark />
        )}
      </div>
      <AppleSettingsSheet
        title={appleName}
        state={appleState}
        type={groupType}
        room={roomName}
        home={onHide ? { shown: !isHidden, onChange: onHide } : undefined}
        actions={menuActions}
        members={{ count: accessories.length, content: memberTiles }}
      />
      {effectiveDisabled && effectiveOnDisabledClick && (
        <div className="absolute inset-0 z-50 pointer-events-auto cursor-default" onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }} />
      )}
    </Card>
  );

  const expandedCardContent = appleHome ? appleCard() : (
    <Card className={`relative ${expandedCardBgClass} ${noResponseClass} cursor-pointer`} onClick={handleExpandedCardClick}>
      <CardHeader className={`p-5 ${(isBlindsGroup || (isLightsGroup && groupOn && (brightness !== null || colorTempInfo))) ? 'pb-2' : 'pb-5'}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center min-w-0 flex-1 gap-2.5 cursor-pointer">
            <PendingRing pendingKey={groupKey(group.id)} pending={blinds?.moving || undefined} className={`h-11 w-11 ${groupIconTextClass}`}>
              <div className={`shrink-0 flex items-center justify-center h-11 w-11 rounded-full ${groupIconBgClass} ${groupIconTextClass}`}>
                {isBlindsGroup
                  ? <Blinds className="h-5 w-5" />
                  : <Lightbulb className="h-5 w-5" />
                }
              </div>
            </PendingRing>
            <div className="min-w-0">
              <CardTitle className={`truncate font-medium leading-tight text-base `}>
                {getDisplayName(group.name, roomName)}
              </CardTitle>
              <CardDescription className={`text-sm mt-0.5 `}>
                <span className="whitespace-nowrap">
                  {allNoResponse
                    ? 'No Response'
                    : isBlindsGroup ? blindsStatus : memberCountLabel(accessories.length)}
                </span>
                {!allNoResponse && (
                  <GroupStatusLine
                    onCount={onCount}
                    showOn={isPartiallyOn}
                    unreachableCount={someNoResponse ? unreachableCount : 0}
                  />
                )}
              </CardDescription>
            </div>
          </div>
          <ExpandedActionMenu actions={menuActions} title={getDisplayName(group.name, roomName)} onDark={groupOnDark} />
        </div>
      </CardHeader>
      <AnimatedCollapse open={!allNoResponse && (isBlindsGroup || (isLightsGroup && groupOn && brightness !== null))}>
        <CardContent className={`relative px-5 pb-4 pt-1 ${effectiveDisabled ? 'pointer-events-none' : ''}`} onClick={(e) => e.stopPropagation()}>
          {/* Brightness and colour sit side by side as tall bars, the way Apple
              Home shows them, rather than stacked horizontal sliders that read
              as a settings form. */}
          <div className="flex justify-center gap-[12px]">
            {isBlindsGroup && (
              <div className="h-[220px] w-[132px]">
                <VerticalSlider
                  // Coverage, filling from the top, exactly as a single blind
                  // draws itself — this bar showed openness growing upward, so
                  // a closed group read as an empty track labelled 0%.
                  // The fill is the order and the lighter band the travel still
                  // owed, as on a single blind: drawing only where they are
                  // threw the bar back on release and crawled it up again.
                  value={100 - (blinds?.target ?? position)}
                  ghostValue={100 - position}
                  readoutValue={100 - position}
                  pending={!!blinds?.moving && !blinds.started}
                  commitMode="release"
                  invert
                  step={5}
                  onCommit={(v) => commitBlindsOpenness(100 - v)}
                  disabled={effectiveDisabled}
                  icon={Blinds}
                  formatValue={blindsReadout}
                  fillClassName="bg-violet-400/80"
                  trackClassName="bg-black/10"
                  className="h-full text-slate-900"
                  dense
                />
              </div>
            )}
            {isLightsGroup && groupOn && brightness !== null && (
              <div className="h-[220px] w-[132px]">
                <VerticalSlider
                  value={brightness}
                  step={1}
                  onCommit={(v) => onSlider('brightness', v)}
                  disabled={effectiveDisabled}
                  icon={Lightbulb}
                  label="Brightness"
                  fillStyle={{ backgroundColor: 'hsl(45 95% 58%)' }}
                  fillClassName=""
                  trackClassName="bg-black/10"
                  className="h-full text-slate-900"
                  dense
                />
              </div>
            )}
            {isLightsGroup && groupOn && colorTempInfo && (
              <div className="h-[220px] w-[132px]">
                <VerticalSlider
                  // Mirrored axis, so travelling up the bar gets cooler — which
                  // is the direction its gradient has always been painted in.
                  value={mirrorMired(colorTempInfo.value, colorTempInfo.min, colorTempInfo.max)}
                  min={colorTempInfo.min}
                  max={colorTempInfo.max}
                  step={10}
                  onCommit={(v) => onSlider('color_temperature', mirrorMired(v, colorTempInfo.min, colorTempInfo.max))}
                  disabled={effectiveDisabled}
                  icon={Palette}
                  label="Color Temp"
                  formatValue={(v) => formatMirroredAsKelvin(v, colorTempInfo.min, colorTempInfo.max)}
                  fillClassName="bg-gradient-to-t from-orange-300 to-sky-300"
                  fixedGradient
                  trackClassName="bg-gradient-to-t from-orange-200/40 to-sky-200/40"
                  className="h-full text-slate-900"
                  dense
                />
              </div>
            )}
          </div>
          {blinds && blindsWritable && (
            // Under the bar, as on a single blind's panel.
            <div className="mt-[14px]">
              <CoveringPanelButtons
                state={blinds}
                onOpen={() => commitBlindsOpenness(100)}
                onClose={() => commitBlindsOpenness(0)}
                onStop={onAccessorySlider ? stopBlinds : undefined}
                disabled={allNoResponse}
                viewOnly={effectiveDisabled && !allNoResponse}
                onDark={groupOnDark}
              />
            </div>
          )}
          {isLightsGroup && groupOn && hasColorControl && (
            <div className="mt-[14px] space-y-[12px]">
              <ColorSwatchRow
                hue={averageOf('hue')}
                saturation={averageOf('saturation')}
                onSelect={(h, sat) => {
                  onSlider('hue', h);
                  onSlider('saturation', sat);
                }}
                pickerOpen={pickerOpen}
                onTogglePicker={() => setPickerOpen(o => !o)}
                disabled={effectiveDisabled}
              />
              {pickerOpen && (
                <ColorControl
                  hue={averageOf('hue')}
                  saturation={averageOf('saturation')}
                  onCommitHue={(v) => {
                    onSlider('hue', v);
                    if (averageOf('saturation') === 0) onSlider('saturation', 100);
                  }}
                  onCommitSaturation={(v) => onSlider('saturation', v)}
                  disabled={effectiveDisabled}
                />
              )}
            </div>
          )}
          {effectiveDisabled && effectiveOnDisabledClick && (
            <div
              className="absolute inset-0 z-50 pointer-events-auto cursor-default"
              onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
            />
          )}
        </CardContent>
      </AnimatedCollapse>
      {!isBlindsGroup && (
        // Off | On under the bars, as on a light's own tall panel: the header's
        // corner is ⋯'s now, and holding both cut the group's name short.
        <div className="flex justify-center px-5 pb-4">
          <div
            className={`relative shrink-0 ${effectiveDisabled ? 'pointer-events-none' : ''}`}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <PowerSegments
              state={groupState}
              onCheckedChange={onToggle}
              disabled={effectiveDisabled}
              className="shrink-0"
              label={getDisplayName(group.name, roomName)}
              description={powerDescription}
              pendingKey={groupKey(group.id)}
              checkedColorClass={iconStyle === 'colourful' && iconColor ? iconColor.switchBg : undefined}
            />
            {effectiveDisabled && effectiveOnDisabledClick && (
              <div
                className="absolute inset-0 z-50 pointer-events-auto cursor-default"
                onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
              />
            )}
          </div>
        </div>
      )}
      <AnimatedCollapse open={isExpanded}>
        {/* px-5, the same inset as the header above and the bars between them.
            This was px-4 with a pr-1 on the grid below, and 16 + 4 happens to
            equal 20 — so the right edge lined up by accident while the left sat
            a rung proud of the title, and the action cluster, which gets no
            pr-1, stuck out on the right instead. Three sections of one panel
            need one margin. */}
        <CardContent className={`relative px-5 pb-4 pt-0 ${effectiveDisabled ? 'pointer-events-none' : ''}`} onClick={(e) => e.stopPropagation()}>
          {/* The members are the same compact tiles as the dashboard, in a grid.
              A list of name-plus-toggle rows could only ever switch a light on
              or off; a tile opens into the light's own expanded controls, which
              is what you want when one bulb in the group is wrong. */}
          {memberTiles}
          {effectiveDisabled && effectiveOnDisabledClick && (
            <div
              className="absolute inset-0 z-50 pointer-events-auto cursor-default"
              onClick={(e) => { e.stopPropagation(); effectiveOnDisabledClick(); }}
            />
          )}
        </CardContent>
      </AnimatedCollapse>
    </Card>
  );

  // The controls inside draw themselves as an opened accessory's do; the tile
  // they opened from keeps its own.
  const applePanelContent = appleHome
    ? <WidgetColorContext.Provider value={{ ...colorContextValue, applePanel: true, isOn: groupOn, appleType: groupType, appleSwitch: isBlindsGroup ? undefined : isLightsGroup && brightness !== null ? 'bar' : 'slab' }}>{expandedCardContent}</WidgetColorContext.Provider>
    : expandedCardContent;

  // Close overlay when mouse leaves
  const handleOverlayMouseLeave = useCallback(() => {
    setIsWidgetExpanded(false);
    setIsExpanded(false);
    setExpandedAccessoryId(null);
  }, []);

  const wiggleOffset = editMode ? { '--wiggle-offset': `${(group.id.charCodeAt(0) % 5) * 0.05}deg` } as React.CSSProperties : undefined;
  const wiggleClass = editMode ? 'wiggle' : '';

  // Already inside somebody else's panel: hand back the big card on its own.
  // No context menu (the panel is not a tile to right-click) and no nested
  // ExpandedOverlay (this IS the expansion).
  if (expanded) {
    return (
      <WidgetColorContext.Provider value={colorContextValue}>
        <WidgetWrapper isOn={groupOn} iconStyle={iconStyle} tint={iconColor?.tint} tintAlpha={iconColor?.tintAlpha} intensity={groupIntensity} panel>
          {applePanelContent}
        </WidgetWrapper>
      </WidgetColorContext.Provider>
    );
  }

  if (hasContextMenu) {
    return (
      <div className={wiggleClass} style={wiggleOffset}>
      <WidgetColorContext.Provider value={colorContextValue}>
        <WidgetWrapper isOn={groupOn} iconStyle={iconStyle} tint={iconColor?.tint} tintAlpha={iconColor?.tintAlpha} intensity={groupIntensity} pressed={pressed} hiddenItem={!!isHidden}>
          <ContextMenu>
            <ContextMenuTrigger asChild>
              {cardContent}
            </ContextMenuTrigger>
            <ContextMenuContent className="w-56">
              <ContextMenuLabel className="text-xs text-muted-foreground font-normal">
                {[group.name, homeName, roomName].filter(Boolean).join(' · ')}
              </ContextMenuLabel>
              <ContextMenuSeparator />
              {/* Counts and averages are a Developer Mode readout, as on an
                  accessory tile — see WidgetCard. The tile already carries
                  "3 of 4 on". */}
              {developerMode && (
                <>
                  <div className="flex justify-between px-2 py-1.5 text-sm">
                    <span className="text-muted-foreground">Accessories</span>
                    <span>{accessories.length}</span>
                  </div>
                  {!isBlindsGroup && (
                    <div className="flex justify-between px-2 py-1.5 text-sm">
                      <span className="text-muted-foreground">On</span>
                      <span>{onCount} / {powerTotal}</span>
                    </div>
                  )}
                  {isLightsGroup && brightness !== null && (
                    <div className="flex justify-between px-2 py-1.5 text-sm">
                      <span className="text-muted-foreground">Brightness (avg)</span>
                      <span>{brightness}%</span>
                    </div>
                  )}
                  {isBlindsGroup && (
                    <div className="flex justify-between px-2 py-1.5 text-sm">
                      <span className="text-muted-foreground">Position (avg)</span>
                      <span>{position}%</span>
                    </div>
                  )}
                  <ContextMenuSeparator />
                </>
              )}
              {canShowHistory && (
                <ContextMenuItem onClick={() => openGroupHistory(group, accessories)}>
                  <LineChart className="h-4 w-4 mr-2" />
                  Analytics
                </ContextMenuItem>
              )}
              {priceMember && (
                <ContextMenuItem onClick={() => openPriceHistory(priceMember)}>
                  <Tag className="h-4 w-4 mr-2" />
                  Price &amp; Deals
                </ContextMenuItem>
              )}
              {onShare && (
                <ContextMenuItem onClick={onShare}>
                  <Share2 className="h-4 w-4 mr-2" />
                  Share Accessory Group
                </ContextMenuItem>
              )}
              <PinTabMenuItem
                tab={{
                  type: 'serviceGroup',
                  id: group.id,
                  name: group.name,
                  // A group carries its own homeId when the relay sent one;
                  // otherwise its members all share one, so any will do.
                  homeId: group.homeId ?? accessories[0]?.homeId,
                }}
              />
              {onDebug && (
                <ContextMenuItem onClick={onDebug}>
                  <Bug className="h-4 w-4 mr-2" />
                  Debug Accessory Group
                </ContextMenuItem>
              )}
              <ContextMenuItem onClick={() => {
                if (showCompact) {
                  // In compact mode, need to open the expanded overlay first
                  if (isExpanded && isWidgetExpanded) {
                    // Devices are showing, close everything
                    setIsExpanded(false);
                    setIsWidgetExpanded(false);
                  } else {
                    // Show devices
                    setIsWidgetExpanded(true);
                    setIsExpanded(true);
                  }
                } else {
                  setIsExpanded(!isExpanded);
                }
              }}>
                <Eye className="h-4 w-4 mr-2" />
                {(showCompact ? (isExpanded && isWidgetExpanded) : isExpanded) ? 'Hide Accessories' : 'Show Accessories'}
              </ContextMenuItem>
              {menuOnHide && (
                <ContextMenuItem onClick={menuOnHide}>
                  {isHidden ? <Eye className="h-4 w-4 mr-2" /> : <EyeOff className="h-4 w-4 mr-2" />}
                  {hideLabel || (isHidden ? 'Unhide Accessory Group' : 'Hide Accessory Group')}
                </ContextMenuItem>
              )}
              {onRemove && (
                <ContextMenuItem onClick={onRemove} className="text-destructive focus:text-destructive">
                  <Trash2 className="h-4 w-4 mr-2" />
                  {removeLabel || 'Remove Accessory Group'}
                </ContextMenuItem>
              )}
            </ContextMenuContent>
          </ContextMenu>
          {hiddenLabel}
          {editActions}
          {/* Expanded overlay for compact mode */}
          <ExpandedOverlay
            isExpanded={isWidgetExpanded}
            onClose={handleOverlayMouseLeave}
            onMouseEnter={() => {}}
            onMouseLeave={handleOverlayMouseLeave}
            // Wider than a single-device panel: two bars side by side plus a
            // two-column grid of members need the room.
            width={appleHome ? (isPhone ? 375 : 289) : 360}
           
          >
            <WidgetWrapper isOn={groupOn} iconStyle={iconStyle} tint={iconColor?.tint} tintAlpha={iconColor?.tintAlpha} intensity={groupIntensity} panel>
              {applePanelContent}
            </WidgetWrapper>
          </ExpandedOverlay>
        </WidgetWrapper>
      </WidgetColorContext.Provider>
      </div>
    );
  }

  return (
    <div className={wiggleClass} style={wiggleOffset}>
    <WidgetColorContext.Provider value={colorContextValue}>
      <WidgetWrapper isOn={groupOn} iconStyle={iconStyle} tint={iconColor?.tint} tintAlpha={iconColor?.tintAlpha} intensity={groupIntensity} pressed={pressed} hiddenItem={!!isHidden}>
        {cardContent}
        {hiddenLabel}
        {editActions}
        {/* Expanded overlay for compact mode */}
        <ExpandedOverlay
          isExpanded={isWidgetExpanded}
          onClose={handleOverlayMouseLeave}
          onMouseEnter={() => {}}
          onMouseLeave={handleOverlayMouseLeave}
          width={appleHome ? (isPhone ? 375 : 289) : 360}
        >
          <WidgetWrapper isOn={groupOn} iconStyle={iconStyle} tint={iconColor?.tint} tintAlpha={iconColor?.tintAlpha} intensity={groupIntensity} panel>
            {applePanelContent}
          </WidgetWrapper>
        </ExpandedOverlay>
      </WidgetWrapper>
    </WidgetColorContext.Provider>
    </div>
  );
};
