import { useHeadingVisibility } from '@/hooks/useHeadingVisibility';
import React, { useState, useMemo, useCallback, useEffect, useLayoutEffect, useRef, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { config, isCommunity, isClientMode, getRelayAddress, forgetRelay } from '@/lib/config';
import { checkIsInMacApp, checkIsInMobileApp } from '@/lib/platform';
import { headerControlClass, headerHaloNeedsReinforcing, headerGlassClass, headerGlassControlClass } from '@/lib/header-chrome';
import { apolloClient } from '@/lib/apollo';
import { flushSync } from 'react-dom';
import { Navigate, useSearchParams, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useLazyQuery, useMutation, useApolloClient } from '@apollo/client/react';
import {
  DndContext,
  closestCenter,
  pointerWithin,
  rectIntersection,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  DragOverEvent,
  DragOverlay,
  DragStartEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
  rectSortingStrategy,
  defaultAnimateLayoutChanges,
  type AnimateLayoutChanges,
} from '@dnd-kit/sortable';
// Aliased: an unqualified `CSS` here shadows the global one, which made
// `window.CSS.escape` resolve to this object and fail to type-check.
import { CSS as DndCSS } from '@dnd-kit/utilities';
import { useAuth } from '@/contexts/AuthContext';
import { GET_SESSIONS, SET_SERVICE_GROUP, GET_SETTINGS, UPDATE_SETTINGS, GET_COLLECTIONS, GET_CONNECTION_DEBUG_INFO, GET_ROOM_GROUPS, GET_STORED_ENTITY_LAYOUT, GET_STORED_ENTITIES, GET_ACCOUNT, GET_PENDING_INVITATIONS, GET_VERSION, GET_MY_ENROLLMENTS } from '@/lib/graphql/queries';
import { SET_CHARACTERISTIC, UPDATE_COLLECTION, DELETE_COLLECTION, DELETE_ROOM_GROUP, UPDATE_ROOM_GROUP, CREATE_CHECKOUT_SESSION, CREATE_PORTAL_SESSION, ACCEPT_HOME_INVITATION, REJECT_HOME_INVITATION, DISMISS_HOME, EXECUTE_SCENE } from '@/lib/graphql/mutations';
import type { GetSessionsResponse, Session, HomeKitHome, HomeKitAccessory, HomeKitAutomation, HomeKitRoom, HomeKitServiceGroup, GetServiceGroupsResponse, SetServiceGroupResponse, SetCharacteristicResponse, GetSettingsResponse, UpdateSettingsResponse, UserSettingsData, PinnedTab, Collection, CollectionGroup, CollectionPayload, GetConnectionDebugInfoResponse, StoredEntity, RoomGroupData, GetCollectionsResponse, GetStoredEntitiesResponse, UpdateCollectionResponse, BackgroundSettings, GetStoredEntityLayoutResponse, GetAccountResponse, CreateCheckoutSessionResponse, CreatePortalSessionResponse, GetPendingInvitationsResponse, AcceptHomeInvitationResponse, RejectHomeInvitationResponse, MyCloudManagedEnrollmentsResponse } from '@/lib/graphql/types';
import { getDisplayName, parseCollectionPayload, DEVICE_SETTING_KEYS, getDeviceSettings } from '@/lib/graphql/types';
import { useAccessoryUpdates } from '@/hooks/useAccessoryUpdates';
import { useNativeHeaderActive } from '@/hooks/useNativeHeader';
import { useDebugDockHeight } from '@/lib/debug-dock';
import { sidebarWidthCss } from '@/lib/sidebar-width';
import { roomContainerAttributes, roomContainerSelector } from '@/lib/room-container';
import { pointAt } from '@/lib/agent-point';
import { captureForAgent } from '@/lib/agent-screen';
import { localServingForAgent } from '@/lib/agent-local';
import { activateHeaderControl, nativeHeaderDrawsAgent, publishRefreshDone, type NativeHeaderRefreshKind, type NativeHeaderMenuSection, type NativeHeaderNavItem, type NativeHeaderNavSection, NATIVE_HEADER_COVER_ATTR } from '@/native/native-header';
import { watchAndroidStatusBar } from '@/native/android-status-bar';
import { getRoomSymbol } from '@/components/widgets/roomIcons';
import { serverConnection, getDeviceId } from '@/server/connection';
import { trackWrite, accessoryKey, groupKey } from '@/lib/pending-writes';
import { setActivityLoggingFlags } from '@/lib/activity-logging';
import { setRequestPanelEnabled } from '@/lib/request-log';
import { TEXT_SCALE_BASE_PX, TEXT_SCALES } from '@/lib/text-scale';
import { HomecastError } from '@/server/websocket';
import { describeWriteFailure } from '@/lib/describe-error';
import { coalescedWrite, writeKey } from '@/lib/write-coalescer';
import HomeKit, { isRelayCapable, isRelayEnabled } from '@/native/homekit-bridge';
import { setAccessoryLimit as setRelayAccessoryLimit, setAllowedAccessoryIds as setRelayAllowedIds } from '@/relay/local-handler';
import { useHomes, useRooms, useAccessories, useAccessoriesForHomes, useServiceGroups, useAllServiceGroups, updateAccessoryCharacteristicInCache, markPendingUpdate, markGroupPendingUpdate, invalidateHomeKitCache, invalidateAccessoriesForHome, normalizeAccessories, wasHydratedFromStorage, getCachedListLength } from '@/hooks/useHomeKitData';
import { useLocalMode } from '@/hooks/useLocalMode';
import { markBoot, reportColdStart } from '@/lib/boot-timing';
import { buildRelayOfflineSnapshot, logRelayOfflineBanner } from '@/lib/relay-diagnostics';
import { browserLogger } from '@/lib/browser-logger';
import { useEntitySync } from '@/hooks/useEntitySync';
import { useHomeLayout, useRoomLayout, useCollectionLayout, useCollectionGroupLayout, useRoomGroupLayout } from '@/hooks/useEntityLayout';
import type { HomeLayoutData, RoomLayoutData } from '@/lib/graphql/types';
import { MasonryGrid } from '@/components/MasonryGrid';
import { AreaSummary } from '@/components/summary';
import { useRunHomeAction } from '@/components/actions/useRunHomeAction';
import {
  withHomeActionVisibility,
  withSceneVisibility,
  type HomeActionId,
} from '@/lib/summary-sections';
import { AutomationsSection } from '@/components/automations/AutomationsSection';
import { SceneGridSizing } from '@/components/scenes/SceneGridSizing';
import { useSceneCards, cardKey, AddSceneTile, type Card as SceneGridCard } from '@/components/scenes/ScenesSection';
import { mergeVisibleOrder } from '@/lib/scene-rooms';
import { VirtualAccessoryEditorDialog } from '@/components/virtual-accessories/VirtualAccessoryEditorDialog';
import { useVirtualAccessories, type VirtualTimerInfo } from '@/components/virtual-accessories/useVirtualAccessories';
import { VirtualAccessoryEditProvider } from '@/components/widgets/VirtualAccessoryEditContext';

/**
 * Bucket name for accessories that belong to the home rather than to a room.
 * Rendered as Scenes, but internally it still needs a unique
 * name because rooms are grouped by name. The NUL prefix is what stops it
 * colliding with a real room someone actually named "home-level", so it has to
 * stay in memory: see HOME_LEVEL_CONTEXT_ID for the form that gets stored, and
 * lib/room-container for how the shelf is marked in the DOM (never by this name).
 */
/**
 * The page's tile grid, read off the first one on screen: the width of one
 * column plus its gap, and how many columns there are. Null where there is no
 * such grid (the Automations page, a home still loading).
 */
function measureTileGrid(): { unit: number; columns: number } | null {
  if (typeof document === 'undefined') return null;
  const grid = document.querySelector<HTMLElement>('main .grid[class*="auto-fill"]');
  if (!grid) return null;
  const style = getComputedStyle(grid);
  const tracks = style.gridTemplateColumns.split(' ').map(parseFloat).filter(width => width > 0);
  if (tracks.length === 0) return null;
  return { unit: tracks[0] + (parseFloat(style.columnGap) || 0), columns: tracks.length };
}

const HOME_LEVEL_ROOM = '\u0000home-level';

/**
 * The shelf's id for anything that persists — item order, hidden groups and
 * hidden accessories. Room contexts are otherwise a room UUID or the literal
 * 'all', so a plain slug cannot collide, and unlike HOME_LEVEL_ROOM it survives
 * the trip to Postgres: text there rejects a NUL byte outright, which failed
 * every save of this shelf in cloud mode.
 */
const HOME_LEVEL_CONTEXT_ID = 'home-level';

/**
 * Ancestor crumbs in the title bar. They keep the dimmed weight of the plain
 * text they replaced and brighten on hover, so the bar reads as navigation
 * rather than a label.
 */
const BREADCRUMB_LINK_CLASS =
  'align-baseline opacity-60 hover:opacity-100 transition-opacity cursor-pointer';

import type { VirtualAccessoryDefinition } from '@/automation/types/automation';
import { DragHandleArea } from '@/components/shared/DragHandleArea';
import { SortableItem } from '@/components/shared/SortableItem';
import { LazyWidget } from '@/components/shared/LazyWidget';
import { HouseFilled } from '@/components/shared/HouseFilled';
import { AppBootFallback, SidebarRowsSkeleton, AccessoryGridSkeleton } from '@/components/LoadingSkeletons';
import { DraggableGrid, useDraggableGrid } from '@/components/shared/DraggableGrid';
import { ExpandedOverlay } from '@/components/shared/ExpandedOverlay';
import { EdgeSampleSlivers } from '@/components/shared/EdgeSampleSlivers';
import { AdBanner } from '@/components/ads/AdBanner';
import { DealsProvider, useDeals } from '@/contexts/DealsContext';
import { HistoryProvider, SharedHistoryProvider, useHistory, type AnalyticsScope } from '@/contexts/HistoryContext';
import { HistoryDialog, type HistoryTarget } from '@/components/widgets/HistoryDialog';
const AnalyticsContent = React.lazy(() => import('@/components/home-analytics/AnalyticsContent'));
import { useAnalyticsScope } from '@/components/home-analytics/scope';
import { MEASURES } from '@/history/categories';
import { canonicalHistoryType } from '@/history/keys';
import { settingsForWindow } from '@/components/home-analytics/address';
import type { SeriesSel as ExplorerSeriesSel } from '@/components/home-analytics/types';
import { getRecordableCharacteristics, sortByHistoryImportance } from '@/components/automations/characteristics';
import { charLabel } from '@/components/automations/format';
import { getProfile as getHistoryProfile } from '@/history/policy';

/** Profile kind for a canonical characteristic (numeric fallback is safe). */
function getHistoryProfileKind(type: string): 'numeric' | 'bool' | 'enum' | 'string' {
  return getHistoryProfile(type)?.kind ?? 'numeric';
}
import { DealBadge } from '@/components/widgets/DealBadge';
import { PriceHistoryDialog, type PriceHistoryTarget } from '@/components/widgets/PriceHistoryDialog';
import { findDealForAccessory } from '@/lib/deals';
import { ErrorWithTrace } from '@/components/shared/ErrorWithTrace';
import { getCloud } from '@/lib/cloud';
import { AccessorySearch } from '@/components/AccessorySearch';
import { AccessoryWidget, ServiceGroupWidget, getCharacteristic, getAllCharacteristics, formatCharacteristicType, formatCharacteristicValue, hasServiceType, getPrimaryServiceType, normalizeServiceType, getRoomIcon } from '@/components/widgets';
import { SliderControl } from '@/components/widgets/shared';
import { WidgetColorContext } from '@/components/widgets/WidgetCard';
import { WebhookListView } from '@/components/webhooks';
import { MobileTabBar, type PinnedTabStatus } from '@/components/layout/MobileTabBar';
import { PinnedControl } from '@/components/layout/PinnedControl';
import { PinnedActionCard, PinnedSceneCard } from '@/components/layout/PinnedRunCard';
import { pinnedContextLabel } from '@/lib/pinned-context';
import { MAX_PINNED_TABS, pinKey, type PinTarget } from '@/lib/pinned-tabs';
import { PinnedTabsProvider, type PinnedTabsActions } from '@/contexts/PinnedTabsContext';
import { LayoutEditProvider } from '@/contexts/LayoutEditContext';
import { LIFT_DELAY_IDLE, LIFT_DELAY_EDITING } from '@/lib/long-press';
import { appVersionLabel } from '@/lib/app-version';
import { withAutomationVisibility } from '@/lib/automation-cards';
import {
  availableWidgetSizes,
  gridHasSizedWidget,
  gridRowUnitStyle,
  offersWidgetSizeChoice,
  resolveWidgetSize,
  widgetSizeStyle,
  withWidgetSize,
  type WidgetSize,
  type WidgetSizeCapability,
} from '@/lib/widget-sizes';
import { useGridRowUnit } from '@/hooks/useGridRowUnit';
import { useBackgroundLongPress } from '@/hooks/useBackgroundLongPress';
import { useRevealBeforeLift } from '@/hooks/useRevealBeforeLift';
import { captureHeights, collapseContainers, emptyingContainers, heightChanges, playHeightChanges, prefersReducedMotion, REFLOW_MS, type HeightMap } from '@/lib/reflow';
import { holdScrollAnchor, isAboveAnchor, pickPageAnchor } from '@/lib/lift-scroll-anchor';
import { startHiddenItemEntrance } from '@/lib/hidden-item-entrance';

/** Backstop for a drag that never reports an end. Long enough to never race a
 *  real one, short enough that a stuck mode rights itself. */
const LIFT_WATCHDOG_MS = 8000;

// How many homes the switcher shows side by side before the rest become
// ordinary rows. The system's "medium" menu elements fit three across.
const HOMES_PER_MENU_ROW = 3;

/**
 * How long the revealed hidden things stay mounted after you have finished with
 * them, so they can animate away instead of blinking out.
 *
 * Must match the transition on `[data-hidden-item]` in `index.css` — this is
 * what takes them off the page, and that is what moves them while it waits.
 * Comfortably longer than the 150ms badges, so the control on a tile goes
 * before the tile it was attached to; and long enough to be seen, which 200ms
 * starting from an already-dimmed 0.4 was not — see the note beside the rule.
 */
const HIDDEN_EXIT_MS = 260;

/**
 * …and how long the scroll anchor keeps hold after a reveal or a put-away.
 *
 * Long enough to outlast `REFLOW_MS` and the frame after it that takes the
 * reflow's inline heights back off, since either can still move the page.
 * Nothing releases it early the way a lift does, so it has to end by itself.
 */
const ANCHOR_HOLD_MS = REFLOW_MS + 120;
import { RowEditActions, EditActionButton } from '@/components/shared/EditActions';
import {
  shouldFilterRoomOut,
  orderRoomsHiddenLast,
  orderMenuTreeHiddenLast,
  hiddenRoomsFor,
  isRoomHiddenOn,
  isRoomHiddenAnywhere,
  toggleRoomHidden,
  ROOM_SURFACES,
  type RoomSurface,
} from '@/lib/room-visibility';
import {
  isAccessoryHiddenOn,
  toggleAccessoryHidden,
  type AccessorySurface,
} from '@/lib/accessory-visibility';
import { PinTabMenuItem } from '@/components/shared/PinTabMenuItem';
import { deriveHomeActions, HOME_ACTION_ORDER, type HomeAction } from '@/components/actions/catalog';
import { DEFAULT_TAB_BAR_MODE, normalizeTabBarMode, type TabBarMode } from '@/lib/tab-bar-mode';
import { ActionConfirmDialog } from '@/components/actions/ActionConfirmDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { RemeasureDuringLift } from '@/components/shared/RemeasureDuringLift';
import { AnimatedCollapse } from '@/components/ui/animated-collapse';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Home, House, Folder, RefreshCw, RotateCw, Share, Lightbulb,
  Thermometer, Loader2, Power, Sun, Moon, Lock,
  Wind, Droplets, AlertCircle, DoorOpen, DoorClosed, Camera,
  Plug, Speaker, Tv, Globe, Layers, ChevronDown, ChevronUp, ChevronRight, ChevronLeft, Blinds,
  Copy, Check, Link, Key, Menu, X, LockOpen, LockKeyhole, GripVertical, Pencil, Server, RotateCcw,
  LayoutGrid, Grid3X3, List, Settings, LogOut, SquarePen, Maximize2, Minimize2, AlertTriangle, FolderPlus, Plus,
  Eye, EyeOff, Trash2, Share2, MoreHorizontal, Bug, ImageIcon, WifiOff, Search, ArrowDown, Pin, PinOff, FlaskConical, Cloud, LineChart, Zap} from 'lucide-react';
import { AgentIcon } from '@/components/icons/AgentIcon';
import { CreateDialog } from '@/components/create/CreateDialog';
import { uniqueKey } from '@/lib/slug';
import { AGENT_DOCK_MIN_WIDTH, AGENT_ROOMY_MIN_WIDTH, agentColumnWidth, agentColumnWidthFor, agentGlassPath, agentPaneIsRoomy, describeAgentView, onAgentLaunch, setAgentAvailable as publishAgentAvailable, type AgentLaunch } from '@/lib/agent-launch';
import { visibleCreateOptions, type CreateOptionId } from '@/lib/create-options';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent, DropdownMenuLabel } from '@/components/ui/dropdown-menu';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  ContextMenuSeparator,
} from '@/components/ui/context-menu';
import { toast } from 'sonner';
import { switchEnvironment, stagingServerIsUp } from '@/lib/environment-switch';
import { useStagingWake } from '@/hooks/useStagingWake';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useIsMobile, useMinWidth, useIsPhone } from '@/hooks/use-mobile';
import { useEdgeSwipeOpen } from '@/hooks/useDrawerSwipe';
import { CollectionList, CollectionDetail } from '@/components/collections';
import { CreateCollectionDialog } from '@/components/collections/CreateCollectionDialog';
import { ShareDialog } from '@/components/shared/ShareDialog';
import { SettingsDialog, type SettingsTab } from '@/components/settings/SettingsDialog';
import { DeleteAccountSection } from '@/components/settings/DeleteAccountSection';
import { CreateRoomGroupDialog } from '@/components/room-groups';
import { EditRoomGroupDialog } from '@/components/room-groups/EditRoomGroupDialog';
import { AppHeader, MAC_TITLE_BAR_INSET } from '@/components/layout/AppHeader';
import { StagingSyncLabel, CommunityBadge } from '@/components/layout/StagingBanner';
import { StatusBadge } from '@/components/layout/StatusBadge';
import { useHomeServing, useHomeServingVersion } from '@/hooks/useHomeServing';
import { unavailableHomePresentation } from '@/lib/status-badge';
import { isHomeServed, isHomeUnserved } from '@/server/home-serving';
import { BackgroundImage } from '@/components/BackgroundImage';
import { BackgroundSettingsDialog } from '@/components/BackgroundSettingsDialog';
import { AccessorySelectionDialog } from '@/components/AccessorySelectionDialog';
import { useBackgroundDarkness } from '@/hooks/useBackgroundDarkness';
import PullToRefresh from 'react-simple-pull-to-refresh';
import { useCanvasTint } from '@/hooks/useCanvasTint';
import { BackgroundContext } from '@/contexts/BackgroundContext';
import { getAutoPresetId } from '@/lib/colorUtils';
// Cloud admin components — resolved at render time (not module-load time)
// because initCloud() is async and hasn't completed when static imports run.
import { OnboardingOverlay } from '@/components/OnboardingOverlay';
import { DeveloperModeProvider } from '@/contexts/DeveloperModeContext';
import { leftMenuIsHidden, readLeftMenuHidden, writeLeftMenuHidden } from '@/lib/left-menu-preference';
import { TutorialDialog } from '@/components/TutorialDialog';
import type { SetupPath } from '@/components/OnboardingOverlay';
import { SetupState, EnrollmentTrackerCard } from '@/components/SetupState';
import { usePricing, getPricing } from '@/lib/pricing';
import { purchasePlan, openManageSubscriptions } from '@/lib/purchase';
import { isNativePurchaseAvailable } from '@/lib/platform';
import { isPaidPlan } from '@/lib/plan';
import { isDemo } from '@/demo/mode';
import { isShare } from '@/share/mode';
import { ShareHeaderLabel, ShareStatusDot, useShareSession } from '@/share/ShareSession';
import { hasCloudRelayHome } from '@/lib/cloud-relay-homes';
import { rememberCheckoutIntent, takeCheckoutIntent, clearCheckoutIntent, type CheckoutIntent } from '@/lib/checkout-intent';
import { HomecastMark } from '@/components/HomecastMark';

const formatTimeAgo = (date: Date): string => {
  const now = new Date();
  const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (seconds < 10) return 'Just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
};

// Characteristic metadata for dynamic UI rendering
type CharacteristicMeta = {
  controlType: 'toggle' | 'slider' | 'readonly' | 'hidden';
  label: string;
  unit?: string;
  min?: number;
  max?: number;
  icon?: React.ReactNode;
};

const CHARACTERISTIC_META: Record<string, CharacteristicMeta> = {
  // Power controls (toggle)
  'on': { controlType: 'toggle', label: 'Power' },
  'power-state': { controlType: 'toggle', label: 'Power' },

  // Sliders
  'brightness': { controlType: 'slider', label: 'Brightness', unit: '%', min: 0, max: 100 },
  'hue': { controlType: 'slider', label: 'Hue', unit: '°', min: 0, max: 360 },
  'saturation': { controlType: 'slider', label: 'Saturation', unit: '%', min: 0, max: 100 },
  'color_temperature': { controlType: 'slider', label: 'Color Temp', unit: 'K', min: 140, max: 500 },
  'volume': { controlType: 'slider', label: 'Volume', unit: '%', min: 0, max: 100 },
  'rotation_speed': { controlType: 'slider', label: 'Speed', unit: '%', min: 0, max: 100 },
  'target_temperature': { controlType: 'slider', label: 'Target Temp', unit: '°C', min: 10, max: 35 },
  'target_position': { controlType: 'slider', label: 'Position', unit: '%', min: 0, max: 100 },

  // Thermostat
  'heating_cooling_current': { controlType: 'readonly', label: 'Mode' },
  'heating_cooling_target': { controlType: 'slider', label: 'Target Mode', min: 0, max: 3 },
  'heating_threshold': { controlType: 'slider', label: 'Heat to', unit: '°C', min: 10, max: 35 },
  'cooling_threshold': { controlType: 'slider', label: 'Cool to', unit: '°C', min: 10, max: 35 },
  'target_humidity': { controlType: 'slider', label: 'Target Humidity', unit: '%', min: 0, max: 100 },
  'temperature_units': { controlType: 'readonly', label: 'Units' },
  'active': { controlType: 'toggle', label: 'Active' },
  'in_use': { controlType: 'readonly', label: 'In Use' },
  'is_configured': { controlType: 'readonly', label: 'Configured' },
  'program_mode': { controlType: 'readonly', label: 'Program Mode' },

  // Lock
  'lock_current_state': { controlType: 'readonly', label: 'Lock State' },
  'lock_target_state': { controlType: 'toggle', label: 'Lock' },

  // Door/Window
  'current_position': { controlType: 'readonly', label: 'Position', unit: '%' },
  'position_state': { controlType: 'readonly', label: 'Moving' },

  // Security
  'security_system_current_state': { controlType: 'readonly', label: 'Security State' },
  'security_system_target_state': { controlType: 'slider', label: 'Set Security', min: 0, max: 3 },

  // Fan
  'rotation_direction': { controlType: 'toggle', label: 'Direction' },
  'mute': { controlType: 'toggle', label: 'Mute' },

  // Read-only sensors
  'current_temperature': { controlType: 'readonly', label: 'Temperature', unit: '°C' },
  'relative_humidity': { controlType: 'readonly', label: 'Humidity', unit: '%' },
  'current_humidity': { controlType: 'readonly', label: 'Humidity', unit: '%' },
  'battery_level': { controlType: 'readonly', label: 'Battery', unit: '%' },
  'charging_state': { controlType: 'readonly', label: 'Charging' },
  'status_low_battery': { controlType: 'readonly', label: 'Low Battery' },
  'water_level': { controlType: 'readonly', label: 'Water Level', unit: '%' },
  'motion_detected': { controlType: 'readonly', label: 'Motion' },
  'contact_state': { controlType: 'readonly', label: 'Contact' },
  'occupancy_detected': { controlType: 'readonly', label: 'Occupancy' },
  'smoke_detected': { controlType: 'readonly', label: 'Smoke' },
  'carbon_monoxide_detected': { controlType: 'readonly', label: 'CO Detected' },
  'carbon_dioxide_detected': { controlType: 'readonly', label: 'CO₂ Detected' },
  'outlet_in_use': { controlType: 'readonly', label: 'In Use' },
  'status_active': { controlType: 'readonly', label: 'Active' },

  // Hidden (not useful to display)
  'name': { controlType: 'hidden', label: 'Name' },
  'manufacturer': { controlType: 'hidden', label: 'Manufacturer' },
  'model': { controlType: 'hidden', label: 'Model' },
  'serial_number': { controlType: 'hidden', label: 'Serial' },
  'firmware_revision': { controlType: 'hidden', label: 'Firmware' },
  'hardware_revision': { controlType: 'hidden', label: 'Hardware' },
  'identify': { controlType: 'hidden', label: 'Identify' },
};

const getCharacteristicMeta = (type: string): CharacteristicMeta => {
  return CHARACTERISTIC_META[type] || { controlType: 'readonly', label: type };
};

// Parse JSON-encoded characteristic value from server
// Values come as JSON strings: "true", "1", "22.5", "\"text\""
const parseCharacteristicValue = (value: any): any => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return value; // Already parsed
  try {
    return JSON.parse(value);
  } catch {
    return value; // Return as-is if not valid JSON
  }
};

// Detect if running on a touch-primary device (any mobile browser, native app, PWA)
const checkIsTouchDevice = () => {
  if (typeof window === 'undefined') return false;
  if (checkIsInMobileApp()) return true;
  // pointer: coarse = primary input is a finger (phones, tablets) — excludes
  // laptops with touchscreens (primary pointer is trackpad/mouse = "fine")
  return window.matchMedia('(pointer: coarse)').matches;
};

// Drop indicator line for visual drag feedback
const DropIndicatorLine: React.FC<{ isInGroup?: boolean }> = ({ isInGroup }) => (
  <div className={`h-1 bg-primary rounded-full my-1 ${isInGroup ? 'ml-4' : ''}`} />
);

// Sortable room item for drag-and-drop reordering
interface SortableRoomItemProps {
  room: HomeKitRoom;
  /** The home this room belongs to — gates + scopes its Analytics entry. */
  homeId?: string;
  isSelected: boolean;
  hideAccessoryCounts: boolean;
  onSelect: () => void;
  isHiddenUi?: boolean;
  onToggleVisibility?: () => void;
  /** Touch device: visibility is Edit Layout's job, so keep it out of the menu. */
  touchMode?: boolean;
  onShare?: () => void;
  onBackgroundSettings?: () => void;
  /** Present when this row may be pinned; the menu item handles the rest. */
  pinTab?: PinnedTab;
  isDarkBackground?: boolean;
  dragDisabled?: boolean;
  disableContextMenu?: boolean;
  editMode?: boolean;
}

/**
 * A page of the home that is not a room — today, Automations. It sits in the
 * home's list above the rooms and looks like one, but it is fixed: nothing to
 * reorder, hide, share or pin, so it carries no drag handle and no menu.
 */
const SidebarPageRow: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  isSelected: boolean;
  onSelect: () => void;
  isDarkBackground?: boolean;
  testId?: string;
}> = ({ icon: Icon, label, isSelected, onSelect, isDarkBackground, testId }) => (
  <button
    type="button"
    data-testid={testId}
    data-tour={testId}
    aria-current={isSelected ? 'page' : undefined}
    onClick={onSelect}
    className={`relative mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
      isDarkBackground
        ? `${isSelected ? 'bg-primary text-primary-foreground' : 'text-white hover:bg-white/10'}`
        : `${isSelected ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`
    }`}
  >
    <Icon className="h-4 w-4" />
    <span className="flex-1 truncate text-left">{label}</span>
  </button>
);

const SortableRoomItem: React.FC<SortableRoomItemProps> = ({ room, homeId, isSelected, hideAccessoryCounts, onSelect, isHiddenUi, onToggleVisibility, onShare, onBackgroundSettings, pinTab, isDarkBackground, dragDisabled, disableContextMenu, editMode, touchMode }) => {
  // Rendered inside HistoryProvider — context, not props (28 forwarding
  // components is how menu items end up wired in exactly one place).
  const { analyticsAvailableFor, openAnalytics } = useHistory();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: room.id, disabled: dragDisabled, animateLayoutChanges: animateLayoutChangesNoSnapBack });

  const style = {
    transform: DndCSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const contentOpacity = isHiddenUi ? 'opacity-40' : '';
  /* Animated away when the reveal ends — `[data-hidden-exiting]` in index.css.
     Inside the sortable wrapper, not on it: that one carries an inline
     `opacity`, and an inline style beats the stylesheet, so a rule that set
     opacity out there would simply never apply. */
  const hiddenItemMark = isHiddenUi ? { 'data-hidden-item': 'true' } : {};
  const RoomIcon = getRoomIcon(room.name);

  const wiggleOffset = editMode ? { '--wiggle-offset': `${(room.id.charCodeAt(0) % 5) * 0.05}deg` } as React.CSSProperties : undefined;

  // Edit mode's hide affordance, rendered as a sibling of the button that carries
  // the drag listeners — inside it, every tap would race dnd-kit's 250ms press.
  const showEditBadge = editMode && !!onToggleVisibility;

  const innerContent = (
    <div ref={setNodeRef} style={style} className="relative cursor-pointer" data-sortable-id={room.id} onClick={onSelect}>
      <div className={editMode ? 'wiggle' : ''} style={wiggleOffset} {...hiddenItemMark}>
        <button
          {...attributes}
          {...listeners}
          onClick={(e) => { e.stopPropagation(); onSelect(); }}
          className={`relative flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors overflow-visible ${isDragging ? 'cursor-grabbing' : ''} ${contentOpacity} ${showEditBadge ? 'pr-20' : ''} ${
            isDarkBackground
              ? `${isSelected ? 'bg-primary text-primary-foreground' : 'text-white hover:bg-white/10'}`
              : `${isSelected ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`
          }`}
        >
          <RoomIcon className="h-4 w-4" />
          <span className="flex-1 truncate text-left">{room.name}</span>
          {!hideAccessoryCounts && !showEditBadge && (
            <span className={`text-xs ${isDarkBackground ? 'text-white/60' : 'text-muted-foreground'}`}>
              {room.accessoryCount}
            </span>
          )}
        </button>
      </div>
      {/* Gated by `visible`, not by whether it renders, so the badges stay
          for the length of their exit animation — see TileEditActions. */}
      <RowEditActions
        visible={!!showEditBadge}
        action={onToggleVisibility
          ? { kind: 'hide', isHidden: !!isHiddenUi, onToggle: onToggleVisibility, name: room.name }
          : null}
        tab={pinTab}
      />
    </div>
  );

  if (disableContextMenu) return innerContent;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        {innerContent}
      </ContextMenuTrigger>
      <ContextMenuContent>
        {onShare && (
          <ContextMenuItem onClick={onShare}>
            <Share2 className="h-4 w-4 mr-2" />
            Share Room
          </ContextMenuItem>
        )}
        {pinTab && <PinTabMenuItem tab={pinTab} />}
        {analyticsAvailableFor(homeId) && (
          <ContextMenuItem onClick={() => openAnalytics({ level: 'category', category: 'climate', room: room.name, homeId })}>
            <LineChart className="h-4 w-4 mr-2" />
            Analytics
          </ContextMenuItem>
        )}
        {/* Four things, all about this room. Add Accessory and Show Hidden
            Items used to sit here too: the first made a virtual accessory under
            a name that reads as pairing a real one, and both are one click away
            in the top-right menu (Create, and Show Hidden Items). */}
        {onBackgroundSettings && (
          <ContextMenuItem onClick={onBackgroundSettings}>
            <ImageIcon className="h-4 w-4 mr-2" />
            Set Room Background
          </ContextMenuItem>
        )}
        {/* Not on touch: the row carries a hide badge in Edit Layout, and
            offering the same job twice means one of them is the wrong habit. */}
        {onToggleVisibility && !touchMode && (
          <ContextMenuItem onClick={onToggleVisibility}>
            {isHiddenUi ? (
              <>
                <Eye className="h-4 w-4 mr-2" />
                Unhide Room
              </>
            ) : (
              <>
                <EyeOff className="h-4 w-4 mr-2" />
                Hide Room
              </>
            )}
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
};

// Custom animate layout changes that skips animation on drop to prevent snap-back
const animateLayoutChangesNoSnapBack: AnimateLayoutChanges = (args) => {
  // Skip animation when the item was just dropped (causes snap-back)
  if (args.wasDragging) return false;
  return defaultAnimateLayoutChanges(args);
};

// Tree item structure for sidebar rooms/room groups
interface TreeItem {
  id: string;
  type: 'room' | 'roomGroup';
  data: HomeKitRoom | { id: string; entityId: string; name: string; roomIds: string[]; roomCount: number };
  children: TreeItem[];
}

// Sortable room group item for sidebar display (expandable with rooms inside)
interface SortableRoomGroupItemProps {
  id: string;
  group: { id: string; entityId: string; name: string; roomIds: string[]; roomCount: number };
  isExpanded: boolean;
  isSelected?: boolean;
  hasSelectedChild?: boolean;
  onSelect: () => void;
  onEdit?: () => void;
  onShare?: () => void;
  onDelete?: () => void;
  onBackgroundSettings?: () => void;
  hideAccessoryCounts?: boolean;
  isDarkBackground?: boolean;
  children?: React.ReactNode;
  dropZone?: 'before' | 'inside' | 'after' | null;
  editMode?: boolean;
  /** No right-click menu — a touch device, where a long press is a lift. */
  disableContextMenu?: boolean;
}

const SortableRoomGroupItem: React.FC<SortableRoomGroupItemProps> = ({
  id,
  group,
  isExpanded,
  isSelected,
  hasSelectedChild,
  onSelect,
  onEdit,
  onShare,
  onDelete,
  onBackgroundSettings,
  hideAccessoryCounts,
  isDarkBackground,
  children,
  dropZone,
  editMode,
  disableContextMenu,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, animateLayoutChanges: animateLayoutChangesNoSnapBack });

  const style = {
    transform: DndCSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const roomGroupWiggleOffset = editMode ? { '--wiggle-offset': `${(group.id.charCodeAt(0) % 5) * 0.05}deg` } as React.CSSProperties : undefined;

  // Named so the menu can wrap it or not without the row itself being written
  // twice — this row sits *inside* the drag-handle div, so a second copy is a
  // second place to forget the handle.
  const groupRow = (
    <button
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onSelect();
      }}
      className={`relative flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${isDragging ? 'cursor-grabbing' : ''} ${
        isDarkBackground
          ? `${hasSelectedChild ? 'text-white bg-white/10' : isSelected ? 'bg-primary text-primary-foreground' : 'text-white hover:bg-white/10'}`
          : `${hasSelectedChild ? 'bg-muted' : isSelected ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`
      } ${dropZone === 'inside' ? 'ring-2 ring-primary ring-inset' : ''}`}
    >
      <Layers className="h-4 w-4" />
      <span className="flex-1 truncate text-left">{group.name}</span>
      {!hideAccessoryCounts && (
        <span className={`text-xs ${isDarkBackground ? 'text-white/60' : isSelected && !hasSelectedChild ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>
          {group.roomCount}
        </span>
      )}
    </button>
  );

  return (
    // Outer container moves with transform, but doesn't capture drag events
    <div ref={setNodeRef} style={style} data-room-group-entity-id={group.entityId} data-sortable-id={id}>
      {dropZone === 'before' && <div className="h-1 bg-primary rounded-full mb-1" />}
      {/* Only the header has drag listeners */}
      <div {...attributes} {...listeners} className={`cursor-pointer ${editMode ? 'wiggle' : ''}`} style={roomGroupWiggleOffset} onClick={(e) => { e.preventDefault(); onSelect(); }}>
        {disableContextMenu ? groupRow : (
        <ContextMenu>
          <ContextMenuTrigger asChild>{groupRow}</ContextMenuTrigger>
          <ContextMenuContent>
            <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
              {group.name}
            </div>
            {onEdit && (
              <ContextMenuItem onClick={onEdit}>
                <Pencil className="h-4 w-4 mr-2" />
                Edit Room Group
              </ContextMenuItem>
            )}
            {onShare && (
              <ContextMenuItem onClick={onShare}>
                <Share2 className="h-4 w-4 mr-2" />
                Share Room Group
              </ContextMenuItem>
            )}
            {onDelete && (
              <ContextMenuItem onClick={onDelete} className="text-destructive focus:text-destructive">
                <Trash2 className="h-4 w-4 mr-2" />
                Delete Room Group
              </ContextMenuItem>
            )}
            {onBackgroundSettings && (
              <ContextMenuItem onClick={onBackgroundSettings}>
                <ImageIcon className="h-4 w-4 mr-2" />
                Set Room Group Background
              </ContextMenuItem>
            )}
          </ContextMenuContent>
        </ContextMenu>
        )}
      </div>
      {/* Children inside the container so they move with the group */}
      {children}
      {dropZone === 'after' && <div className="h-1 bg-primary rounded-full mt-1" />}
    </div>
  );
};

// Sortable room item for inside room groups (simpler version)
interface SortableGroupRoomItemProps {
  id: string; // Explicit sortable ID (prefixed for grouped rooms)
  room: HomeKitRoom;
  isSelected: boolean;
  hideAccessoryCounts?: boolean;
  onSelect: () => void;
  onBackgroundSettings?: () => void;
  disabled?: boolean;
  editMode?: boolean;
  /** No right-click menu — a touch device, where a long press is a lift. */
  disableContextMenu?: boolean;
}

const SortableGroupRoomItem: React.FC<SortableGroupRoomItemProps> = ({
  id,
  room,
  isSelected,
  hideAccessoryCounts,
  onSelect,
  onBackgroundSettings,
  disabled,
  editMode,
  disableContextMenu,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, animateLayoutChanges: animateLayoutChangesNoSnapBack, disabled });

  const style = {
    transform: DndCSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const RoomIcon = getRoomIcon(room.name);
  const groupRoomWiggleOffset = editMode ? { '--wiggle-offset': `${(room.id.charCodeAt(0) % 5) * 0.05}deg` } as React.CSSProperties : undefined;

  // Named rather than written twice: this row *is* the drag handle, so a second
  // copy is a second place to drop {...attributes} {...listeners}.
  const roomRow = (
    <button
      {...attributes}
      {...listeners}
      onClick={(e) => { e.stopPropagation(); onSelect(); }}
      className={`relative flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
        isDragging ? 'cursor-grabbing' : ''
      } ${isSelected ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
    >
      <RoomIcon className="h-4 w-4" />
      <span className="flex-1 truncate">{room.name}</span>
      {!hideAccessoryCounts && (
        <span className="text-xs text-muted-foreground">
          {room.accessoryCount}
        </span>
      )}
    </button>
  );

  return (
    <div ref={setNodeRef} style={style} data-sortable-id={id} className="cursor-pointer" onClick={onSelect}>
      <div className={editMode ? 'wiggle' : ''} style={groupRoomWiggleOffset}>
      {disableContextMenu ? roomRow : (
      <ContextMenu>
        <ContextMenuTrigger asChild>{roomRow}</ContextMenuTrigger>
        <ContextMenuContent>
          {onBackgroundSettings && (
            <ContextMenuItem onClick={onBackgroundSettings}>
              <ImageIcon className="h-4 w-4 mr-2" />
              Set Room Background
            </ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>
      )}
      </div>
    </div>
  );
};

// Sortable home item for drag-and-drop reordering
interface SortableHomeItemProps {
  onShare?: () => void;
  home: HomeKitHome;
  isSelected: boolean;
  hasSelectedChild?: boolean;
  hideAccessoryCounts: boolean;
  onSelect: () => void;
  isHiddenUi?: boolean;
  onToggleVisibility?: () => void;
  onDismiss?: () => void;
  isLoading?: boolean;
  /** Touch device: visibility is Edit Layout's job, so keep it out of the menu. */
  touchMode?: boolean;
  onBackgroundSettings?: () => void;
  onCloudRelay?: () => void;
  /** Present when this row may be pinned; the menu item handles the rest. */
  pinTab?: PinnedTab;
  dragDisabled?: boolean;
  disableContextMenu?: boolean;
  children?: React.ReactNode;
  isDarkBackground?: boolean;
  editMode?: boolean;
  tourId?: string;
}

const SortableHomeItem: React.FC<SortableHomeItemProps> = ({ home, isSelected, hasSelectedChild, hideAccessoryCounts, onSelect, isHiddenUi, onToggleVisibility, onDismiss, isLoading, onShare, onBackgroundSettings, onCloudRelay, pinTab, dragDisabled, disableContextMenu, children, isDarkBackground, editMode, touchMode, tourId }) => {
  const { analyticsAvailableFor, openAnalytics } = useHistory();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: home.id, disabled: dragDisabled });

  const style = {
    transform: DndCSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const contentOpacity = isHiddenUi ? 'opacity-40' : '';
  /** Same marker a room row carries, for the same reason — see SortableRoomItem. */
  const hiddenItemMark = isHiddenUi ? { 'data-hidden-item': 'true' } : {};
  const wiggleOffset = editMode ? { '--wiggle-offset': `${(home.id.charCodeAt(0) % 5) * 0.05}deg` } as React.CSSProperties : undefined;
  // Sibling of the drag-listener button, never a child of it — see SortableRoomItem.
  const showEditBadge = editMode && !!onToggleVisibility;

  const buttonContent = (
    <div ref={setNodeRef} style={style} className="relative cursor-pointer" onClick={onSelect}>
      <div className={editMode ? 'wiggle' : ''} style={wiggleOffset} {...hiddenItemMark}>
        <button
          {...attributes}
          {...listeners}
          onClick={(e) => { e.stopPropagation(); onSelect(); }}
          disabled={isLoading}
          className={`relative flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors overflow-visible ${isDragging ? 'cursor-grabbing' : ''} ${contentOpacity} ${showEditBadge ? 'pr-20' : ''} ${
            isDarkBackground
              ? `${hasSelectedChild ? 'text-white bg-white/10' : isSelected ? 'bg-primary text-primary-foreground' : 'text-white hover:bg-white/10'}`
              : `${hasSelectedChild ? 'bg-muted' : isSelected ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`
          }`}
        >
          {isLoading && isSelected ? <Loader2 className="h-4 w-4 animate-spin" /> : <House className="h-4 w-4" />}
          <span className="flex-1 truncate text-left font-semibold">{home.name}</span>
          {!hideAccessoryCounts && !showEditBadge && home.accessoryCount > 0 && (
            <span className={`text-xs ${isDarkBackground ? 'text-white/60' : isSelected && !hasSelectedChild ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>
              {home.accessoryCount}
            </span>
          )}
        </button>
      </div>
      {/* Gated by `visible`, not by whether it renders, so the badges stay
          for the length of their exit animation — see TileEditActions. */}
      <RowEditActions
        visible={!!showEditBadge}
        action={onToggleVisibility
          ? { kind: 'hide', isHidden: !!isHiddenUi, onToggle: onToggleVisibility, name: home.name }
          : null}
        tab={pinTab}
      />
    </div>
  );

  if (disableContextMenu) return (
    <div>
      {buttonContent}
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );

  return (
    <div data-tour={tourId}>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          {buttonContent}
        </ContextMenuTrigger>
        <ContextMenuContent>
          {onShare && (
            <ContextMenuItem data-tour="sidebar-home-share-item" onClick={onShare}>
              <Share2 className="h-4 w-4 mr-2" />
              Share Home
            </ContextMenuItem>
          )}
          {pinTab && <PinTabMenuItem tab={pinTab} />}
          {analyticsAvailableFor(home.id) && (
            <ContextMenuItem onClick={() => openAnalytics({ level: 'home', homeId: home.id })}>
              <LineChart className="h-4 w-4 mr-2" />
              Analytics
            </ContextMenuItem>
          )}
          {/* What is left is about this home and nothing else. Add Room
              Group and Add Accessory moved to Create in the top-right menu,
              and Show Hidden Items lives there too rather than in every
              right-click menu in the app. */}
          {onBackgroundSettings && (
            <ContextMenuItem onClick={onBackgroundSettings}>
              <ImageIcon className="h-4 w-4 mr-2" />
              Set Home Background
            </ContextMenuItem>
          )}
          {onCloudRelay && (
            <ContextMenuItem onClick={onCloudRelay}>
              <Cloud className="h-4 w-4 mr-2" />
              Cloud Relay
            </ContextMenuItem>
          )}
          {/* Not on touch - see SortableRoomItem. */}
          {onToggleVisibility && !touchMode && (
            <ContextMenuItem onClick={onToggleVisibility}>
              {isHiddenUi ? (
                <>
                  <Eye className="h-4 w-4 mr-2" />
                  Unhide Home
                </>
              ) : (
                <>
                  <EyeOff className="h-4 w-4 mr-2" />
                  Hide Home
                </>
              )}
            </ContextMenuItem>
          )}
          {/* Last and set apart, so the one item that loses you a home is
              not the neighbour of the one that changes its wallpaper. */}
          {onDismiss && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onClick={onDismiss} className="text-destructive">
                <Trash2 className="h-4 w-4 mr-2" />
                Remove Home
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
};

// Sortable group item for collection groups drag-and-drop reordering
interface SortableGroupItemProps {
  group: { id: string; name: string };
  isSelected: boolean;
  onSelect: () => void;
  accessoryCount?: number;
  hideAccessoryCounts?: boolean;
  onShare?: () => void;
  onSelectAccessories?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onBackgroundSettings?: () => void;
  /** Present when this row may be pinned; the menu item handles the rest. */
  pinTab?: PinnedTab;
  isDarkBackground?: boolean;
  dragDisabled?: boolean;
  disableContextMenu?: boolean;
  editMode?: boolean;
}

const SortableGroupItem: React.FC<SortableGroupItemProps> = ({ group, isSelected, onSelect, accessoryCount = 0, hideAccessoryCounts, onShare, onSelectAccessories, onRename, onDelete, onBackgroundSettings, pinTab, isDarkBackground, dragDisabled, disableContextMenu, editMode }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: group.id, disabled: dragDisabled });

  const style = {
    transform: DndCSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const groupItemWiggleOffset = editMode ? { '--wiggle-offset': `${(group.id.charCodeAt(0) % 5) * 0.05}deg` } as React.CSSProperties : undefined;

  const innerContent = (
    <div ref={setNodeRef} style={style} className="relative cursor-pointer" onClick={onSelect}>
      <div className={editMode ? 'wiggle' : ''} style={groupItemWiggleOffset}>
      <button
        {...attributes}
        {...listeners}
        onClick={(e) => { e.stopPropagation(); onSelect(); }}
        className={`relative flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors overflow-visible ${isDragging ? 'cursor-grabbing' : ''} ${editMode && pinTab ? 'pr-8' : ''} ${
          isDarkBackground
            ? `${isSelected ? 'bg-primary text-primary-foreground' : 'text-white hover:bg-white/10'}`
            : `${isSelected ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`
        }`}
      >
        <Layers className="h-4 w-4" />
        <span className="flex-1 truncate text-left">{group.name}</span>
        {!hideAccessoryCounts && !editMode && (
          <span className={`text-xs ${
            isDarkBackground
              ? 'text-white/70'
              : isSelected ? 'text-primary-foreground/70' : 'text-muted-foreground'
          }`}>
            {accessoryCount}
          </span>
        )}
      </button>
      </div>
      {/* A collection group can't be hidden, so pin is the only action here. */}
      <RowEditActions visible={!!(editMode && pinTab)} action={null} tab={pinTab} />
    </div>
  );

  if (disableContextMenu) return innerContent;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        {innerContent}
      </ContextMenuTrigger>
      <ContextMenuContent>
        <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
          {group.name}
        </div>
        {onShare && (
          <ContextMenuItem onClick={onShare}>
            <Share2 className="h-4 w-4 mr-2" />
            Share Group
          </ContextMenuItem>
        )}
        {pinTab && <PinTabMenuItem tab={pinTab} />}
        {onSelectAccessories && (
          <ContextMenuItem onClick={onSelectAccessories}>
            <Plus className="h-4 w-4 mr-2" />
            Select Accessories
          </ContextMenuItem>
        )}
        {onRename && (
          <ContextMenuItem onClick={onRename}>
            <Pencil className="h-4 w-4 mr-2" />
            Rename Group
          </ContextMenuItem>
        )}
        {onDelete && (
          <ContextMenuItem onClick={onDelete} className="text-destructive focus:text-destructive">
            <Trash2 className="h-4 w-4 mr-2" />
            Delete Group
          </ContextMenuItem>
        )}
        {onBackgroundSettings && (
          <ContextMenuItem onClick={onBackgroundSettings}>
            <ImageIcon className="h-4 w-4 mr-2" />
            Set Group Background
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
};

// SortableItem imported from shared components

// ExpandedOverlay imported from shared components

// Category order for sorting accessories by type
const CATEGORY_ORDER = [
  'Lights', 'Switches', 'Climate', 'Fans', 'Blinds & Shades',
  'Security', 'Doors', 'Sensors', 'Cameras', 'Audio',
  'Water', 'Buttons & Remotes', 'Bridges & Hubs', 'Other'
];

/** Renders a deal badge for an accessory. Must be inside DealsProvider so useDeals() reads the correct context. */
function AccessoryDealBadge({ accessory }: { accessory: import('@/lib/graphql/types').HomeKitAccessory }) {
  const { deals, openPriceHistory } = useDeals();
  if (!deals?.length) return null;
  const match = findDealForAccessory(accessory, deals);
  if (!match) return null;
  return (
    <DealBadge
      deal={match.deal}
      onSeeFullHistory={() => openPriceHistory(accessory)}
    />
  );
}

// --- Tutorial demo dataset --------------------------------------------------
// While the tutorial is active, the Dashboard renders this hard-coded data so
// every spotlight target lands on a real DOM element regardless of the user's
// real homes/devices/collections. Ids are prefixed `__demo_` so mutation guards
// can detect and short-circuit them.
const DEMO_HOME_ID = '__demo_home__';
const DEMO_ROOM_ID = '__demo_room__';
const DEMO_COLLECTION_ID = '__demo_collection__';

const DEMO_HOMES: HomeKitHome[] = [{
  id: DEMO_HOME_ID,
  name: 'Demo Home',
  isPrimary: true,
  roomCount: 1,
  accessoryCount: 3,
  role: 'owner',
  relayConnected: true,
  isCloudManaged: false,
}];

const DEMO_ROOMS: HomeKitRoom[] = [{
  id: DEMO_ROOM_ID,
  name: 'Living Room',
  accessoryCount: 3,
}];

const DEMO_ACCESSORIES: HomeKitAccessory[] = [
  {
    id: '__demo_acc_lamp__',
    name: 'Living Room Lamp',
    homeId: DEMO_HOME_ID,
    homeName: 'Demo Home',
    roomId: DEMO_ROOM_ID,
    roomName: 'Living Room',
    category: 'lightbulb',
    isReachable: true,
    services: [{
      id: '__demo_svc_lamp__',
      name: 'Living Room Lamp',
      serviceType: 'lightbulb',
      characteristics: [
        { id: '__demo_char_lamp_on__', characteristicType: 'power_state', value: true, isReadable: true, isWritable: true },
        { id: '__demo_char_lamp_brightness__', characteristicType: 'brightness', value: 80, isReadable: true, isWritable: true, minValue: 0, maxValue: 100, stepValue: 1 },
      ],
    }],
  },
  {
    id: '__demo_acc_thermostat__',
    name: 'Thermostat',
    homeId: DEMO_HOME_ID,
    homeName: 'Demo Home',
    roomId: DEMO_ROOM_ID,
    roomName: 'Living Room',
    category: 'thermostat',
    isReachable: true,
    services: [{
      id: '__demo_svc_thermostat__',
      name: 'Thermostat',
      serviceType: 'thermostat',
      characteristics: [
        { id: '__demo_char_temp__', characteristicType: 'current_temperature', value: 21, isReadable: true, isWritable: false },
        { id: '__demo_char_target_temp__', characteristicType: 'target_temperature', value: 22, isReadable: true, isWritable: true, minValue: 10, maxValue: 30, stepValue: 0.5 },
        { id: '__demo_char_target_state__', characteristicType: 'target_heating_cooling_state', value: 1, isReadable: true, isWritable: true },
        { id: '__demo_char_current_state__', characteristicType: 'current_heating_cooling_state', value: 1, isReadable: true, isWritable: false },
      ],
    }],
  },
  {
    id: '__demo_acc_fan__',
    name: 'Ceiling Fan',
    homeId: DEMO_HOME_ID,
    homeName: 'Demo Home',
    roomId: DEMO_ROOM_ID,
    roomName: 'Living Room',
    category: 'fan',
    isReachable: true,
    services: [{
      id: '__demo_svc_fan__',
      name: 'Ceiling Fan',
      serviceType: 'fan',
      characteristics: [
        { id: '__demo_char_fan_on__', characteristicType: 'power_state', value: false, isReadable: true, isWritable: true },
      ],
    }],
  },
];

const DEMO_COLLECTIONS: Collection[] = [{
  id: DEMO_COLLECTION_ID,
  name: 'All Lights',
  payload: JSON.stringify({ groups: [], items: [{ accessory_id: '__demo_acc_lamp__' }] }),
  createdAt: '2026-01-01T00:00:00Z',
}];

const DEMO_AUTOMATIONS: HomeKitAutomation[] = [
  {
    id: '__demo_auto_sunset__',
    name: 'Lights on at sunset',
    isEnabled: true,
    homeId: DEMO_HOME_ID,
    trigger: { type: 'event', events: [{ type: 'significant_event', significantEvent: 'sunset' }] },
    actions: [{ accessoryId: '__demo_acc_lamp__', accessoryName: 'Living Room Lamp', characteristicType: 'power_state', targetValue: 'true' }],
  },
  {
    id: '__demo_auto_bedtime__',
    name: 'Bedtime routine',
    isEnabled: true,
    homeId: DEMO_HOME_ID,
    trigger: { type: 'event', events: [{ type: 'time' }] },
    actions: [{ accessoryId: '__demo_acc_lamp__', accessoryName: 'Living Room Lamp', characteristicType: 'power_state', targetValue: 'false' }],
  },
];

function isDemoEntityId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith('__demo_');
}

/**
 * The Analytics gate for whoever is looking at this dashboard.
 *
 * Signed in, that is the account's: `HistoryProvider`, which asks which homes
 * record. On a share link it is the link's: `SharedHistoryProvider`, fed the
 * one answer the server gave about this share. They are two components and
 * not a flag for the reason given there — the first polls an authenticated
 * query, and on a link's page that query must not be skipped, it must be
 * absent.
 */
function DashboardHistory({ children, onRecordingHomesChange, ...account }: React.ComponentProps<typeof HistoryProvider>) {
  const share = useShareSession();
  const sharedHomeId = share?.homeId ?? null;
  const sharedAnalytics = !!share?.analyticsEnabled;
  // The Analytics screen lists the homes that record. A link has at most one.
  useEffect(() => {
    if (sharedHomeId) onRecordingHomesChange?.(sharedAnalytics ? [sharedHomeId] : []);
  }, [sharedHomeId, sharedAnalytics, onRecordingHomesChange]);

  if (share) {
    return (
      <SharedHistoryProvider
        shareHash={share.hash}
        passcode={share.passcode}
        homeId={share.homeId}
        enabled={share.analyticsEnabled}
        onOpenHistory={account.onOpenHistory}
        onOpenAnalytics={account.onOpenAnalytics}
      >
        {children}
      </SharedHistoryProvider>
    );
  }
  return <HistoryProvider onRecordingHomesChange={onRecordingHomesChange} {...account}>{children}</HistoryProvider>;
}

const Dashboard = () => {
  // Null everywhere but on a share link's page, where this dashboard is drawing
  // what the link grants (see share/mode.ts).
  const share = useShareSession();
  // Automations are a page of a home, and a link to a whole home shows it —
  // read-only, see AutomationsSection. A narrower link has none: an automation
  // reaches across every room, so a room has no honest subset of them.
  const automationsOffered = !share || share.kind === 'home';
  // A link to one place — a room, an accessory, a group — has nowhere else to
  // go: no left menu, and no switcher on its name.
  const shareIsOnePlace = !!share && share.roomCount <= 1 && !automationsOffered;
  // Cloud admin components — resolved at render time so initCloud() has completed
  const _cloud = getCloud();
  const AdminDashboard = _cloud?.AdminDashboard ?? null;
  const AdminUsers = _cloud?.AdminUsers ?? null;
  const UserDetail = _cloud?.UserDetail ?? null;
  const AdminHomes = _cloud?.AdminHomes ?? null;
  const AdminHomeDetail = _cloud?.AdminHomeDetail ?? null;
  const AdminSessions = _cloud?.AdminSessions ?? null;
  const AdminRelays = _cloud?.AdminRelays ?? null;
  const AdminRelayDetail = _cloud?.AdminRelayDetail ?? null;
  const AdminDeals = _cloud?.AdminDeals ?? null;
  const AdminHomeKit = _cloud?.AdminHomeKit ?? null;
  const AdminDevices = _cloud?.AdminDevices ?? null;
  const AdminListings = _cloud?.AdminListings ?? null;
  const AdminActiveDeals = _cloud?.AdminActiveDeals ?? null;
  const AdminTasks = _cloud?.AdminTasks ?? null;
  const AdminApprovals = _cloud?.AdminApprovals ?? null;
  const AdminLogs = _cloud?.AdminLogs ?? null;
  const AdminTraceVisualiser = _cloud?.AdminTraceVisualiser ?? null;
  const AdminIncidents = _cloud?.AdminIncidents ?? null;
  const AdminReliability = _cloud?.AdminReliability ?? null;
  const AdminInfrastructure = _cloud?.AdminInfrastructure ?? null;
  const AdminInfrastructurePods = _cloud?.AdminInfrastructurePods ?? null;
  const AdminInfrastructurePodDetail = _cloud?.AdminInfrastructurePodDetail ?? null;
  const AdminInfrastructureMqtt = _cloud?.AdminInfrastructureMqtt ?? null;
  const AdminInfrastructureDatabase = _cloud?.AdminInfrastructureDatabase ?? null;
  const AdminDebug = _cloud?.AdminDebug ?? null;
  const AdminDebugInfo = _cloud?.AdminDebugInfo ?? null;
  const AdminMetrics = _cloud?.AdminMetrics ?? null;
  const AdminAnalytics = _cloud?.AdminAnalytics ?? null;
  const AdminSidebar = _cloud?.AdminSidebar ?? null;
  const TaskDialog = _cloud?.TaskDialog ?? null;
  // Homecast Agent ships in the cloud package and decides for itself whether
  // it exists for this person (see `agentAvailable` below).
  const AgentHost = _cloud?.AgentHost ?? null;
  const ManagedRelayDashboard = _cloud?.ManagedRelayDashboard ?? null;

  // Check if mobile viewport
  const isMobile = useIsMobile();
  // Room for Agent's own column beside the page, and whether there is enough
  // of it for the panel's full width; see lib/agent-launch.
  const agentFits = useMinWidth(AGENT_DOCK_MIN_WIDTH);
  const agentWindowRoomy = useMinWidth(AGENT_ROOMY_MIN_WIDTH);
  // The row the menu, the page and Agent share, and the menu in it: measured,
  // so the panel's width is decided by the room there is, not by the window.
  // Callback refs, not an effect on mount: the row is not on the page until
  // sign-in and the first data have arrived, and the observer has to start
  // when it is, whenever that turns out to be.
  const layoutRowEl = useRef<HTMLDivElement | null>(null);
  const leftMenuEl = useRef<HTMLElement | null>(null);
  const layoutObserver = useRef<ResizeObserver | null>(null);
  const [layoutRoom, setLayoutRoom] = useState<{ row: number; menu: number } | null>(null);
  const observeLayout = useCallback(() => {
    layoutObserver.current?.disconnect();
    layoutObserver.current = null;
    const row = layoutRowEl.current;
    if (!row || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const next = { row: row.clientWidth, menu: leftMenuEl.current?.offsetWidth ?? 0 };
      setLayoutRoom(prev => (prev && prev.row === next.row && prev.menu === next.menu ? prev : next));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    if (leftMenuEl.current) observer.observe(leftMenuEl.current);
    layoutObserver.current = observer;
    measure();
  }, []);
  const layoutRowRef = useCallback((el: HTMLDivElement | null) => { layoutRowEl.current = el; observeLayout(); }, [observeLayout]);
  const leftMenuRef = useCallback((el: HTMLElement | null) => { leftMenuEl.current = el; observeLayout(); }, [observeLayout]);
  useEffect(() => () => layoutObserver.current?.disconnect(), []);
  const agentRoomy = agentPaneIsRoomy({ windowRoomy: agentWindowRoomy, rowWidth: layoutRoom?.row ?? null, menuWidth: layoutRoom?.menu ?? 0 });
  // Turned sideways an iPhone is wider than the md: breakpoint — see useIsPhone.
  const isPhone = useIsPhone();
  // Router hooks for admin panel
  const location = useLocation();
  const navigate = useNavigate();
  // Apollo client for cache operations
  const apolloClient = useApolloClient();
  // Mobile sidebar open state
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Desktop: whether this device keeps the left menu out of the way. Read once
  // on mount; `leftMenuHidden`, further down, is what the layout obeys.
  const [leftMenuHiddenPref, setLeftMenuHiddenPref] = useState(readLeftMenuHidden);
  const setLeftMenuHidden = useCallback((hidden: boolean) => {
    setLeftMenuHiddenPref(hidden);
    writeLeftMenuHidden(hidden);
  }, []);

  // Check if in Mac app - use state so it can update after mount
  const [isInMacApp, setIsInMacApp] = useState(false);
  // Check if in iOS app - use state so it can update after mount
  const [isInMobileApp, setIsInIOSApp] = useState(false);
  // Touch-primary device (mobile Safari, native app, PWA) — gates DnD behind edit mode
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  // Edit mode for drag-and-drop reordering (touch devices: off by default, must toggle on)
  const [editMode, setEditMode] = useState(false);
  // Track relay connection state (for Mac app mode)
  // In Community mode, there's no cloud WebSocket — the relay talks to HomeKit directly
  // Initialize from current relay state in case component mounts after relay is already connected
  const { active: localModeActive } = useLocalMode();
  const [serverConnected, setServerConnected] = useState(() => {
    if (isCommunity && isRelayCapable()) return true; // Relay Mac: always "connected" (local HomeKit)
    const state = serverConnection.getState();
    if (import.meta.env.DEV) console.log('[Dashboard] Initial relay state:', state.connectionState, 'relayStatus:', state.relayStatus);
    // For relay-capable devices, wait until relay role is assigned before considering
    // the connection "ready" for data fetching. This prevents a race condition where
    // hooks start fetching before isActiveRelay is set, causing requests to go through
    // the server instead of being handled locally.
    if (isRelayEnabled()) {
      return state.connectionState === 'connected' && state.relayStatus !== null;
    }
    return state.connectionState === 'connected';
  });
  // Track active relay status (server-controlled): true = this device is the active relay
  const [isActiveRelay, setIsActiveRelay] = useState(() => serverConnection.getRelayStatus() === true);

  useEffect(() => {
    // Check immediately and also after a short delay (WebKit bridge might not be ready)
    const check = () => {
      const w = window as any;
      const macResult = checkIsInMacApp();
      const iosResult = checkIsInMobileApp();
      if (import.meta.env.DEV) console.log('[Dashboard] App detection:', { mac: macResult, ios: iosResult }, {
        webkit: !!w.webkit,
        messageHandlers: !!w.webkit?.messageHandlers,
        homecast: !!w.webkit?.messageHandlers?.homecast,
        isHomecastMacApp: !!w.isHomecastMacApp,
        isHomecastIOSApp: !!w.isHomecastIOSApp,
        standalone: !!w.navigator?.standalone,
        userAgent: navigator.userAgent.substring(0, 50)
      });
      const touchResult = checkIsTouchDevice();
      return { mac: macResult, ios: iosResult, touch: touchResult };
    };
    const result = check();
    setIsInMacApp(result.mac);
    setIsInIOSApp(result.ios);
    setIsTouchDevice(result.touch);
    const timer = setTimeout(() => {
      const result = check();
      setIsInMacApp(result.mac);
      setIsInIOSApp(result.ios);
      setIsTouchDevice(result.touch);
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  /*
   * …and then believe a finger over the media query.
   *
   * `(pointer: coarse)` describes the *primary* pointer, so it is false on a
   * touchscreen laptop, on an iPad with a trackpad attached, and in a desktop
   * browser resized to phone width — all of which can still be touched, and on
   * all of which a hold silently did nothing but drag the one tile, because the
   * lift is gated on this flag.
   *
   * A real `touchstart` is proof the query cannot give. It only ever turns the
   * flag *on*: a device with a touchscreen has one, and a mouse never fires
   * this, so a Mac or a Windows desktop keeps its context menus untouched.
   *
   * `once` because the answer cannot change, and because swapping the sensor
   * classes is only safe between gestures — see the sensor block. In practice
   * this fires long before anyone tries a long press: scrolling the dashboard
   * is a touchstart.
   */
  useEffect(() => {
    const learn = () => setIsTouchDevice(true);
    window.addEventListener('touchstart', learn, { passive: true, once: true });
    return () => window.removeEventListener('touchstart', learn);
  }, []);

  // Subscribe to relay connection state
  // In Community mode on relay Mac, skip — always "connected" via local HomeKit bridge
  useEffect(() => {
    if (isCommunity && isRelayCapable()) {
      setServerConnected(true);
      setIsActiveRelay(true);
      return;
    }
    if (import.meta.env.DEV) console.log('[Dashboard] Subscribing to relay state');
    const unsubscribe = serverConnection.subscribe((state) => {
      // For relay-enabled devices, defer "connected" until relay role is known
      const isConnected = isRelayEnabled()
        ? state.connectionState === 'connected' && state.relayStatus !== null
        : state.connectionState === 'connected';
      if (import.meta.env.DEV) console.log('[Dashboard] Server connection state:', state.connectionState, 'relayStatus:', state.relayStatus, '-> serverConnected:', isConnected);
      setServerConnected(isConnected);
      setIsActiveRelay(state.relayStatus === true);
    });
    return () => {
      if (import.meta.env.DEV) console.log('[Dashboard] Unsubscribing from relay state');
      unsubscribe();
    };
  }, []);


  const { user, isAuthenticated, isAdmin, hasStagingAccess, isLoading: authLoading, logout, resetAndUninstall } = useAuth();
  const { wake: wakeStagingAndSwitch } = useStagingWake();

  const [searchParams, setSearchParams] = useSearchParams();

  // Check if URL has collection - if so, don't load home from localStorage
  const urlCollectionId = searchParams.get('collection');

  const [selectedHomeId, setSelectedHomeIdRaw] = useState<string | null>(() => {
    // If URL has collection, don't select a home
    if (urlCollectionId) return null;
    // Check URL first, then localStorage
    const urlHome = searchParams.get('home');
    if (urlHome) return urlHome;
    return localStorage.getItem('homecast-selected-home');
  });
  // Selected collection (when viewing a collection instead of home accessories)
  const [selectedCollection, setSelectedCollection] = useState<Collection | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(() => {
    return urlCollectionId;
  });
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState<string | null>(() => {
    return searchParams.get('enrollment');
  });
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  /** How much of a manual refresh has landed, so the overlay can say so. */
  const [refreshProgress, setRefreshProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const refreshAllRef = useRef<() => void>(() => {});
  const pullMaxDeltaRef = useRef(0);
  const [hardReloadCountdown, setHardReloadCountdown] = useState<number | null>(null);
  const hardReloadTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const refetchCollectionsRef = useRef<(() => Promise<void>) | null>(null);
  // Pending home ID updates immediately for sidebar, while selectedHomeId transitions for content
  const [pendingHomeId, setPendingHomeId] = useState<string | null>(() => {
    // If URL has collection, don't select a home
    if (urlCollectionId) return null;
    // Check URL first (same as selectedHomeId), then localStorage
    const urlHome = searchParams.get('home');
    if (urlHome) return urlHome;
    return localStorage.getItem('homecast-selected-home');
  });
  // Update both pending and selected home IDs synchronously.
  // useTransition was causing 5s delays on the relay Mac because observation events
  // (low-priority transitions) kept getting queued ahead of the home switch.
  const isHomeSwitching = false; // No deferred state = no spinner needed

  const setSelectedHomeId = useCallback((homeId: string | null) => {
    setPendingHomeId(homeId);
    setSelectedHomeIdRaw(homeId);
  }, []);

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(() => {
    // If URL has collection, don't select a room
    if (urlCollectionId) return null;
    // Check URL first, then localStorage
    const urlRoom = searchParams.get('room');
    if (urlRoom) return urlRoom;
    // A link to one of the home's own pages (?view=automations) names no room,
    // and the room remembered from last time must not take its place.
    if (searchParams.get('view')) return null;
    return localStorage.getItem('homecast-selected-room');
  });

  // True while the tutorial dialog is open. While set, the Dashboard renders
  // a hard-coded demo dataset (homes, rooms, accessories, collection,
  // automations) so every spotlight target lands on a real DOM element. The
  // user's real selection is snapshotted on enter and restored on exit.
  // Declared here (and not next to other tutorial state below) so the effect
  // immediately following can reference these values without TDZ errors.
  const [tutorialDemoActive, setTutorialDemoActive] = useState(false);
  const tutorialPrevSelectionRef = useRef<{ home: string | null; room: string | null; collectionId: string | null; collection: Collection | null } | null>(null);

  // Tutorial demo: snapshot the real selection on enter, force demo home
  // selected (no room/collection), and restore on exit.
  useEffect(() => {
    if (tutorialDemoActive) {
      tutorialPrevSelectionRef.current = {
        home: selectedHomeId,
        room: selectedRoomId,
        collectionId: selectedCollectionId,
        collection: selectedCollection,
      };
      setSelectedHomeIdRaw(DEMO_HOME_ID);
      setSelectedRoomId(null);
      setSelectedCollectionId(null);
      setSelectedCollection(null);
    } else if (tutorialPrevSelectionRef.current) {
      const prev = tutorialPrevSelectionRef.current;
      setSelectedHomeIdRaw(prev.home);
      setSelectedRoomId(prev.room);
      setSelectedCollectionId(prev.collectionId);
      setSelectedCollection(prev.collection);
      tutorialPrevSelectionRef.current = null;
      // Restore the normal dashboard when the guided tour ends.
      setHomeView(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tutorialDemoActive]);

  // Search
  const [searchOpen, setSearchOpen] = useState(false);
  // Agent. `agentAvailable` stays false until the server says Agent is on for
  // this account, and for ever on a server that predates it — so nothing of
  // Agent shows unless it will actually work.
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentAvailable, setAgentAvailable] = useState(false);
  // The page's tile grid as it was the moment Agent was opened, and the layout
  // it was measured in. Agent's column is sized from it so that no tile
  // changes width — see `agentColumnWidthFor`. It has to be read before the
  // column exists, so every way of opening Agent goes through `openAgent`.
  const [agentTile, setAgentTile] = useState<{ unit: number; columns: number; row: number; menu: number } | null>(null);
  const openAgent = useCallback(() => {
    const grid = measureTileGrid();
    const row = layoutRowEl.current;
    setAgentTile(grid && row ? { ...grid, row: row.clientWidth, menu: leftMenuEl.current?.offsetWidth ?? 0 } : null);
    setAgentOpen(true);
  }, []);
  const agentColumnRef = useRef<HTMLDivElement>(null);
  const agentButtonRef = useRef<HTMLButtonElement>(null);
  const [agentTabBox, setAgentTabBox] = useState<{ left: number; top: number; width: number; height: number; slotLeft: number; slotTop: number; paneLeft: number; paneWidth: number; paneHeight: number; paneRadius: number } | null>(null);
  // Other parts of the app (an accessory's panel, the automation editor) can
  // open Agent with something to say; see lib/agent-launch.
  const [agentLaunch, setAgentLaunch] = useState<(AgentLaunch & { id: number }) | null>(null);
  // On the demo there is no server to answer, so the panel is handed the
  // sandbox's own Agent instead. Fetched only there, so nobody else carries it.
  const [demoAgent, setDemoAgent] = useState<unknown>(null);
  useEffect(() => {
    if (isDemo) void import('@/demo/agent').then((module) => setDemoAgent(module.demoAgent));
  }, []);
  // Not on the demo: those openings hand Agent words to send, and the demo's
  // Agent answers only its own fixed requests (see demo/agent.ts).
  useEffect(() => { publishAgentAvailable(agentAvailable && !isDemo); }, [agentAvailable]);
  useEffect(() => onAgentLaunch((launch) => {
    setAgentLaunch({ ...launch, id: Date.now() });
    openAgent();
  }), [openAgent]);
  const searchInitialKeyRef = useRef('');

  // Delay showing the "Connecting..." overlay by 3s to avoid flashing during brief reconnects
  const [showConnectingOverlay, setShowConnectingOverlay] = useState(false);
  useEffect(() => {
    if (!isInMacApp) return;
    if (serverConnected) {
      setShowConnectingOverlay(false);
      return;
    }
    const timer = setTimeout(() => setShowConnectingOverlay(true), 3000);
    return () => clearTimeout(timer);
  }, [serverConnected, isInMacApp]);

  // Track connecting overlay state in a ref so the keyboard handler (empty deps) can read it
  const isConnectingOverlay = showConnectingOverlay || isManualRefreshing;
  const isConnectingOverlayRef = useRef(isConnectingOverlay);
  isConnectingOverlayRef.current = isConnectingOverlay;

  useEffect(() => {
    // A share link has no search: it would reach for an account's homes.
    if (isShare) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isConnectingOverlayRef.current) return;
      // Cmd/Ctrl+K to open search
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        searchInitialKeyRef.current = '';
        setSearchOpen(true);
        return;
      }
      // Auto-type: open search when typing with no focused input
      const target = e.target as HTMLElement;
      const tag = target.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.length !== 1) return; // Only printable characters
      searchInitialKeyRef.current = e.key;
      setSearchOpen(true);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Track raw pull distance for hard-reload detection (pull super far = full page reload)
  useEffect(() => {
    let startY = 0;
    const onStart = (e: TouchEvent) => { startY = e.touches[0].clientY; pullMaxDeltaRef.current = 0; };
    const onMove = (e: TouchEvent) => {
      const delta = e.touches[0].clientY - startY;
      if (delta > pullMaxDeltaRef.current) pullMaxDeltaRef.current = delta;
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
    };
  }, []);

  // Entity-based layout hooks (StoredEntity) - must be defined early as they're used in callbacks
  const {
    layout: homeLayout,
    layoutJson: homeLayoutJson,
    loading: homeLayoutLoading,
    updateLayout: updateHomeLayout,
    refetch: refetchHomeLayout,
  } = useHomeLayout(selectedHomeId);

  const {
    layout: roomLayout,
    layoutJson: roomLayoutJson,
    loading: roomLayoutLoading,
    updateLayout: updateRoomLayout,
    saveLayoutForEntity: saveRoomLayoutForEntity,
    refetch: refetchRoomLayout,
  } = useRoomLayout(selectedRoomId);

  // NOTE: Collection layout hooks moved below after selectedCollectionGroupId is defined

  // Helper to update URL params
  const updateUrlParams = useCallback((params: { view?: string | null; collection?: string | null; home?: string | null; room?: string | null; roomGroup?: string | null; enrollment?: string | null; settings?: string | null }) => {
    setSearchParams(prev => {
      const newParams = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined) continue;
        if (value) newParams.set(key, value);
        else newParams.delete(key);
      }
      return newParams;
    }, { replace: true });
  }, [setSearchParams]);

  // Track whether sidebar rooms/groups are expanded (for toggle on re-click)
  const [sidebarRoomsExpanded, setSidebarRoomsExpanded] = useState(true);
  const [sidebarGroupsExpanded, setSidebarGroupsExpanded] = useState(true);

  // Track which individual widget is expanded (for click-to-expand in compact mode)
  const [expandedWidgetId, setExpandedWidgetId] = useState<string | null>(null);
  // All user settings - loaded from backend, defaults applied until loaded
  const [compactMode, setCompactModeRaw] = useState<boolean>(true);
  /** How the pinned tab bar draws itself. */
  const [tabBarMode, setTabBarMode] = useState<TabBarMode>(DEFAULT_TAB_BAR_MODE);
  const [isCompactModeTransitioning, startCompactModeTransition] = useTransition();
  const [hideInfoDevices, setHideInfoDevices] = useState<boolean>(true);
  const [hideAccessoryCounts, setHideAccessoryCounts] = useState<boolean>(true);
  const [layoutMode, setLayoutMode] = useState<'grid' | 'masonry'>('masonry');
  const [groupByRoom, setGroupByRoom] = useState<boolean>(true);
  const [iconStyle, setIconStyle] = useState<'standard' | 'colourful'>('colourful');
  const [fontSize, setFontSize] = useState<'small' | 'medium' | 'large'>('large');
  const [autoBackgrounds, setAutoBackgrounds] = useState<boolean>(true);
  const [fullWidth, setFullWidth] = useState<boolean>(true);
  const [showHomeStatus, setShowHomeStatus] = useState<boolean>(true);
  const [developerMode, setDeveloperMode] = useState<boolean>(false);
  const [sendActivityLogs, setSendActivityLogs] = useState<boolean>(false);
  const [roomOrderByHome, setRoomOrderByHome] = useState<Record<string, string[]>>({});
  const [homeOrder, setHomeOrder] = useState<string[]>([]);

  // Track which home the current accessories data belongs to (prevents flash when switching homes)
  const [accessoriesHomeId, setAccessoriesHomeId] = useState<string | null>(null);
  // Consolidated visibility settings (UI only)
  const [visibility, setVisibility] = useState<{
    ui: {
      hiddenHomes: string[];
      hiddenRooms: Record<string, string[]>;
      hiddenGroups: Record<string, string[]>;
      hiddenDevices: Record<string, Record<string, string[]>>;
    };
  }>({
    ui: { hiddenHomes: [], hiddenRooms: {}, hiddenGroups: {}, hiddenDevices: {} },
  });
  // Unified item order for groups and accessories (groups prefixed with 'group-')
  const [itemOrder, setItemOrder] = useState<Record<string, Record<string, string[]>>>({});
  // Collection item order (collectionId -> accessoryId[])
  const [collectionItemOrder, setCollectionItemOrder] = useState<Record<string, string[]>>({});
  // Mobile tab bar pinned items
  const [pinnedTabs, setPinnedTabs] = useState<PinnedTab[]>([]);

  // Temporarily show hidden items (homes, rooms, accessories) for unhiding.
  // Never persisted, and on touch it is scoped to edit mode — see the effect
  // below that clears it on the way out, so the reveal can't leak into normal
  // browsing after you've finished arranging.
  const [showHiddenItems, setShowHiddenItems] = useState(false);

  /**
   * …and the beat between "put them away" and their actually going.
   *
   * `setShowHiddenItems(false)` unmounts them, and an element that is gone
   * cannot animate — the same thing `useBadgePresence` exists for one layer
   * down. So the two are separated: this goes true first, the CSS rule keyed on
   * it fades every `data-hidden-item` out, and only then does the reveal end.
   *
   * Nothing reads it in React. It is stamped on the document root by the effect
   * below, because the left menu renders in a portal and a prop would not reach
   * the rooms and homes in it.
   */
  const [hiddenExiting, setHiddenExiting] = useState(false);
  // Read through a ref, the way `editModeRef` below is: these two callbacks are
  // handed out to menus and to the edit bar, and a new identity every time the
  // reveal changed would be one more thing rebuilding under a gesture.
  const showHiddenRef = useRef(showHiddenItems);
  showHiddenRef.current = showHiddenItems;

  const hiddenEnterRef = useRef<(() => void) | null>(null);

  /**
   * The other half: the beat the arriving items animate over.
   *
   * Stamped on the root imperatively rather than held as state, which is the
   * one difference from the exit above and the whole reason it works. These
   * items do not exist yet — they mount in the commit this call schedules — and
   * a CSS animation is picked up when an element is first styled, so the
   * attribute has to be on the root BEFORE that commit paints. Cleanup waits
   * for the actual CSS animations: a timer started here can expire before a
   * busy device has painted even one frame. Nothing in React reads the flag.
   */
  const markHiddenItemsEntering = useCallback(() => {
    hiddenEnterRef.current?.();
    hiddenEnterRef.current = startHiddenItemEntrance(document.documentElement);
  }, []);

  /**
   * …and the space they take, which is a separate problem from the items.
   *
   * A room grid that gains a row gets taller and every room below it moves. The
   * fade above covers the arriving tiles; without this, those rooms jumped the
   * whole distance in one frame while the tile that displaced them was still
   * fading in. Measured on the fixture home: revealing two tiles in the first
   * room moved the four rooms under it 128px, between one paint and the next.
   *
   * Captured here, synchronously, BEFORE the state change that reflows the
   * page — after it there is nothing left to compare against.
   */
  const reflowRef = useRef<HeightMap | null>(null);
  const reflowCancelRef = useRef<(() => void) | null>(null);
  /** The collapse of a room that is emptying — see `putHiddenItemsAway`. Its own
   *  ref rather than `reflowCancelRef`: that one belongs to the reflow after the
   *  unmount, and this runs before it, so the two are in flight together. */
  const emptyCancelRef = useRef<(() => void) | null>(null);

  /**
   * …and your place on the page, which is a third problem again.
   *
   * All of the above moves the rooms BELOW the one that changed. When the room
   * that changed is above where you are looking — which it usually is, because
   * you scroll to the part you want to rearrange and the reveal touches every
   * room — the scroll offset stays put and the entire screen slides instead.
   * Animating it only makes it a slide rather than a jump; the distance is the
   * same, and on the reporter's home it was 173px, a quarter of a viewport,
   * every time they tapped Done.
   *
   * Chrome and Firefox correct this themselves (scroll anchoring). Safari does
   * not implement it at all, and an iPhone is Safari — so on the one platform
   * where Edit Layout is the only way to rearrange anything, this is what holds
   * your place. Captured with the heights, and unlike them NOT skipped under
   * reduced motion: holding still is the absence of movement, not more of it.
   *
   * The same `holdScrollAnchor` the lift path uses, which exists for the same
   * growth measured from the other end — there it holds the tile under your
   * finger, here whatever is at the top of the screen.
   */
  const anchorRef = useRef<ReturnType<typeof pickPageAnchor>>(null);
  const anchorReleaseRef = useRef<(() => void) | null>(null);

  /**
   * `heights: false` takes the anchor and nothing else.
   *
   * For a change with nothing to animate — undoing a reveal that was never
   * painted (see `dropPendingReveal`). The page still moves, so your place
   * still has to be held; there is simply no arrival to ease.
   */
  const captureReflow = useCallback(({ heights = true }: { heights?: boolean } = {}) => {
    reflowCancelRef.current?.();
    reflowCancelRef.current = null;
    anchorReleaseRef.current?.();
    anchorReleaseRef.current = null;
    reflowRef.current = heights && !prefersReducedMotion() ? captureHeights() : null;
    anchorRef.current = pickPageAnchor(document.querySelector('main') ?? document);
  }, []);

  /**
   * Revealed so the page can be measured, but not yet shown.
   *
   * The hold that enters Edit Layout reveals hidden items 250ms in, a beat
   * before dnd-kit's sensor fires at 500ms — `LIFT_REVEAL_DELAY` says why that
   * ordering is the only one that works. But a press is not a promise: release
   * inside that 250ms gap and the mode never comes on, so anything the reveal
   * had already painted has to be taken back. It read as a glitch, and it fired
   * on **any** tap held longer than a quarter of a second, not just on an
   * abandoned lift (parob/homecast-cloud#60).
   *
   * So the reveal is split from its appearance. The items mount and take their
   * space — which is all the measurement needs — and stay at `opacity: 0` until
   * the lift actually commits. Nothing is promised until something is entered,
   * and an abandoned press has nothing to take back.
   *
   * On the root, like its two siblings, because the left menu is a portal.
   * Nothing in React reads it.
   */
  const markHiddenItemsPending = useCallback(() => {
    document.documentElement.setAttribute('data-hidden-pending', 'true');
  }, []);

  /** Clear it, and say whether it was set — i.e. whether anything is unpainted. */
  const clearHiddenItemsPending = useCallback(() => {
    const was = document.documentElement.hasAttribute('data-hidden-pending');
    document.documentElement.removeAttribute('data-hidden-pending');
    return was;
  }, []);

  /** Reveal them, now. Cancels an exit that was already running — you can come
   *  back into Edit Layout during the fade, and a stale completion could take
   *  the reveal away underneath you.
   *
   *  `animateReflow` is false on the lift path and true everywhere else. A hold
   *  reveals the hidden items a beat BEFORE the drag starts, and dnd-kit
   *  measures every droppable rect at that start — so a room still growing when
   *  it measures gives it rects that are wrong by however far it had left to go,
   *  and the drop lands somewhere else. The tiles' own fade is safe there
   *  because opacity moves nothing.
   *
   *  `pending` holds them at zero opacity instead of playing them in — see
   *  `markHiddenItemsPending`. Only the hold before a lift uses it, because only
   *  that route can still turn out not to have been a lift at all. */
  const revealHiddenItems = useCallback((
    { animateReflow = true, pending = false }: { animateReflow?: boolean; pending?: boolean } = {},
  ) => {
    // …and put back the height of any room that was collapsing on the way out.
    emptyCancelRef.current?.();
    emptyCancelRef.current = null;
    setHiddenExiting(false);
    // Only when there is an arrival to animate. This runs again on every route
    // into the reveal — the hold before a lift, then the lift itself, then Edit
    // Layout proper — and re-stamping would replay the entrance on tiles that
    // have been sitting on screen since the first of them.
    if (!showHiddenRef.current) {
      if (pending) markHiddenItemsPending();
      else markHiddenItemsEntering();
      if (animateReflow) captureReflow();
    }
    setShowHiddenItems(true);
  }, [markHiddenItemsEntering, markHiddenItemsPending, captureReflow]);

  /** The lift's own route in — same reveal, no reflow animation, and nothing
   *  painted until the mode is actually entered. Its own callback rather than an
   *  argument, because it is handed straight to `useRevealBeforeLift` as a prop
   *  and a bare `revealHiddenItems` there would be called with whatever that
   *  hook passes. */
  const revealHiddenItemsForLift = useCallback(
    () => revealHiddenItems({ animateReflow: false, pending: true }),
    [revealHiddenItems],
  );

  /** The lift took. Show what was grown for it, with the entrance it would have
   *  had. A no-op when nothing is pending, which is the case for a drag that
   *  arrived without a press to hang the reveal on. */
  const commitPendingReveal = useCallback(() => {
    if (clearHiddenItemsPending()) markHiddenItemsEntering();
  }, [clearHiddenItemsPending, markHiddenItemsEntering]);

  /**
   * …and the other way out: the press ended before it ever became a lift.
   *
   * Nothing was painted, so there is nothing to fade — the whole point of
   * `markHiddenItemsPending`. It still has to be undone properly: the growth was
   * cancelled by a compensating scroll while the finger was down, so letting the
   * page shrink back unanchored would leave it somewhere the press never took
   * it. Hence the anchor, and only the anchor.
   */
  const dropPendingReveal = useCallback(() => {
    hiddenEnterRef.current?.();
    hiddenEnterRef.current = null;
    document.documentElement.removeAttribute('data-hidden-entering');
    setHiddenExiting(false);
    // Both in the same batch as the unmount below, so the browser never gets a
    // frame in which the items are still mounted and no longer held invisible.
    clearHiddenItemsPending();
    captureReflow({ heights: false });
    setShowHiddenItems(false);
  }, [captureReflow, clearHiddenItemsPending]);

  /** Put them away, over HIDDEN_EXIT_MS. A no-op if none are showing, so Done
   *  on a dashboard with nothing hidden costs nothing. */
  const putHiddenItemsAway = useCallback(() => {
    // Leaving inside the entrance: drop it rather than let the two run at once.
    // An animation and a transition on the same properties do not average, the
    // animation simply wins, and the exit would not start until it finished.
    hiddenEnterRef.current?.();
    hiddenEnterRef.current = null;
    document.documentElement.removeAttribute('data-hidden-entering');
    if (!showHiddenRef.current) {
      setHiddenExiting(false);
      return;
    }
    // Still unpainted: there is nothing on screen to fade, so putting it away
    // is the same act as abandoning it. Fading here would show the items in
    // order to hide them.
    if (document.documentElement.hasAttribute('data-hidden-pending')) {
      dropPendingReveal();
      return;
    }
    setHiddenExiting(true);
  }, [dropPendingReveal]);

  /**
   * The reflow itself, on the commit that caused it.
   *
   * A LAYOUT effect: it reads the new heights and writes the old ones back for
   * one frame, and a passive effect would let the jumped layout paint first —
   * which is the jump this exists to remove, now with an animation after it.
   */
  useLayoutEffect(() => {
    const before = reflowRef.current;
    const anchor = anchorRef.current;
    reflowRef.current = null;
    anchorRef.current = null;
    if (before) {
      const changes = heightChanges(before, captureHeights());
      /*
       * Only the ones the viewer can see. A room above the anchor has its whole
       * movement corrected away by the hold below, so animating it would not be
       * invisible — it would be a fight: the transition holds that room tall for
       * 260ms while the anchor corrects for a shrink that has not visibly
       * happened yet, and then corrects back as it does. Measured, that cost
       * 48px of overshoot on the way out before it settled.
       *
       * Document order rather than rects, because this is being decided across
       * a layout change and the two sides of it do not share coordinates.
       */
      const visible = anchor ? changes.filter(c => !isAboveAnchor(c.el, anchor.el)) : changes;
      if (visible.length) reflowCancelRef.current = playHeightChanges(visible);
    }
    // Outside the `before` guard on purpose. A revealed ROOM unmounts whole on
    // the way out, and `heightChanges` cannot animate an element that is gone —
    // so the page can shrink by an entire room with nothing here to animate and
    // everything to hold on to.
    if (anchor) {
      anchorReleaseRef.current = holdScrollAnchor(anchor.el, { from: anchor.from, forMs: ANCHOR_HOLD_MS });
    }
  }, [showHiddenItems]);

  // The flag the stylesheet reads. On the root rather than anywhere in the
  // tree: the left menu is a portal, and so is anything else Radix draws.
  useEffect(() => {
    const root = document.documentElement;
    if (!hiddenExiting) {
      root.removeAttribute('data-hidden-exiting');
      return;
    }
    root.setAttribute('data-hidden-exiting', 'true');
    let cancelled = false;
    // Start the collapse after React's commit, alongside the actual fade.
    // A timer started by Done could expire before a busy device painted it.
    const frame = requestAnimationFrame(() => {
      emptyCancelRef.current?.();
      emptyCancelRef.current = null;
      const emptying = prefersReducedMotion()
        ? [] : emptyingContainers(document.querySelector('main') ?? document);
      if (emptying.length) emptyCancelRef.current = collapseContainers(emptying, HIDDEN_EXIT_MS);
      const departing = [...root.querySelectorAll('[data-hidden-item="true"]'), ...emptying];
      // Reading animations flushes styles and starts the transitions. Include
      // collapsing containers, but never wait for an unrelated infinite wiggle.
      const animations = new Set(departing.flatMap(el => el.getAnimations())
        .filter(animation => animation.effect?.getTiming().iterations !== Infinity));
      void Promise.allSettled([...animations].map(animation => animation.finished)).then(() => {
        if (cancelled) return; // Re-entering Edit Layout cancels this departure.
        captureReflow();
        setHiddenExiting(false);
        setShowHiddenItems(false);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      root.removeAttribute('data-hidden-exiting');
    };
  }, [hiddenExiting, captureReflow]);

  // A dashboard that unmounts mid-entrance must not leave an attribute behind
  // on a root that outlives it. The exit effect cancels its own completion.
  useEffect(() => () => {
    hiddenEnterRef.current?.();
    hiddenEnterRef.current = null;
    document.documentElement.removeAttribute('data-hidden-entering');
    // …and a reveal that was still waiting to be painted when the page went.
    document.documentElement.removeAttribute('data-hidden-pending');
    // An inline height that outlives its animation would freeze that room at
    // whatever size it had reached.
    reflowCancelRef.current?.();
    emptyCancelRef.current?.();
    // …and an anchor that outlives the page would keep scrolling whatever
    // replaced it.
    anchorReleaseRef.current?.();
  }, []);

  /**
   * Entering Edit Layout from the gesture instead of the menu.
   *
   * A long press on a tile starts a drag, and that same press turns the mode on
   * — so `beginLift` runs *while a finger is down and dnd-kit is measuring*.
   * That still rules out `setEditModeAndTidy`, whose collapse can unmount the
   * very card being dragged. It exists to stop you editing behind an open
   * section; arriving *from* a card inside one means that section is exactly
   * where you are working, so on this route it never runs at all.
   *
   * The hidden-item reveal used to wait for the drop, because it grows the page
   * and a page that grows mid-drag cannot be recovered from. It no longer waits
   * — but nor does it happen here. It happens 250ms *earlier*, on the same
   * press, before dnd-kit's sensor has fired and taken its measurements
   * (`useRevealBeforeLift`, and `LIFT_REVEAL_DELAY` for why that ordering is the
   * only thing that works). By the time this runs the page has finished moving
   * and dnd-kit is about to measure it exactly once, at rest.
   *
   * `screenshots/reveal-during-lift.spec.ts` holds all of it in a real browser,
   * including the case that disproved the first two attempts: a room *above* the
   * drag revealing on the home view. It has to be a browser test — jsdom has
   * neither the CSS transforms `rectSortingStrategy` applies nor the rects
   * dnd-kit picks a drop target from, so a stubbed version answers whatever the
   * stub says.
   *
   * What still waits for the drop is everything that moves the layout *above*
   * the finger — the sidebar width and the summary edit pills, both gated on
   * `liftInFlight`.
   */
  const liftWatchdogRef = useRef<number | undefined>(undefined);
  // Through a ref so `beginLift` stays stable: it is handed to every DndContext
  // by context, and a new identity each render rebuilds the sensors mid-gesture.
  const releaseAnchorRef = useRef<() => void>(() => {});
  const [liftInFlight, setLiftInFlight] = useState(false);
  const editModeRef = useRef(editMode);
  editModeRef.current = editMode;
  // Read through a ref so the two callbacks stay stable: they are handed to
  // every DndContext through context, and a new identity each render would
  // rebuild the sensor descriptors mid-gesture.
  const isTouchDeviceRef = useRef(isTouchDevice);
  isTouchDeviceRef.current = isTouchDevice;

  const endLift = useCallback(() => {
    window.clearTimeout(liftWatchdogRef.current);
    setLiftInFlight(prev => (prev ? false : prev));
  }, []);

  const beginLift = useCallback(() => {
    // Touch only. Desktop has no Edit Layout to enter — drag is always live
    // there — and without this guard an ordinary mouse drag would switch the
    // mode on: the collection grid reads `editMode` raw, so it would start
    // wiggling and go inert, and the drop would reveal every hidden tile.
    if (!isTouchDeviceRef.current) return;
    if (editModeRef.current) return;   // already arranging; nothing to enter
    // The drag is live from here, so the reveal's scroll anchor must stop: a
    // correcting scroll is read by dnd-kit as the content having moved, and it
    // would put the drop out by exactly what it just corrected.
    releaseAnchorRef.current();
    setEditMode(true);
    // Normally already true: `useRevealBeforeLift` ran it 250ms ago, precisely
    // so the page finished moving before dnd-kit measured it. This is the
    // backstop for a drag that arrives without that press — a mouse in a hybrid
    // browser, a keyboard drag, a synthetic event in a test — where there is no
    // hold to have hung it on. Idempotent either way — and never with the
    // reflow animation, for the reason on `revealHiddenItems`: dnd-kit is about
    // to measure, and a room still growing measures wrong.
    //
    // Not the `pending` variant: this IS the commit. Where the press did happen
    // the items are already mounted and this does nothing, and `commitPendingReveal`
    // below is what finally paints them.
    revealHiddenItems({ animateReflow: false });
    commitPendingReveal();
    setLiftInFlight(true);
    // Insurance against a DndContext that forgets onDragCancel: without an end,
    // the sidebar never widens and the summary pills never come back.
    liftWatchdogRef.current = window.setTimeout(() => endLift(), LIFT_WATCHDOG_MS);
  }, [endLift, revealHiddenItems, commitPendingReveal]);

  /*
   * Hidden items come back a beat BEFORE the drag starts, not when it does.
   *
   * Revealing grows the page, and on the home view each room is its own grid, so
   * a room above the drag getting taller moves everything below it. Doing that
   * after dnd-kit has measured is unrecoverable — see LIFT_REVEAL_DELAY for the
   * two fixes that were driven and failed. Doing it in the gap before the sensor
   * fires costs nothing: dnd-kit simply measures a page that has stopped moving.
   *
   * Undone only if the press never became a drag. `editMode` is the test rather
   * than a flag of its own, because a press that *did* become one ends with a
   * touchend too, and that one must keep what it revealed.
   */
  const { releaseAnchor } = useRevealBeforeLift({
    enabled: isTouchDevice && !editMode,
    onReveal: revealHiddenItemsForLift,
    onAbandon: useCallback(() => {
      if (editModeRef.current) return;
      // Cut, not faded. The reveal being undone was never painted — it has been
      // sitting at zero opacity since it mounted — so there is nothing on screen
      // for a fade to take away, and fading it would only put it on screen to do
      // so. That flash, on any tap held past 250ms, is homecast-cloud#60.
      //
      // The fallback is for a reveal that arrived by some other route and is
      // genuinely visible; that one still leaves the way Done does.
      if (document.documentElement.hasAttribute('data-hidden-pending')) dropPendingReveal();
      else putHiddenItemsAway();
    }, [putHiddenItemsAway, dropPendingReveal]),
  });

  releaseAnchorRef.current = releaseAnchor;

  useEffect(() => () => window.clearTimeout(liftWatchdogRef.current), []);
  // "Create" in the top-right menu opens one chooser for everything you can make.
  const [createOpen, setCreateOpen] = useState(false);
  const [createCollectionOpen, setCreateCollectionOpen] = useState(false);
  // Choosing Automation there goes to the Automations page and straight onto
  // its Apple Home / Homecast picker; the section clears this once it has.
  const [automationCreatePending, setAutomationCreatePending] = useState(false);

  // Helper accessories: ours, not HomeKit's, so they live in the room grid
  // alongside real accessories and in a home-level folder above the rooms.
  const [helperEditorOpen, setHelperEditorOpen] = useState(false);
  const [editingHelper, setEditingHelper] = useState<VirtualAccessoryDefinition | undefined>(undefined);
  const [helperDefaultRoomId, setHelperDefaultRoomId] = useState<string | undefined>(undefined);
  /** Set while a delete is awaiting confirmation, from the tile's context menu. */
  const [deletingHelper, setDeletingHelper] = useState<VirtualAccessoryDefinition | undefined>(undefined);
  // Read through refs: this callback is created far above where the helper list
  // and the editor exist, and threading them as deps would rebuild every tile's
  // menu on each poll.
  const helperAccessoriesRef = useRef<VirtualAccessoryDefinition[]>([]);
  const helperTimersRef = useRef<Record<string, VirtualTimerInfo>>({});
  const openHelperEditorRef = useRef<(opts?: { helper?: VirtualAccessoryDefinition; roomId?: string }) => void>(() => {});

  /**
   * The virtual accessory definition behind an accessory id, or undefined for a
   * real one. Matched case-insensitively: the id arrives from the relay via
   * `accessories.list` while the definition comes from the database, and UUID
   * case is not preserved consistently between those two sources.
   *
   * A HomeKit accessory's definition belongs to Apple Home; a virtual one is
   * ours, so it gets Edit and Delete entries in the same menu as Share and Hide.
   */
  const findVirtualAccessory = useCallback((accessoryId: string) => {
    const wanted = accessoryId.toLowerCase();
    return helperAccessoriesRef.current.find(h => h.id.toLowerCase() === wanted);
  }, []);
  /**
   * A timer's live countdown. Same case-insensitive match as the definition
   * lookup, and for the same reason — the id comes from the relay while this
   * is keyed by the stored id.
   */
  const findVirtualTimer = useCallback((accessoryId: string) => {
    const wanted = accessoryId.toLowerCase();
    const hit = Object.entries(helperTimersRef.current)
      .find(([id]) => id.toLowerCase() === wanted);
    return hit?.[1];
  }, []);
  const isVirtualAccessoryId = useCallback(
    (accessoryId: string) => findVirtualAccessory(accessoryId) !== undefined,
    [findVirtualAccessory],
  );

  const virtualAccessoryActions = useMemo(() => ({
    edit: (accessoryId: string) => {
      const helper = findVirtualAccessory(accessoryId);
      if (!helper) return undefined;
      return () => openHelperEditorRef.current({ helper });
    },
    remove: (accessoryId: string) => {
      const helper = findVirtualAccessory(accessoryId);
      if (!helper) return undefined;
      return () => setDeletingHelper(helper);
    },
    definition: findVirtualAccessory,
    timer: findVirtualTimer,
  }), [findVirtualAccessory, findVirtualTimer]);

  const openHelperEditor = useCallback((opts: { helper?: VirtualAccessoryDefinition; roomId?: string } = {}) => {
    setEditingHelper(opts.helper);
    setHelperDefaultRoomId(opts.roomId);
    setHelperEditorOpen(true);
  }, []);
  openHelperEditorRef.current = openHelperEditor;
  // Version counter to force re-renders when visibility changes
  const [visibilityVersion, setVisibilityVersion] = useState(0);
  // Version counter to force re-renders when item order changes (for home view cache reads)
  const [itemOrderVersion, setItemOrderVersion] = useState(0);

  // Collection editing state (lifted from CollectionDetail for toolbar buttons)
  const [collectionAddingGroup, setCollectionAddingGroup] = useState(false);
  const [collectionAddItemsOpen, setCollectionAddItemsOpen] = useState(false);
  const [selectedCollectionGroupId, setSelectedCollectionGroupId] = useState<string | null>(null);

  // Last viewed navigation state (synced to server settings)
  const [lastView, setLastView] = useState<UserSettingsData['lastView']>();
  const lastViewRestoredRef = useRef(false);
  const hadUrlParamsRef = useRef(!!searchParams.get('home') || !!searchParams.get('collection'));
  const lastViewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveSettingsRef = useRef<((updates: Partial<UserSettingsData>, settingName: string) => Promise<boolean>) | null>(null);

  // Debounced save for last viewed navigation state (defined early via ref so nav handlers can use it)
  const debouncedSaveLastView = useCallback((view: UserSettingsData['lastView']) => {
    setLastView(view);
    if (lastViewTimerRef.current) clearTimeout(lastViewTimerRef.current);
    lastViewTimerRef.current = setTimeout(() => {
      saveSettingsRef.current?.({ lastView: view }, 'lastView');
    }, 2000);
  }, []);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (lastViewTimerRef.current) clearTimeout(lastViewTimerRef.current);
    };
  }, []);

  // Handle collection group selection (wraps setter + saves lastView)
  const handleSelectCollectionGroup = useCallback((groupId: string | null) => {
    setSelectedCollectionGroupId(groupId);
    if (selectedCollectionId) {
      debouncedSaveLastView(groupId
        ? { type: 'collection', collectionId: selectedCollectionId, collectionGroupId: groupId }
        : { type: 'collection', collectionId: selectedCollectionId }
      );
    }
  }, [selectedCollectionId, debouncedSaveLastView]);

  // Collection layout hooks (must be after selectedCollectionId and selectedCollectionGroupId are defined)
  const {
    layout: collectionLayout,
    layoutJson: collectionLayoutJson,
    loading: collectionLayoutLoading,
    updateLayout: updateCollectionLayout,
    refetch: refetchCollectionLayout,
  } = useCollectionLayout(selectedCollectionId);

  const {
    layout: collectionGroupLayout,
    layoutJson: collectionGroupLayoutJson,
    loading: collectionGroupLayoutLoading,
    updateLayout: updateCollectionGroupLayout,
    refetch: refetchCollectionGroupLayout,
  } = useCollectionGroupLayout(selectedCollectionGroupId);

  // Active icon style: use collection/group layout iconStyle when viewing a collection, otherwise global setting
  const activeIconStyle = useMemo((): 'standard' | 'colourful' => {
    if (selectedCollectionGroupId && collectionGroupLayout?.iconStyle) {
      const style = collectionGroupLayout.iconStyle;
      if (style === 'standard' || style === 'colourful') return style;
    }
    if (selectedCollectionId && collectionLayout?.iconStyle) {
      const style = collectionLayout.iconStyle;
      if (style === 'standard' || style === 'colourful') return style;
    }
    return iconStyle;
  }, [selectedCollectionGroupId, collectionGroupLayout?.iconStyle, selectedCollectionId, collectionLayout?.iconStyle, iconStyle]);

  // Sidebar group/collection editing state
  const [sidebarRenamingGroup, setSidebarRenamingGroup] = useState<{ id: string; name: string } | null>(null);
  const [sidebarDeletingGroupId, setSidebarDeletingGroupId] = useState<string | null>(null);
  const [sidebarRenamingCollection, setSidebarRenamingCollection] = useState<Collection | null>(null);
  const [sidebarDeletingCollection, setSidebarDeletingCollection] = useState<Collection | null>(null);
  const [sidebarShareCollection, setSidebarShareCollection] = useState<Collection | null>(null);
  const [sidebarShareGroup, setSidebarShareGroup] = useState<{ collectionId: string; groupId: string; groupName: string } | null>(null);
  const [sidebarShareRoom, setSidebarShareRoom] = useState<{ room: HomeKitRoom; homeId: string } | null>(null);
  const [sidebarShareHome, setSidebarShareHome] = useState<HomeKitHome | null>(null);
  const [sidebarShareAccessory, setSidebarShareAccessory] = useState<{ accessory: HomeKitAccessory; homeId: string } | null>(null);
  const [sidebarShareServiceGroup, setSidebarShareServiceGroup] = useState<{ group: HomeKitServiceGroup; accessories: HomeKitAccessory[]; homeId: string } | null>(null);

  // Room group state
  const [createRoomGroupDialogOpen, setCreateRoomGroupDialogOpen] = useState(false);
  const [createRoomGroupHome, setCreateRoomGroupHome] = useState<HomeKitHome | null>(null);
  const [editingRoomGroup, setEditingRoomGroup] = useState<{ groupId: string; groupName: string; roomIds: string[]; homeId: string } | null>(null);
  const [sidebarShareRoomGroup, setSidebarShareRoomGroup] = useState<{ groupId: string; groupName: string; homeId: string } | null>(null);
  const [sidebarDeletingRoomGroup, setSidebarDeletingRoomGroup] = useState<{ groupId: string; groupName: string } | null>(null);
  // Selected room group (shows the group's rooms in the main content area).
  // Content rendering resolves this to selectedRoomGroup — a stale/unknown id
  // simply falls back to the home view.
  const [selectedRoomGroupId, setSelectedRoomGroupId] = useState<string | null>(() => {
    if (urlCollectionId) return null;
    return searchParams.get('roomGroup');
  });
  const [expandedRoomGroups, setExpandedRoomGroups] = useState<Set<string>>(() => {
    const urlGroup = searchParams.get('roomGroup');
    return urlGroup ? new Set([urlGroup]) : new Set();
  });

  // A page of the home that is not a room. Automations is one: it sits in the
  // home's list in the left menu and in the phone's dropdown, and fills the
  // main area the way a room does. It used to be a dialog opened from the ⋯
  // menu, which put a whole section of the product behind a popup.
  //
  // Kept beside the room and room-group selection rather than folded into
  // them: those are ids of things HomeKit or the user made, this is a fixed
  // destination. It only counts while nothing more specific is selected, so
  // the many places that set a room directly do not each have to know about it.
  const [homeView, setHomeView] = useState<'automations' | null>(() =>
    automationsOffered && !urlCollectionId && searchParams.get('view') === 'automations' ? 'automations' : null);
  const automationsView = homeView === 'automations'
    && !!selectedHomeId && !selectedRoomId && !selectedRoomGroupId && !selectedCollectionId;
  // Going anywhere more specific leaves the page. Without this, picking a room
  // and then the home again would land back on Automations.
  useEffect(() => {
    if (homeView && (selectedRoomId || selectedRoomGroupId || selectedCollectionId || !selectedHomeId)) {
      setHomeView(null);
      updateUrlParams({ view: null });
    }
  }, [homeView, selectedRoomId, selectedRoomGroupId, selectedCollectionId, selectedHomeId, updateUrlParams]);
  const openAutomations = useCallback(() => {
    setSelectedRoomId(null);
    setSelectedRoomGroupId(null);
    localStorage.removeItem('homecast-selected-room');
    setHomeView('automations');
    updateUrlParams({ room: null, roomGroup: null, view: 'automations' });
  }, [updateUrlParams]);

  // Background settings dialog state
  const [backgroundSettingsOpen, setBackgroundSettingsOpen] = useState(false);
  const [backgroundSettingsTarget, setBackgroundSettingsTarget] = useState<{
    type: 'home' | 'room' | 'collection' | 'collectionGroup' | 'roomGroup';
    id: string;
    name: string;
    parentId?: string; // For collectionGroup, stores the collection ID
  } | null>(null);

  // Background settings target layout hooks (use target ID, not selected ID)
  const backgroundTargetCollectionId = backgroundSettingsTarget?.type === 'collection' ? backgroundSettingsTarget.id : null;
  const backgroundTargetGroupId = backgroundSettingsTarget?.type === 'collectionGroup' ? backgroundSettingsTarget.id : null;
  const backgroundTargetHomeId = backgroundSettingsTarget?.type === 'home' ? backgroundSettingsTarget.id : null;
  const backgroundTargetRoomId = backgroundSettingsTarget?.type === 'room' ? backgroundSettingsTarget.id : null;
  const backgroundTargetRoomGroupId = backgroundSettingsTarget?.type === 'roomGroup' ? backgroundSettingsTarget.id : null;

  const { layout: bgTargetCollectionLayout, saveLayoutForEntity: saveBgCollectionLayout } = useCollectionLayout(backgroundTargetCollectionId);
  const { layout: bgTargetGroupLayout, saveLayoutForEntity: saveBgGroupLayout } = useCollectionGroupLayout(backgroundTargetGroupId);
  const { layout: bgTargetHomeLayout, saveLayoutForEntity: saveBgHomeLayout } = useHomeLayout(backgroundTargetHomeId);
  const { layout: bgTargetRoomLayout, saveLayoutForEntity: saveBgRoomLayout } = useRoomLayout(backgroundTargetRoomId);
  const { layout: bgTargetRoomGroupLayout, saveLayoutForEntity: saveBgRoomGroupLayout } = useRoomGroupLayout(backgroundTargetRoomGroupId);

  // Layout for the currently selected room group (drives its background)
  const {
    layout: selectedRoomGroupLayout,
    layoutJson: selectedRoomGroupLayoutJson,
    loading: selectedRoomGroupLayoutLoading,
  } = useRoomGroupLayout(selectedRoomGroupId);

  // Handle collection selection
  const handleSelectCollection = useCallback((collection: Collection | null) => {
    // Only toggle expand/collapse if we're already viewing this collection's main page (not a group)
    if (collection && selectedCollectionId === collection.id && selectedCollectionGroupId === null) {
      setSidebarGroupsExpanded(prev => !prev);
      return;
    }
    setSidebarGroupsExpanded(true);
    setSelectedCollection(collection);
    setSelectedCollectionId(collection?.id ?? null);
    setSelectedCollectionGroupId(null);
    updateUrlParams({
      collection: collection?.id ?? null,
      home: null,
      room: null,
      roomGroup: null,
      enrollment: null
    });
    if (collection) {
      // Clear home/room/enrollment selection when selecting a collection
      setSelectedHomeId(null);
      setPendingHomeId(null);
      setSelectedRoomId(null);
      setSelectedRoomGroupId(null);
      setSelectedEnrollmentId(null);
      localStorage.removeItem('homecast-selected-home');
      localStorage.removeItem('homecast-selected-room');
      debouncedSaveLastView({ type: 'collection', collectionId: collection.id });
    }
  }, [updateUrlParams, selectedCollectionId, selectedCollectionGroupId, debouncedSaveLastView]);

  // Handle home selection (clear collection)
  const handleSelectHome = useCallback((homeId: string) => {
    // Only toggle expand/collapse if we're already viewing this home's main page (not a room, not a room group, not a collection)
    if (pendingHomeId === homeId && selectedRoomId === null && selectedRoomGroupId === null && selectedCollectionId === null && homeView === null) {
      setSidebarRoomsExpanded(prev => !prev);
      return;
    }
    setSidebarRoomsExpanded(true);
    setPendingHomeId(homeId);
    setSelectedHomeId(homeId);
    localStorage.setItem('homecast-selected-home', homeId);
    setSelectedRoomId(null);
    setSelectedRoomGroupId(null);
    setHomeView(null);
    localStorage.removeItem('homecast-selected-room');
    // Clear collection and enrollment
    setSelectedCollection(null);
    setSelectedCollectionId(null);
    setSelectedEnrollmentId(null);
    updateUrlParams({ collection: null, home: homeId, room: null, roomGroup: null, enrollment: null, view: null });
    debouncedSaveLastView({ type: 'home', homeId });
  }, [updateUrlParams, setSelectedHomeId, pendingHomeId, selectedRoomId, selectedRoomGroupId, selectedCollectionId, homeView, debouncedSaveLastView]);

  // Handle room selection
  const handleSelectRoom = useCallback((roomId: string | null) => {
    setSelectedRoomId(roomId);
    setSelectedRoomGroupId(null);
    if (roomId) {
      localStorage.setItem('homecast-selected-room', roomId);
      updateUrlParams({ room: roomId, roomGroup: null });
    } else {
      localStorage.removeItem('homecast-selected-room');
      updateUrlParams({ room: null, roomGroup: null });
    }
    // Only save lastView if the room actually changed — avoids unnecessary
    // UpdateSettings mutation which triggers settings_updated broadcast and
    // causes accessories to reload
    if (pendingHomeId && roomId !== selectedRoomId) {
      debouncedSaveLastView(roomId
        ? { type: 'home', homeId: pendingHomeId, roomId }
        : { type: 'home', homeId: pendingHomeId }
      );
    }
  }, [updateUrlParams, pendingHomeId, selectedRoomId, debouncedSaveLastView]);

  // Search navigation callback
  const handleSearchNavigate = useCallback((homeId: string, roomId?: string) => {
    setSearchOpen(false);
    if (homeId !== selectedHomeId) {
      handleSelectHome(homeId);
    }
    if (roomId) {
      handleSelectRoom(roomId);
    }
  }, [selectedHomeId, handleSelectHome, handleSelectRoom]);

  // Sidebar drag state - tracks which item is being dragged and its context
  const [sidebarActiveId, setSidebarActiveId] = useState<string | null>(null);
  // Track if we're dragging within a group (stores the group's entityId) or at root level (null)
  const [sidebarDragGroupContext, setSidebarDragGroupContext] = useState<string | null>(null);

  // Home and collection drag state (separate from tree drag)
  const [draggingHomeId, setDraggingHomeId] = useState<string | null>(null);
  const [draggingCollectionId, setDraggingCollectionId] = useState<string | null>(null);
  const [collectionDragActive, setCollectionDragActive] = useState(false);

  // Track active drag for showing room warning
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [activeDragRoomName, setActiveDragRoomName] = useState<string | null>(null);
  const [dragOverValid, setDragOverValid] = useState(true);
  const dragRoomBoundsRef = useRef<DOMRect | null>(null);
  const lastDragOverValidRef = useRef(true);
  // Track previous subscription scope to detect when we need to refresh stale data
  const prevSubscriptionScopeRef = useRef<{ type: string; id: string } | null>(null);

  // Track if drag is outside room bounds (only updates state when value changes)
  useEffect(() => {
    if (!activeDragId || !groupByRoom) return;

    const handlePointerMove = (e: PointerEvent | MouseEvent) => {
      const bounds = dragRoomBoundsRef.current;
      if (bounds) {
        const isOutside = e.clientY < bounds.top - 20 || e.clientY > bounds.bottom + 20;
        const newValid = !isOutside;
        // Only update state if value changed (prevents re-renders on every move)
        if (newValid !== lastDragOverValidRef.current) {
          lastDragOverValidRef.current = newValid;
          setDragOverValid(newValid);
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('mousemove', handlePointerMove);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('mousemove', handlePointerMove);
    };
  }, [activeDragId, groupByRoom]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab | undefined>();
  // A deep link inside the Homes tab: which home to open.
  const [settingsInitialHome, setSettingsInitialHome] = useState<{ homeId: string } | null>(null);

  // Open Settings to a specific tab if ?settings= is in the URL
  useEffect(() => {
    const tab = searchParams.get('settings') as SettingsTab | null;
    if (tab) {
      setSettingsInitialTab(tab);
      setSettingsOpen(true);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [launchAtLogin, setLaunchAtLogin] = useState(false);
  const [launchAtLoginSupported, setLaunchAtLoginSupported] = useState(false);

  // Fetch launch-at-login status when settings dialog opens (Mac app only)
  useEffect(() => {
    if (!settingsOpen || !isInMacApp) return;
    HomeKit.getLaunchAtLogin()
      .then(({ launchAtLogin: enabled }) => {
        setLaunchAtLogin(enabled);
        setLaunchAtLoginSupported(true);
      })
      .catch(() => setLaunchAtLoginSupported(false));
  }, [settingsOpen, isInMacApp]);
  // State for Cloud Relay prefilled home name
  const [cloudRelayPrefilledHome, setCloudRelayPrefilledHome] = useState<string | undefined>();
  // Track when user just completed cloud checkout so we can auto-open the enroll dialog
  const [cloudCheckoutJustCompleted, setCloudCheckoutJustCompleted] = useState(false);
  // State for onboarding overlay
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingInitialStep, setOnboardingInitialStep] = useState<'intent' | 'mac-setup' | 'cloud-setup' | 'shared-home'>('intent');
  const handleSwitchToCloud = useCallback(() => {
    setOnboardingInitialStep('cloud-setup');
    setShowOnboarding(true);
  }, []);
  // "An invitation", from the empty dashboard: the welcome dialog's own step
  // already lists pending invitations and shows the email to be invited at.
  const handleSetupInvitation = useCallback(() => {
    setOnboardingInitialStep('shared-home');
    setShowOnboarding(true);
  }, []);
  // State for tutorial walkthrough
  const [showTutorial, setShowTutorial] = useState(false);
  // Set when the tutorial is dismissed/completed in this session. Guards the
  // auto-open effect against the brief render window between
  // `setShowTutorial(false)` and the optimistic `tutorialCompleted: true`
  // settings update — without it, the effect re-fires with stale settings and
  // re-opens the dialog (which then resets step to 0).
  const tutorialDismissedRef = useRef(false);
  // The same guard for the welcome dialog, which never had one. Its auto-open
  // effect depends on `homesData`, a fresh object on every render, so it runs
  // on every render — including the one straight after the dialog closes, when
  // the save that marks setup complete is still in flight. It read the old
  // settings and opened the dialog again, at its first step, where it stayed:
  // skip, the X and "Get started" all had to be done twice. Found 2026-12-01
  // by the first browser test to press Skip on an account with no homes.
  const onboardingDismissedRef = useRef(false);
  // Track which setting failed to save (for showing error tooltip)
  const [settingSaveError, setSettingSaveError] = useState<string | null>(null);

  // DnD sensors for room reordering
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  // Touch-friendly sensors: long-press to drag, allows normal scrolling
  // TouchSensor uses native touch events (not mapped pointer events) — avoids
  // iOS Safari race where pointercancel fires before the delay completes.
  //
  // The hold is longer before Edit Layout is running than after, because the two
  // are different gestures wearing the same shape: the first one *enters a mode*
  // and has to be deliberate enough that resting a thumb on a tile never does it
  // by accident, while the second is just picking something up in a mode you are
  // already in, where waiting half a second each time is tedious.
  //
  // `tolerance: 5` is what keeps scrolling intact — a finger that travels has
  // chosen to scroll, and the pending lift is cancelled.
  //
  // Changing the delay while a drag runs is safe. dnd-kit builds the sensor once
  // at activation and reads `activationConstraint` from the options it captured
  // then, so the value only matters on the *next* press. What is not safe is
  // changing the sensor *classes* mid-drag, because that re-runs setup/teardown
  // and pulls the non-passive touchmove listener out from under an active drag —
  // which is exactly what swapping in an empty sensor list used to do.
  const touchSensors = useSensors(
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: editMode ? LIFT_DELAY_EDITING : LIFT_DELAY_IDLE,
        tolerance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  // Drag is always live on touch now: the long press that starts one is also how
  // Edit Layout is entered, so there is nothing to gate it behind.
  //
  // Except on a share link, where the arrangement is the owner's and nothing
  // can be picked up at all. A set chosen once for the page, never swapped
  // mid-drag — see above.
  const noSensors = useSensors();
  const activeSensors = isShare ? noSensors : isTouchDevice ? touchSensors : sensors;

  // Debug accessory state (triggered via right-click menu for admins)
  const [debugAccessory, setDebugAccessory] = useState<HomeKitAccessory | null>(null);
  const [priceHistoryTarget, setPriceHistoryTarget] = useState<PriceHistoryTarget | null>(null);
  const [historyTarget, setHistoryTarget] = useState<HistoryTarget | null>(null);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  // The home the dialog is scoped to — a right-click on another home's
  // sidebar item must open THAT home's analytics, and the title must say so.
  const [analyticsHomeId, setAnalyticsHomeId] = useState<string | null>(null);
  // Which homes record — the provider learns this and hands it back, because
  // the dialog that lists them is rendered by the same component that renders
  // the provider and so cannot consume it.
  const [recordingHomeIds, setRecordingHomeIds] = useState<string[]>([]);
  // The automation editor insets itself by 88px inside the Mac app to clear
  // the titlebar, 48px on the web. Analytics matches it, so the two
  // full-screen editors sit in the same frame.
  const isMacApp = typeof window !== 'undefined'
    && !!(window as unknown as { isHomecastMacApp?: boolean }).isHomecastMacApp;
  const analyticsNav = useAnalyticsScope();
  const { setScope: analyticsGoTo, open: analyticsArriveAt } = analyticsNav;

  // Scope → initial navigation level. Every menu passes the scope it knows
  // (accessory menus their accessory, group menus their group, room menus
  // their room) and the dialog opens already looking at the right thing.
  const openAnalyticsScoped = useCallback((scope: AnalyticsScope) => {
    setAnalyticsHomeId(scope.homeId ?? null);
    // Scopes ARE places now, so every menu maps onto one directly: an
    // accessory menu opens that accessory, a room menu that room. The old
    // model had no accessory level at all and had to fake one by assembling
    // a Custom view of its characteristics.
    // Arriving, not stepping: this place is where Back stops, and the window
    // is asked about as of now (or is the range the popup was showing).
    const window = scope.rangeMs ? { rangeMs: scope.rangeMs } : undefined;
    if (scope.level === 'accessory') {
      analyticsArriveAt({ level: 'accessory', accessoryId: scope.accessory.id }, window);
    } else if (scope.level === 'group') {
      analyticsArriveAt({ level: 'group', groupId: scope.groupId }, window);
    } else if (scope.level === 'category') {
      analyticsArriveAt(scope.room ? { level: 'room', room: scope.room } : { level: 'home' }, window);
    } else {
      analyticsArriveAt({ level: 'home' }, window);
    }
    setAnalyticsOpen(true);
  }, [analyticsArriveAt]);
  const [debugHome, setDebugHome] = useState<{ type: 'home' | 'room' | 'collection'; data: any } | null>(null);
  const [debugCopied, setDebugCopied] = useState(false);

  // Admin panel state - derived from URL
  const isAdminRoute = location.pathname.startsWith('/portal/admin');
  const adminSubPath = isAdminRoute ? location.pathname.replace('/portal/admin', '') || '/' : '/';
  const [adminSidebarOpen, setAdminSidebarOpen] = useState(false);
  // The admin panel is a near-full-screen dialog with a menu of its own, so its
  // edge swipe is scoped to the dialog: measured from the dialog's left edge
  // (24px in from the window), and deaf to touches outside it.
  const adminDialogRef = useRef<HTMLDivElement>(null);

  // Get auth token from localStorage for WebSocket connection
  const authToken = localStorage.getItem('homecast-token');

  // Subscribe to real-time accessory updates via WebSocket
  const { isConnected: isWebSocketConnected, serverInfo } = useAccessoryUpdates(authToken, selectedHomeId);

  // Subscribe to real-time updates based on current view
  // - Specific room selected: subscribe to that room only
  // - Home view (no room): subscribe to entire home
  // Active relay does NOT subscribe - it's the source of events
  // Standby relay-capable devices DO subscribe (they're consumers like browsers)
  useEffect(() => {
    if (isActiveRelay || !selectedHomeId || !isWebSocketConnected) {
      return;
    }

    const scope = selectedRoomId
      ? { type: 'room' as const, id: selectedRoomId }
      : { type: 'home' as const, id: selectedHomeId };

    // When widening scope (room → home) or switching rooms, we missed updates
    // for accessories outside the previous room — refetch to get fresh values
    const prev = prevSubscriptionScopeRef.current;
    if (prev?.type === 'room' && (scope.type === 'home' || scope.id !== prev.id)) {
      // Only the home being viewed can have gone stale here — the missed
      // updates are for accessories outside the previous room, in this home.
      // The prefix form dropped every home's entry and kicked off a full
      // N-home refetch wave on something as ordinary as changing rooms.
      if (selectedHomeId) invalidateAccessoriesForHome(selectedHomeId);
    }
    prevSubscriptionScopeRef.current = scope;

    serverConnection.subscribeToScopes([scope]);

    return () => {
      serverConnection.unsubscribeFromScopes([scope]);
    };
  }, [selectedHomeId, selectedRoomId, isWebSocketConnected, isActiveRelay]);

  // Sessions query (no polling - manual refresh or WebSocket updates)
  const { data: sessionsData, loading: sessionsLoading, refetch: refetchSessions } = useQuery<GetSessionsResponse>(
    GET_SESSIONS,
    { skip: !isAuthenticated, fetchPolicy: 'cache-first', nextFetchPolicy: 'cache-first' }
  );

  // Memoize sessions - Apollo returns stable references when data hasn't changed
  const sessions: Session[] = useMemo(() => {
    return sessionsData?.sessions || [];
  }, [sessionsData?.sessions]);
  // All returned sessions are active - filter to device sessions only (Mac app relays)
  const deviceSessions = sessions.filter((s) => s.sessionType === 'device');
  const hasDeviceSession = deviceSessions.length > 0;
  // In Mac app mode with relay connected, we ARE the device - can proceed with queries
  // In Community mode, all clients have device access (WS routes to local HomeKit)
  const hasDeviceAccess = isCommunity || hasDeviceSession || (isInMacApp && isRelayEnabled() && serverConnected);

  // Debug: log hasDeviceAccess changes
  useEffect(() => {
    if (import.meta.env.DEV) console.log('[Dashboard] hasDeviceAccess:', hasDeviceAccess, '(hasDeviceSession:', hasDeviceSession, ', isInMacApp:', isInMacApp, ', serverConnected:', serverConnected, ')');
  }, [hasDeviceAccess, hasDeviceSession, isInMacApp, serverConnected]);

  // Refetch sessions when relay connects/disconnects so hasDeviceAccess updates immediately.
  // Also poll sessions when no device is connected — the reconnect broadcast only reaches
  // web clients on the same Cloud Run instance as the relay, so cross-instance reconnects
  // need polling to detect.
  const refetchSessionsRef = useRef(refetchSessions);
  refetchSessionsRef.current = refetchSessions;
  useEffect(() => {
    const unsubscribe = serverConnection.subscribeToBroadcasts((message) => {
      if (message.type === 'relay_status_update') {
        if (import.meta.env.DEV) console.log('[Dashboard] Relay status update, refetching sessions');
        refetchSessionsRef.current();
      }
    });
    return unsubscribe;
  }, []);

  // Poll sessions every 10s while no device is connected (pause when tab is hidden)
  useEffect(() => {
    if (hasDeviceAccess) return;

    let intervalId: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (intervalId) return;
      refetchSessionsRef.current();
      intervalId = setInterval(() => {
        refetchSessionsRef.current();
      }, 10000);
    };

    const stopPolling = () => {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        startPolling();
      } else {
        stopPolling();
      }
    };

    if (document.visibilityState === 'visible') {
      startPolling();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [hasDeviceAccess]);

  // Connection debug info (lazy query - only fetched when debug menu opens)
  const [fetchDebugInfo, { data: debugInfoData, loading: debugInfoLoading }] = useLazyQuery<GetConnectionDebugInfoResponse>(
    GET_CONNECTION_DEBUG_INFO,
    { fetchPolicy: 'network-only' }
  );

  // User settings query
  const { data: settingsData, loading: settingsLoading, refetch: refetchSettings } = useQuery<GetSettingsResponse>(
    GET_SETTINGS,
    { skip: !isAuthenticated, fetchPolicy: 'cache-first', nextFetchPolicy: 'cache-first' }
  );

  // Account info query (plan, limits)
  const { data: accountData, refetch: refetchAccount } = useQuery<GetAccountResponse>(
    GET_ACCOUNT,
    { skip: !isAuthenticated, fetchPolicy: 'cache-and-network' }
  );
  const accountType = accountData?.account?.accountType || user?.accountType || 'free';

  /**
   * A waitlisted account is activated by somebody else, somewhere else — so the
   * app has to notice on its own. `cache-and-network` only refetches when the
   * query mounts, and in the native shell the WebView is never remounted, which
   * is why the only way through used to be signing out and back in.
   */
  const [checkingActivation, setCheckingActivation] = useState(false);
  useEffect(() => {
    if (!isAuthenticated) return;
    const recheck = () => { if (document.visibilityState === 'visible') void refetchAccount(); };
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('focus', recheck);
    return () => {
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('focus', recheck);
    };
  }, [isAuthenticated, refetchAccount]);
  const accessoryLimit = accountData?.account?.accessoryLimit ?? (accountType === 'free' ? 10 : null);
  const showAdsenseBanner = !!(accountData?.account?.adsenseAdsEnabled) && !(window as any).isHomecastApp;
  const showSmartDeals = !!(accountData?.account?.smartDealsEnabled);
  const hasSubscription = !!(accountData?.account?.hasSubscription);
  const cloudSignupsAvailable = accountData?.account?.cloudSignupsAvailable ?? true;
  const dealsEffectivelyEnabled = showSmartDeals && (() => {
    if (accountType === 'free') return true;
    if (!settingsData?.settings?.data) return true;
    try { return JSON.parse(settingsData.settings.data).smartDealsEnabled !== false; }
    catch { return true; }
  })();

  // Cloud enrollments (for sidebar pending entries). The cloud relay comes
  // with the paid plan, so only a paying account can have any.
  const { data: enrollmentsData, startPolling: startEnrollmentPolling, stopPolling: stopEnrollmentPolling } = useQuery<MyCloudManagedEnrollmentsResponse>(
    GET_MY_ENROLLMENTS,
    { skip: !isPaidPlan(accountType), fetchPolicy: 'cache-and-network' }
  );
  // Whose relay is it, when the server cannot say — see lib/cloud-relay-homes.
  const accountHasCloudRelayHome = hasCloudRelayHome(enrollmentsData?.myCloudManagedEnrollments);
  const pendingEnrollments = useMemo(() => {
    const all = enrollmentsData?.myCloudManagedEnrollments || [];
    return all.filter(e => e.status !== 'active' && e.status !== 'cancelled');
  }, [enrollmentsData]);

  // Auto-poll enrollments while pending (so tracker card auto-updates on status change)
  useEffect(() => {
    if (pendingEnrollments.length > 0) {
      startEnrollmentPolling(15000);
    } else {
      stopEnrollmentPolling();
    }
  }, [pendingEnrollments.length, startEnrollmentPolling, stopEnrollmentPolling]);

  // Server version
  const { data: versionData } = useQuery<{ version: string }>(GET_VERSION, { fetchPolicy: 'cache-first' });
  const serverVersion = versionData?.version;

  // Production versions (for staging sync indicator)
  const [prodVersions, setProdVersions] = useState<{ server?: string; web?: string }>({});
  const [prodFetched, setProdFetched] = useState(false);
  useEffect(() => {
    if (!config.isStaging) return;
    Promise.allSettled([
      fetch('https://api.homecast.cloud/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: '{ version }' }),
      }).then(r => r.json()).then(d => d?.data?.version as string | undefined),
      fetch('https://homecast.cloud/version.json')
        .then(r => r.json()).then(d => d?.version as string | undefined),
    ]).then(([srv, web]) => {
      setProdVersions({
        server: srv.status === 'fulfilled' ? srv.value : undefined,
        web: web.status === 'fulfilled' ? web.value : undefined,
      });
      setProdFetched(true);
    });
  }, []);

  // Billing mutations
  const [createCheckoutMutation] = useMutation<CreateCheckoutSessionResponse>(CREATE_CHECKOUT_SESSION);
  const [createPortalMutation] = useMutation<CreatePortalSessionResponse>(CREATE_PORTAL_SESSION);
  // In native builds, web prices must NEVER be shown — wait for StoreKit
  // to return live IAP prices. Show a "—" placeholder until then. On the
  // browser we use the web price for this visitor's currency.
  const livePricing = usePricing();
  const PLACEHOLDER_PRICE = { amount: 0, symbol: '', formatted: '—' };
  const pricing = livePricing ?? (
    isNativePurchaseAvailable()
      ? { standard: PLACEHOLDER_PRICE }
      : getPricing()
  );

  // Onboarding check is below, after homes data is declared

  // Accessory selection dialog state
  const [accessorySelectionOpen, setAccessorySelectionOpen] = useState(false);
  const [allUnfilteredAccessories, setAllUnfilteredAccessories] = useState<HomeKitAccessory[]>([]);

  // Handle checkout return from billing provider
  useEffect(() => {
    const checkoutStatus = searchParams.get('checkout');
    const checkoutType = searchParams.get('type');
    if (checkoutStatus === 'success') {
      // There is one plan, so what matters on the way back is why they bought
      // it: to add a home to the cloud relay, or not. This tab remembers. A
      // server from before the plans merged says so in `type` instead.
      const intent = takeCheckoutIntent();
      const addCloudHome = intent === 'cloud-home' || checkoutType === 'cloud' || checkoutType === 'cloud_managed';

      // Poll account status — Stripe webhook may not have processed yet
      let attempts = 0;
      const poll = setInterval(async () => {
        attempts++;
        const result = await refetchAccount?.();
        if (isPaidPlan(result?.data?.account?.accountType)) {
          clearInterval(poll);
          if (addCloudHome) {
            toast.success("You're on Standard. Add your home to the cloud relay.");
            setCloudCheckoutJustCompleted(true);
            setSettingsInitialTab('homes');
            setSettingsOpen(true);
          } else {
            toast.success('Upgrade successful! You now have unlimited accessories.');
          }
        } else if (attempts >= 10) {
          clearInterval(poll);
          toast.success('Payment received! Your plan will update shortly.');
        }
      }, 2000);
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        next.delete('checkout');
        next.delete('type');
        return next;
      });
    } else if (checkoutStatus === 'cancelled') {
      clearCheckoutIntent();
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        next.delete('checkout');
        next.delete('type');
        return next;
      });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- run once on mount

  // Collections query (for "apply to all" background feature)
  const { data: allCollectionsData, refetch: refetchAllCollections } = useQuery<GetCollectionsResponse>(
    GET_COLLECTIONS,
    { skip: !isAuthenticated, fetchPolicy: 'cache-first' }
  );
  const allCollections = tutorialDemoActive ? DEMO_COLLECTIONS : (allCollectionsData?.collections || []);

  // Update settings when loaded from backend
  useEffect(() => {
    if (settingsData?.settings?.data) {
      try {
        const parsed: UserSettingsData = JSON.parse(settingsData.settings.data);
        // Read per-device display settings (falls back to legacy flat fields for migration)
        const display = getDeviceSettings(parsed, getDeviceId());
        if (typeof display.compactMode === 'boolean') setCompactModeRaw(display.compactMode);
        if (display.tabBarMode !== undefined) setTabBarMode(normalizeTabBarMode(display.tabBarMode));
        if (typeof display.hideInfoDevices === 'boolean') setHideInfoDevices(display.hideInfoDevices);
        if (typeof display.hideAccessoryCounts === 'boolean') setHideAccessoryCounts(display.hideAccessoryCounts);
        // Layout picker hidden — always masonry for now (may reintroduce later)
        // if (display.layoutMode === 'grid' || display.layoutMode === 'masonry') setLayoutMode(display.layoutMode);
        if (typeof display.groupByRoom === 'boolean') setGroupByRoom(display.groupByRoom);
        // Handle iconStyle with migration from old values
        if (display.iconStyle === 'standard' || display.iconStyle === 'colourful') {
          setIconStyle(display.iconStyle);
        } else if ((display.iconStyle as string) === 'colored' || (display.iconStyle as string) === 'basic') {
          // Migrate old 'colored' or 'basic' to new 'standard' (colored icons only)
          setIconStyle('standard');
        }
        if (display.fontSize === 'small' || display.fontSize === 'medium' || display.fontSize === 'large') {
          setFontSize(display.fontSize);
        }
        if (typeof display.autoBackgrounds === 'boolean') setAutoBackgrounds(display.autoBackgrounds);
        if (typeof display.fullWidth === 'boolean') setFullWidth(display.fullWidth);
        if (typeof display.showHomeStatus === 'boolean') setShowHomeStatus(display.showHomeStatus);
        // Global settings (shared across all devices)
        if (Array.isArray(parsed.homeOrder)) setHomeOrder(parsed.homeOrder);
        if (parsed.roomOrderByHome && typeof parsed.roomOrderByHome === 'object') setRoomOrderByHome(parsed.roomOrderByHome);
        if (typeof parsed.developerMode === 'boolean') setDeveloperMode(parsed.developerMode);
        // The request log is a developer tool, but its switch is per device
        // (localStorage) and outlives the setting that offered it. Close it
        // here, once the real value is known — not off `developerMode`'s
        // initial `false`, which would shut it before every launch it exists
        // to capture.
        if (parsed.developerMode !== true) setRequestPanelEnabled(false);
        if (typeof parsed.sendActivityLogs === 'boolean') setSendActivityLogs(parsed.sendActivityLogs);

        // Load unified item order (or migrate from legacy deviceOrder/groupOrder)
        if (parsed.itemOrder && typeof parsed.itemOrder === 'object') {
          setItemOrder(parsed.itemOrder);
        } else if (parsed.deviceOrder || parsed.groupOrder) {
          // Migration: merge legacy deviceOrder and groupOrder into itemOrder
          const migratedOrder: Record<string, Record<string, string[]>> = {};
          const deviceOrd = parsed.deviceOrder || {};
          const groupOrd = parsed.groupOrder || {};
          const allHomeIds = new Set([...Object.keys(deviceOrd), ...Object.keys(groupOrd)]);
          for (const homeId of allHomeIds) {
            migratedOrder[homeId] = {};
            const allContextIds = new Set([
              ...Object.keys(deviceOrd[homeId] || {}),
              ...Object.keys(groupOrd[homeId] || {}),
            ]);
            for (const contextId of allContextIds) {
              const groups = (groupOrd[homeId]?.[contextId] || []).map((id: string) => `group-${id}`);
              const devices = deviceOrd[homeId]?.[contextId] || [];
              migratedOrder[homeId][contextId] = [...groups, ...devices];
            }
          }
          setItemOrder(migratedOrder);
        }
        // Load consolidated visibility settings
        if (parsed.visibility && typeof parsed.visibility === 'object') {
          setVisibility({
            ui: {
              hiddenHomes: parsed.visibility.ui?.hiddenHomes || [],
              hiddenRooms: parsed.visibility.ui?.hiddenRooms || {},
              hiddenGroups: parsed.visibility.ui?.hiddenGroups || {},
              hiddenDevices: parsed.visibility.ui?.hiddenDevices || {},
            },
          });
        }
        // Load collection item order
        if (parsed.collectionItemOrder && typeof parsed.collectionItemOrder === 'object') {
          setCollectionItemOrder(parsed.collectionItemOrder);
        }
        // Load pinned tabs (per-device)
        if (Array.isArray(display.pinnedTabs)) {
          setPinnedTabs(display.pinnedTabs);
        }
        // Restore last viewed navigation state (per-device, one-shot, skipped if URL params present)
        if (!lastViewRestoredRef.current && display.lastView) {
          lastViewRestoredRef.current = true;
          if (!hadUrlParamsRef.current) {
            const lv = display.lastView;
            if (lv.type === 'home' && lv.homeId) {
              setSelectedHomeId(lv.homeId);
              setPendingHomeId(lv.homeId);
              localStorage.setItem('homecast-selected-home', lv.homeId);
              if (lv.roomId) {
                setSelectedRoomId(lv.roomId);
                localStorage.setItem('homecast-selected-room', lv.roomId);
              }
            } else if (lv.type === 'collection' && lv.collectionId) {
              setSelectedCollectionId(lv.collectionId);
              setSelectedHomeId(null);
              setPendingHomeId(null);
              if (lv.collectionGroupId) {
                setSelectedCollectionGroupId(lv.collectionGroupId);
              }
            }
          }
          setLastView(display.lastView);
        }
      } catch {
        // Invalid JSON, keep defaults
      }
    }
  }, [settingsData]);

  // Sync accessory limit and selection to relay local-handler (only when active relay)
  useEffect(() => {
    if (!isActiveRelay) return;
    setRelayAccessoryLimit(accessoryLimit);
  }, [accessoryLimit, isActiveRelay]);

  useEffect(() => {
    if (!isActiveRelay) return;
    if (settingsData?.settings?.data) {
      try {
        const parsed = JSON.parse(settingsData.settings.data);
        if (Array.isArray(parsed.includedAccessoryIds)) {
          setRelayAllowedIds(parsed.includedAccessoryIds);
        }
      } catch { /* ignore */ }
    }
  }, [settingsData, isActiveRelay]);

  // Settings mutation
  const [updateSettingsMutation] = useMutation<UpdateSettingsResponse>(UPDATE_SETTINGS, {
    update(cache, { data }) {
      if (data?.updateSettings?.success && data.updateSettings.settings) {
        cache.writeQuery<GetSettingsResponse>({
          query: GET_SETTINGS,
          data: { settings: data.updateSettings.settings },
        });
      }
    },
  });

  // Pending invitations
  const { data: pendingInvitationsData, refetch: refetchPendingInvitations } = useQuery<GetPendingInvitationsResponse>(GET_PENDING_INVITATIONS, { pollInterval: 30000 });
  const [acceptInvitationMutation] = useMutation<AcceptHomeInvitationResponse>(ACCEPT_HOME_INVITATION);
  const [rejectInvitationMutation] = useMutation<RejectHomeInvitationResponse>(REJECT_HOME_INVITATION);
  const [dismissHomeMutation] = useMutation(DISMISS_HOME);
  const [executeSceneMutation] = useMutation(EXECUTE_SCENE);
  const pendingInvitations = pendingInvitationsData?.pendingInvitations ?? [];
  const [pendingInvitationsOpen, setPendingInvitationsOpen] = useState(false);

  // Auto-open/close invitations modal based on pending invitations
  useEffect(() => {
    if (pendingInvitations.length > 0) {
      setPendingInvitationsOpen(true);
    } else {
      setPendingInvitationsOpen(false);
    }
  }, [pendingInvitations.length]);

  // Get included IDs from settings (for free plan filtering)
  // Declared here (before saveSettings) to avoid TDZ in useCallback dependency array
  const includedAccessoryIds = useMemo(() => {
    if (settingsData?.settings?.data) {
      try {
        const parsed = JSON.parse(settingsData.settings.data);
        if (Array.isArray(parsed.includedAccessoryIds)) return parsed.includedAccessoryIds as string[];
      } catch { /* ignore */ }
    }
    return [] as string[];
  }, [settingsData]);

  const includedServiceGroupIds = useMemo(() => {
    if (settingsData?.settings?.data) {
      try {
        const parsed = JSON.parse(settingsData.settings.data);
        if (Array.isArray(parsed.includedServiceGroupIds)) return parsed.includedServiceGroupIds as string[];
      } catch { /* ignore */ }
    }
    return [] as string[];
  }, [settingsData]);

  // Save settings helper - serializes current state + updates to JSON blob
  // Per-device display settings are nested under devices[deviceId], global settings at top level
  // Returns true on success, false on failure (shows error tooltip or toast)
  const saveSettings = useCallback(async (updates: Partial<UserSettingsData>, settingName: string, useToast = false): Promise<boolean> => {
    const deviceId = getDeviceId();

    // Start from the full server blob to preserve other devices' settings
    let fullBlob: UserSettingsData = {};
    if (settingsData?.settings?.data) {
      try { fullBlob = JSON.parse(settingsData.settings.data); } catch { /* ignore */ }
    }

    // Split updates into device-specific vs global
    const deviceUpdates: Record<string, unknown> = {};
    const globalUpdates: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(updates)) {
      if ((DEVICE_SETTING_KEYS as readonly string[]).includes(key)) {
        deviceUpdates[key] = value;
      } else {
        globalUpdates[key] = value;
      }
    }

    // Current device display state
    const currentDeviceSettings = {
      compactMode, tabBarMode, hideInfoDevices, hideAccessoryCounts, layoutMode,
      groupByRoom, iconStyle, fontSize, autoBackgrounds,
      fullWidth, showHomeStatus, pinnedTabs, lastView,
    };

    // Current global state
    const currentGlobalSettings = {
      homeOrder, roomOrderByHome, itemOrder, collectionItemOrder,
      visibility, includedAccessoryIds, includedServiceGroupIds, developerMode, sendActivityLogs,
    };

    // Merge: global at top level, device settings nested under devices[deviceId].
    // Spread fullBlob first so top-level keys Dashboard doesn't track
    // (tutorialCompleted, onboarding, smartDealsEnabled, etc.) survive the save.
    const merged: UserSettingsData = {
      ...fullBlob,
      ...currentGlobalSettings,
      ...globalUpdates,
      devices: {
        ...(fullBlob.devices || {}),
        [deviceId]: { ...currentDeviceSettings, ...deviceUpdates },
      },
    };

    try {
      const mergedJson = JSON.stringify(merged);
      await updateSettingsMutation({
        variables: { data: mergedJson },
        optimisticResponse: {
          updateSettings: {
            __typename: 'UpdateSettingsResult',
            success: true,
            settings: { __typename: 'UserSettings', data: mergedJson },
          },
        },
      });
      return true;
    } catch (error) {
      console.error('Failed to save settings:', error);
      if (useToast) {
        toast.error('Failed to save');
      } else {
        setSettingSaveError(settingName);
        setTimeout(() => setSettingSaveError(null), 3000);
      }
      return false;
    }
  }, [compactMode, tabBarMode, hideInfoDevices, hideAccessoryCounts, layoutMode, groupByRoom, iconStyle, fontSize, autoBackgrounds, fullWidth, showHomeStatus, homeOrder, roomOrderByHome, itemOrder, collectionItemOrder, pinnedTabs, visibility, includedAccessoryIds, includedServiceGroupIds, developerMode, sendActivityLogs, lastView, settingsData, updateSettingsMutation]);

  // Keep saveSettingsRef in sync so debouncedSaveLastView (defined early) can call it
  saveSettingsRef.current = saveSettings;

  // === Pin to tab bar helpers ===
  // Keyed through pinKey rather than (type, id): action ids are a closed union,
  // not UUIDs, so the same action pinned in two homes used to collide.
  const isTabPinned = useCallback((target: PinTarget) => {
    const key = pinKey(target);
    return pinnedTabs.some(t => pinKey(t) === key);
  }, [pinnedTabs]);

  const handlePinTab = useCallback((tab: PinnedTab) => {
    if (pinnedTabs.length >= MAX_PINNED_TABS) return;
    if (isTabPinned(tab)) return;
    const newPins = [...pinnedTabs, tab];
    setPinnedTabs(newPins);
    saveSettings({ pinnedTabs: newPins }, 'pinnedTabs');
  }, [pinnedTabs, isTabPinned, saveSettings]);

  const handleUnpinTab = useCallback((target: PinTarget) => {
    const key = pinKey(target);
    const newPins = pinnedTabs.filter(t => pinKey(t) !== key);
    setPinnedTabs(newPins);
    saveSettings({ pinnedTabs: newPins }, 'pinnedTabs');
  }, [pinnedTabs, saveSettings]);

  /**
   * Pin or unpin in one call — what every menu item actually wants, and what
   * collapses the `isTabPinned(...) ? unpin(...) : pin({...})` ternary that was
   * repeated at all eight pin sites.
   */
  const togglePinTab = useCallback((tab: PinnedTab) => {
    if (isTabPinned(tab)) handleUnpinTab(tab);
    else handlePinTab(tab);
  }, [isTabPinned, handleUnpinTab, handlePinTab]);

  /**
   * Both of a pin's overrides, written together.
   *
   * One call rather than one per field: this rewrites the whole `pinnedTabs`
   * blob from `pinnedTabs`, so two calls in a row would each start from the
   * same snapshot and the second would drop the first's change.
   */
  const handleUpdateTabOverrides = useCallback((
    target: PinTarget,
    next: { customName?: string; customIcon?: string },
  ) => {
    const key = pinKey(target);
    const newPins = pinnedTabs.map(t => pinKey(t) === key
      ? { ...t, customName: next.customName, customIcon: next.customIcon }
      : t);
    setPinnedTabs(newPins);
    saveSettings({ pinnedTabs: newPins }, 'pinnedTabs');
  }, [pinnedTabs, saveSettings]);

  const pinnedTabsActions = useMemo<PinnedTabsActions>(() => ({
    // Pinning is a phone affordance; the desktop sidebar is its own navigation.
    // And an account's: a share link has no tab bar to pin to.
    enabled: isPhone && !isShare,
    isPinned: isTabPinned,
    isFull: pinnedTabs.length >= MAX_PINNED_TABS,
    toggle: togglePinTab,
  }), [isPhone, isTabPinned, pinnedTabs.length, togglePinTab]);

  const handleReorderTabs = useCallback((reordered: PinnedTab[]) => {
    setPinnedTabs(reordered);
    saveSettings({ pinnedTabs: reordered }, 'pinnedTabs');
  }, [saveSettings]);

  // === UI Visibility check functions ===

  /**
   * Which surface an accessory's Hide action speaks for.
   *
   * A tile hidden from the home view stays in the room you go into to find it,
   * and vice versa — see lib/accessory-visibility.ts. There is nothing to
   * choose between: the surface is wherever the tile is being rendered, and a
   * room-group view is a slice of the home view, not a room's own.
   */
  const accessorySurface: AccessorySurface = selectedRoomId ? 'room' : 'home';

  /** The room layout a context id resolves to, or null. */
  const readRoomLayout = useCallback((contextId: string): RoomLayoutData | null => {
    if (!contextId || contextId === 'all') return null;
    try {
      const cached = apolloClient.readQuery<GetStoredEntityLayoutResponse>({
        query: GET_STORED_ENTITY_LAYOUT,
        variables: { entityType: 'room', entityId: contextId },
      });
      if (cached?.storedEntityLayout?.layoutJson) {
        return JSON.parse(cached.storedEntityLayout.layoutJson) as RoomLayoutData;
      }
    } catch {
      // No cached layout
    }
    return null;
  }, [apolloClient]);

  // When showHiddenItems is true, this returns false so hidden items are shown
  const isDeviceHidden = useCallback((homeId: string, contextId: string, accessoryId: string, surface: AccessorySurface): boolean => {
    if (showHiddenItems) return false;
    // Read from cache for the specific room (works in both home view and room view)
    return isAccessoryHiddenOn(readRoomLayout(contextId)?.visibility, accessoryId, surface);
  }, [showHiddenItems, readRoomLayout]);

  // Returns actual hidden state regardless of showHiddenItems (for badge display)
  const isDeviceActuallyHidden = useCallback((homeId: string, contextId: string, accessoryId: string, surface: AccessorySurface): boolean => {
    return isAccessoryHiddenOn(readRoomLayout(contextId)?.visibility, accessoryId, surface);
  }, [readRoomLayout]);

  /**
   * Is this room hidden — the stored state, whether or not hidden things are
   * currently on screen.
   *
   * Distinct from `isRoomHidden` below, and the distinction is load-bearing.
   * That one answers "filter this out right now", which is false while hidden
   * items are being shown; anything that needs to *say* a room is hidden — the
   * heading's dimming, its Hidden pill, its Unhide button, and sorting it last —
   * needs this instead. Asking the filter gave every room a Hide button and left
   * a hidden room sitting at the top, because the moment Edit Layout revealed it
   * the filter stopped calling it hidden.
   */
  const isRoomHiddenState = useCallback((homeId: string, roomId: string, surface: RoomSurface): boolean => {
    if (homeId !== selectedHomeId) return false;
    return isRoomHiddenOn(homeLayout?.visibility, roomId, surface);
  }, [selectedHomeId, homeLayout]);

  /**
   * Hidden from at least one surface. Only the room's own dropdown asks this —
   * it is reached from inside a room, so it belongs to neither surface and acts
   * on both.
   */
  const isRoomHiddenSomewhere = useCallback((homeId: string, roomId: string): boolean => {
    if (homeId !== selectedHomeId) return false;
    return isRoomHiddenAnywhere(homeLayout?.visibility, roomId);
  }, [selectedHomeId, homeLayout]);

  /** Should this room be filtered out of that surface as it stands? */
  const isRoomHidden = useCallback((homeId: string, roomId: string, surface: RoomSurface): boolean => {
    if (homeId !== selectedHomeId) return false;
    return shouldFilterRoomOut(hiddenRoomsFor(homeLayout?.visibility, surface), roomId, showHiddenItems);
  }, [selectedHomeId, homeLayout, showHiddenItems]);

  const isHomeHidden = useCallback((homeId: string): boolean => {
    if (showHiddenItems) return false;
    return visibility.ui.hiddenHomes.includes(homeId);
  }, [visibility, showHiddenItems]);

  const isGroupHidden = useCallback((homeId: string, groupId: string, contextId?: string): boolean => {
    if (showHiddenItems) return false;
    // Check room entity layout (StoredEntity) for hidden groups
    // Read from Apollo cache using contextId (roomId) to work in home view
    if (contextId && contextId !== 'all') {
      try {
        const cached = apolloClient.readQuery<GetStoredEntityLayoutResponse>({
          query: GET_STORED_ENTITY_LAYOUT,
          variables: { entityType: 'room', entityId: contextId },
        });
        if (cached?.storedEntityLayout?.layoutJson) {
          const layout: RoomLayoutData = JSON.parse(cached.storedEntityLayout.layoutJson);
          return layout?.visibility?.hiddenGroups?.includes(groupId) ?? false;
        }
      } catch {
        // No cached layout
      }
    }
    return false;
  }, [showHiddenItems, apolloClient]);

  // Returns actual hidden state for groups regardless of showHiddenItems (for badge display)
  const isGroupActuallyHidden = useCallback((homeId: string, groupId: string, contextId?: string): boolean => {
    // Check room entity layout (StoredEntity) for hidden groups
    // Read from Apollo cache using contextId (roomId) to work in home view
    if (contextId && contextId !== 'all') {
      try {
        const cached = apolloClient.readQuery<GetStoredEntityLayoutResponse>({
          query: GET_STORED_ENTITY_LAYOUT,
          variables: { entityType: 'room', entityId: contextId },
        });
        if (cached?.storedEntityLayout?.layoutJson) {
          const layout: RoomLayoutData = JSON.parse(cached.storedEntityLayout.layoutJson);
          return layout?.visibility?.hiddenGroups?.includes(groupId) ?? false;
        }
      } catch {
        // No cached layout
      }
    }
    return false;
  }, [apolloClient]);

  /**
   * Hide or reveal a room on one surface, or on both.
   *
   * Split out of `toggleVisibility` because it never shared anything with it:
   * the `room` case read and wrote the home's StoredEntity layout and returned
   * before touching the `ui` blob the other cases live in. Now that each call
   * site has to say *which* surface it speaks for, keeping it in there would
   * mean threading a room-only argument through home, group and device too.
   */
  const toggleRoomVisibility = useCallback((
    homeId: string,
    roomId: string,
    surfaces: readonly RoomSurface[],
  ) => {
    if (homeId !== selectedHomeId) return;
    updateHomeLayout(prev => ({
      ...prev,
      visibility: {
        ...prev?.visibility,
        ...toggleRoomHidden(prev?.visibility, roomId, surfaces),
      },
    })).catch(err => console.error('Failed to save room visibility to entity layout:', err));
  }, [selectedHomeId, updateHomeLayout]);

  /**
   * Widget sizes — how many grid cells a tile takes. See lib/widget-sizes.ts.
   *
   * Two pieces of state, and they are different kinds of thing:
   *
   * - the **stored** size is the user's choice, in the home's layout;
   * - the **capability** is what the widget says it can currently do, reported
   *   up from the widget itself because only it knows (a camera derives it from
   *   the shape of the snapshot that came back).
   *
   * Capabilities live in React state rather than the layout because they are
   * observations, not preferences: they must not be persisted, and they change
   * on their own when a first snapshot lands.
   */
  const [widgetCapabilities, setWidgetCapabilities] = useState<Record<string, WidgetSizeCapability>>({});

  /**
   * The measured height of an ordinary tile in the device grid, which is what
   * lets a Large tile be exactly two of them plus the gap. Only armed once
   * something in the grid is actually sized — see `useGridRowUnit`.
   */
  const anyWidgetSized = Object.values(homeLayout?.widgetSizes ?? {}).some(size => size && size !== 'regular');
  const [deviceGridRef, deviceGridRowUnit] = useGridRowUnit(anyWidgetSized);

  const reportWidgetCapability = useCallback((key: string, capability: WidgetSizeCapability) => {
    setWidgetCapabilities(prev => {
      const before = prev[key];
      // Bail on an unchanged answer. A widget reports on every snapshot, and
      // setting state to an equal-but-new object here would re-render the whole
      // grid every few seconds per camera.
      if (before && !!before.large === !!capability.large && !!before.tall === !!capability.tall) return prev;
      return { ...prev, [key]: capability };
    });
  }, []);

  const setWidgetSize = useCallback((key: string, size: WidgetSize) => {
    updateHomeLayout(prev => ({
      ...prev,
      widgetSizes: withWidgetSize(prev?.widgetSizes, key, size),
    })).catch(err => console.error('Failed to save widget size to entity layout:', err));
  }, [updateHomeLayout]);

  /**
   * Everything one tile needs to render at its size and offer the control.
   *
   * Returns `undefined` for a widget with no capability — the overwhelmingly
   * common case — so the props are absent rather than present-and-empty, and
   * every tile that has never been resized takes exactly the path it took
   * before this existed.
   */
  const widgetSizeProps = useCallback((key: string) => {
    const capability = widgetCapabilities[key];
    const size = resolveWidgetSize(homeLayout?.widgetSizes, key, capability);
    if (!offersWidgetSizeChoice(capability) && size === 'regular') return undefined;
    return {
      size,
      sizeOptions: availableWidgetSizes(capability),
      onSizeChange: (next: WidgetSize) => setWidgetSize(key, next),
    };
  }, [widgetCapabilities, homeLayout?.widgetSizes, setWidgetSize]);

  /**
   * Hide or reveal an accessory on one surface, or on both.
   *
   * Split out of `toggleVisibility` for the same reason the room case was: it
   * read and wrote the room's StoredEntity layout and returned before touching
   * the `ui` blob the other cases live in, so now that each call site has to
   * say which surface it speaks for, keeping it in there would mean threading
   * an accessory-only argument through home and group too.
   */
  const toggleAccessoryVisibility = useCallback((
    accessoryId: string,
    contextId: string,
    surfaces: readonly AccessorySurface[],
  ) => {
    if (!accessoryId || !contextId) return;
    // Accessory visibility is stored in the room entity layout (StoredEntity).
    const current = readRoomLayout(contextId);
    const newLayout: RoomLayoutData = {
      ...current,
      visibility: {
        ...current?.visibility,
        ...toggleAccessoryHidden(current?.visibility, accessoryId, surfaces),
      },
    };
    saveRoomLayoutForEntity(contextId, newLayout)
      .catch(err => console.error('Failed to save accessory visibility to room layout:', err));
  }, [readRoomLayout, saveRoomLayoutForEntity]);

  const isHomeActuallyHidden = useCallback((homeId: string): boolean => {
    return visibility.ui.hiddenHomes.includes(homeId);
  }, [visibility]);

  // === Toggle visibility (works for UI visibility edit mode) ===
  const toggleVisibility = useCallback((
    // Rooms and accessories go through toggleRoomVisibility /
    // toggleAccessoryVisibility — they are per-surface.
    type: 'home' | 'group',
    _mode: 'ui' | 'server' | null,  // kept for call site compatibility, always uses 'ui'
    homeId: string,
    targetId?: string,
    contextId?: string
  ) => {
    // Deep copy ui object to ensure React detects the change
    const newVisibility = {
      ...visibility,
      ui: { ...visibility.ui }
    };
    const target = newVisibility.ui;

    switch (type) {
      case 'home': {
        const isHidden = target.hiddenHomes.includes(homeId);
        target.hiddenHomes = isHidden
          ? target.hiddenHomes.filter(id => id !== homeId)
          : [...target.hiddenHomes, homeId];
        break;
      }
      case 'group': {
        if (!targetId || !contextId) return;
        // Group visibility is stored in room entity layout (StoredEntity)
        // Read current layout from Apollo cache using contextId (roomId)
        let currentLayout: RoomLayoutData | null = null;
        try {
          const cached = apolloClient.readQuery<GetStoredEntityLayoutResponse>({
            query: GET_STORED_ENTITY_LAYOUT,
            variables: { entityType: 'room', entityId: contextId },
          });
          if (cached?.storedEntityLayout?.layoutJson) {
            currentLayout = JSON.parse(cached.storedEntityLayout.layoutJson);
          }
        } catch {
          // No cached layout
        }
        const currentHiddenGroups = currentLayout?.visibility?.hiddenGroups || [];
        const isGroupHidden = currentHiddenGroups.includes(targetId);
        const newHiddenGroups = isGroupHidden
          ? currentHiddenGroups.filter(id => id !== targetId)
          : [...currentHiddenGroups, targetId];
        const newGroupLayout: RoomLayoutData = {
          ...currentLayout,
          visibility: {
            ...currentLayout?.visibility,
            hiddenGroups: newHiddenGroups,
          },
        };
        saveRoomLayoutForEntity(contextId, newGroupLayout).catch(err => console.error('Failed to save group visibility to room layout:', err));
        return; // Don't save to user settings for group visibility
      }
    }

    // Update local state immediately (optimistic)
    setVisibility(newVisibility);
    // Increment version to force re-renders
    setVisibilityVersion(v => v + 1);
    // Defer save to server to keep UI responsive
    setTimeout(() => saveSettings({ visibility: newVisibility }, 'visibility'), 0);
  }, [visibility, saveSettings, apolloClient, saveRoomLayoutForEntity]);

  // Get ordered items (groups and accessories mixed) for a context
  // Uses room entity layout (StoredEntity) for ordering
  const getOrderedItems = useCallback((
    homeId: string,
    contextId: string,
    groups: HomeKitServiceGroup[],
    accessories: HomeKitAccessory[],
    currentEditMode?: 'ui' | null,
    sceneCards: SceneGridCard[] = [],
  ): Array<{ type: 'group'; data: HomeKitServiceGroup } | { type: 'accessory'; data: HomeKitAccessory } | { type: 'scene'; data: SceneGridCard }> => {
    // Always read from Apollo cache for consistent behavior in both home view and room view
    let effectiveRoomLayout: RoomLayoutData | null = null;
    if (contextId && contextId !== 'all') {
      try {
        const cached = apolloClient.readQuery<GetStoredEntityLayoutResponse>({
          query: GET_STORED_ENTITY_LAYOUT,
          variables: { entityType: 'room', entityId: contextId },
        });
        if (cached?.storedEntityLayout?.layoutJson) {
          effectiveRoomLayout = JSON.parse(cached.storedEntityLayout.layoutJson);
        }
      } catch {
        // No cached layout
      }
    }

    // The home's own orders are read from the cache too, not from `homeLayout`.
    // A drop writes the new order into the cache synchronously, but the query
    // behind `homeLayout` only hears about it a frame or two later — and in
    // that gap dnd-kit measures the dropped tile to aim its landing animation.
    // Reading `homeLayout` it found the tile still in its old slot, so on the
    // home shelf (and the ungrouped view) the floating copy flew back to where
    // the drag began and the grid then jumped. Rooms never did, because they
    // have always read the cache directly; this puts the home on the same
    // footing, and `itemOrderVersion` is what re-renders it in the drop's turn.
    let homeOrder: string[] | undefined;
    if (contextId === HOME_LEVEL_CONTEXT_ID || contextId === 'all') {
      homeOrder = homeLayout?.dashboardItemOrder?.[contextId];
      try {
        const cached = apolloClient.readQuery<GetStoredEntityLayoutResponse>({
          query: GET_STORED_ENTITY_LAYOUT,
          variables: { entityType: 'home', entityId: homeId },
        });
        const json = cached?.storedEntityLayout?.layoutJson;
        if (json) homeOrder = (JSON.parse(json) as HomeLayoutData).dashboardItemOrder?.[contextId] ?? homeOrder;
      } catch {
        // Nothing cached yet: the query's answer stands.
      }
    }
    const order = homeOrder ?? effectiveRoomLayout?.itemOrder ?? [];

    // Build items array with type info
    const items: Array<{ type: 'group'; data: HomeKitServiceGroup } | { type: 'accessory'; data: HomeKitAccessory } | { type: 'scene'; data: SceneGridCard }> = [
      ...groups.map(g => ({ type: 'group' as const, data: g, id: `group-${g.id}` })),
      ...accessories.map(a => ({ type: 'accessory' as const, data: a, id: a.id })),
      ...sceneCards.map(card => ({ type: 'scene' as const, data: card, id: cardKey(card) })),
    ];

    // Helper to check if an item is hidden (using room entity layout)
    const isItemHidden = (item: typeof items[0]): boolean => {
      if (item.type === 'scene') return item.data.isHidden;
      if (item.type === 'group') {
        return effectiveRoomLayout?.visibility?.hiddenGroups?.includes(item.data.id) ?? false;
      } else {
        // Hidden *here*: an accessory hidden from the room's own view is not
        // hidden on the home view, so it must not sort last on the home view.
        return isAccessoryHiddenOn(effectiveRoomLayout?.visibility, item.data.id, accessorySurface);
      }
    };

    let sortedItems: typeof items;

    if (!order || order.length === 0) {
      // Default order: groups first, then accessories
      sortedItems = items;
    } else {
      const orderMap = new Map(order.map((id, idx) => [id, idx]));
      sortedItems = [...items].sort((a, b) => {
        const aId = a.type === 'group' ? `group-${a.data.id}` : a.type === 'scene' ? cardKey(a.data) : a.data.id;
        const bId = b.type === 'group' ? `group-${b.data.id}` : b.type === 'scene' ? cardKey(b.data) : b.data.id;
        const aIdx = orderMap.get(aId);
        const bIdx = orderMap.get(bId);
        if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
        if (aIdx !== undefined) return -1;
        if (bIdx !== undefined) return 1;
        return 0;
      });
    }

    // Always push hidden items to the end when showHiddenItems is true
    if (showHiddenItems) {
      const visibleItems = sortedItems.filter(item => !isItemHidden(item));
      const hiddenItems = sortedItems.filter(item => isItemHidden(item));
      return [...visibleItems, ...hiddenItems];
    }

    return sortedItems;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHiddenItems, apolloClient, itemOrderVersion, accessorySurface, homeLayout?.dashboardItemOrder]);

  // Handle drag end for reordering (unified for groups and accessories)
  // Saves to room entity layout (StoredEntity)
  const handleItemDragEnd = useCallback(async (
    event: DragEndEvent,
    homeId: string,
    contextId: string,
    currentItemIds: string[]
  ) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const activeId = String(active.id);
    const overId = String(over.id);

    const oldIndex = currentItemIds.indexOf(activeId);
    const newIndex = currentItemIds.indexOf(overId);
    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = arrayMove(currentItemIds, oldIndex, newIndex);

    // Save to room entity layout (StoredEntity)
    try {
      await updateRoomLayout(prev => ({
        ...prev,
        itemOrder: reordered,
      }));
    } catch (err) {
      console.error('Failed to save item order to room layout:', err);
    }
  }, [updateRoomLayout]);

  // Handle saving collection item order
  const handleSaveCollectionItemOrder = useCallback(async (collectionId: string, order: string[]) => {
    const newCollectionItemOrder = {
      ...collectionItemOrder,
      [collectionId]: order,
    };
    setCollectionItemOrder(newCollectionItemOrder);
    await saveSettings({ collectionItemOrder: newCollectionItemOrder }, 'collectionItemOrder');
  }, [collectionItemOrder, saveSettings]);

  // Relay hooks for HomeKit data (works in both Mac app and browser mode via WebSocket)
  // In Local Mode these are served by this device's own HomeKit, so gating them
  // on the cloud connection is the wrong question — a phone with no reachable
  // cloud would otherwise refuse to fetch the very data it already has.
  const relayDataReady = serverConnected || localModeActive;
  const { data: relayHomesData, loading: relayHomesLoading, refetch: relayRefetchHomes } = useHomes({ skip: !relayDataReady });
  // Don't fetch relay data until we know a relay device is available — prevents premature
  // requests that fail because the server can't route to the relay yet.
  // Also check the serving fact as a faster signal than GET_SESSIONS polling.
  const servingVersion = useHomeServingVersion();
  const anyHomeRelayConnected = (relayHomesData || []).some(h => isHomeServed(h.id));
  const skipRelayData = !relayDataReady || (!hasDeviceAccess && !anyHomeRelayConnected && !localModeActive);
  const { data: relayRoomsData, loading: relayRoomsLoading, refetch: relayRefetchRooms } = useRooms(selectedHomeId, { skip: skipRelayData });
  const { data: relayAccessoriesData, loading: relayAccessoriesLoading, error: relayAccessoriesError, refetch: relayRefetchAccessories } = useAccessories(selectedHomeId, { skip: skipRelayData });
  const { data: relayServiceGroupsData, refetch: relayRefetchServiceGroups } = useServiceGroups(selectedHomeId, { skip: skipRelayData });
  // All home IDs for cross-home data fetching (search, collections, service groups)
  const allHomeIds = useMemo(() => (relayHomesData || []).map(h => h.id), [relayHomesData]);
  // All accessories across all homes — fetches per-home so routing works for cloud/shared users
  const { data: allAccessoriesDataRaw, refetch: refetchAllAccessories, progress: accessoriesProgress } = useAccessoriesForHomes(allHomeIds, { skip: skipRelayData });
  // useAccessoriesForHomes returns [] for empty homeIds (homes still loading);
  // downstream code expects null to indicate "not yet loaded"
  const allAccessoriesData = allHomeIds.length === 0 ? null : allAccessoriesDataRaw;
  // All service groups across all homes (for search)
  const { data: allServiceGroupsData, refetch: refetchAllServiceGroups } = useAllServiceGroups(allHomeIds, { skip: skipRelayData });

  // Slot-based accessory count for free plan (each service group = 1 slot)
  // Ref preserves the last computed value so count doesn't inflate when relay disconnects
  const usedAccessorySlotsRef = useRef<number>(0);
  const usedAccessorySlots = useMemo(() => {
    if (accountType !== 'free' || includedAccessoryIds.length === 0) return includedAccessoryIds.length;
    const groupIds = new Set(includedServiceGroupIds);
    if (groupIds.size === 0) return includedAccessoryIds.length;
    if (!allServiceGroupsData) return usedAccessorySlotsRef.current;
    const groupCoveredIds = new Set<string>();
    for (const group of allServiceGroupsData) {
      if (groupIds.has(group.id)) {
        for (const id of group.accessoryIds) groupCoveredIds.add(id);
      }
    }
    const individualCount = includedAccessoryIds.filter(id => !groupCoveredIds.has(id)).length;
    const slots = groupIds.size + individualCount;
    usedAccessorySlotsRef.current = slots;
    return slots;
  }, [accountType, includedAccessoryIds, includedServiceGroupIds, allServiceGroupsData]);

  // Force refetch all data when hasDeviceAccess becomes true (relay comes online)
  const prevHasDeviceAccessRef = useRef(hasDeviceAccess);
  useEffect(() => {
    if (hasDeviceAccess && !prevHasDeviceAccessRef.current) {
      if (import.meta.env.DEV) console.log('[Dashboard] hasDeviceAccess became true, refetching all data...');
      relayRefetchHomes();
      refetchAllAccessories();
      refetchAllServiceGroups();
      // Also refetch rooms, accessories, and service groups if a home is selected
      if (selectedHomeId) {
        relayRefetchRooms();
        relayRefetchAccessories();
        relayRefetchServiceGroups();
      }
    }
    prevHasDeviceAccessRef.current = hasDeviceAccess;
  }, [hasDeviceAccess, selectedHomeId, relayRefetchHomes, relayRefetchRooms, relayRefetchAccessories, relayRefetchServiceGroups, refetchAllAccessories, refetchAllServiceGroups]);

  // Combined data - use relay data when connected
  const homesData = relayHomesData ? { homes: relayHomesData } : null;
  // In Community mode on relay Mac, don't block on loading — data arrives quickly via local bridge.
  // On first launch the HomeKit bridge may take a moment; show empty sidebar rather than infinite spinner.
  const homesLoading = relayHomesLoading && !relayHomesData && !(isCommunity && isRelayCapable());
  const refetchHomes = relayRefetchHomes;

  // Hoisted above the useEffects below so they can appear in deps arrays without
  // hitting a let/const TDZ at render time.
  const homes = tutorialDemoActive ? DEMO_HOMES : (homesData?.homes || []);
  // One of Agent's charts, opened in Analytics: at the accessory when the
  // chart is of one, at its home when it compares several, over the same
  // hours the chart covers. Agent names a home by its key (the name and the
  // end of its id), as the server does.
  const openAgentChart = useCallback((target: { home: string | null; accessories: string[]; characteristic?: string | null; from?: number; to?: number }) => {
    const home = homes.find((one: { id: string; name: string }) => uniqueKey(one.name, one.id) === target.home);
    setAnalyticsHomeId(home?.id ?? null);
    const scope = target.accessories.length === 1
      ? { level: 'accessory' as const, accessoryId: target.accessories[0] }
      : { level: 'home' as const };
    const fixed = typeof target.from === 'number' && typeof target.to === 'number' && target.to - target.from >= 60_000;
    // Several things compared are one measure of the home: land on that
    // measure opened out, so it is the same lines, not a board to find them on.
    const measure = scope.level === 'home' && target.characteristic
      ? MEASURES.find(one => one.types.includes(canonicalHistoryType(target.characteristic!)))?.id ?? null
      : null;
    analyticsArriveAt(scope, fixed ? settingsForWindow({ from: target.from!, to: target.to! }, target.to!) : undefined, measure);
    setAnalyticsOpen(true);
  }, [homes, analyticsArriveAt]);
  const hasHomeList = tutorialDemoActive || relayHomesData !== null;
  const hasSharedHomes = homes.some(h => h.role && h.role !== 'owner');
  const anyRelayConnected = homes.some(h => isHomeServed(h.id));
  const hasContentAccess = tutorialDemoActive ? true : (hasDeviceAccess || hasSharedHomes || anyRelayConnected);

  // Swipe in from the left edge to go back, the way an iOS navigation stack
  // does: a room, room group or collection returns to the whole home. It used
  // to open the navigation drawer; the home name's own menu now covers what
  // the drawer offered, and the drawer's own swipe-to-close still lives in
  // SheetContent. Gated the same way the menu button was: on md and up the
  // sidebar is a permanent column, and during onboarding there is nothing to
  // go back to. The gesture stands down whenever a dialog is over the page —
  // including the admin panel, which runs its own scoped swipe below.
  //
  // The whole home has nothing to go back to. It once stepped to the previous
  // home from here (and the iOS shell animated the same, from either edge);
  // both are parked for now, so the listener is off on the home rather than
  // catching a gesture that does nothing.
  //
  // Through a ref because what "back" means depends on selections that are
  // computed further down this component, and the gesture only fires long
  // after render.
  const edgeSwipeBackRef = useRef<() => void>(() => {});
  // The iOS native header has the screen (parob/homecast-cloud#120): the web
  // header row is hidden and the document, not an inner container, scrolls.
  const nativeHeaderActive = useNativeHeaderActive();
  useEdgeSwipeOpen({
    // Under the native header the swipe is UIKit's own interactive pop (the
    // bar has a real back button there), so the page's listener stands down
    // rather than racing it.
    enabled: isMobile && hasContentAccess && !sidebarOpen && !nativeHeaderActive
      && !!(selectedRoomId || selectedRoomGroupId || selectedCollectionId),
    onOpen: () => edgeSwipeBackRef.current(),
  });
  useEdgeSwipeOpen({
    enabled: isMobile && isAdminRoute && !!_cloud && !adminSidebarOpen,
    onOpen: () => setAdminSidebarOpen(true),
    container: adminDialogRef,
  });

  // Onboarding: check if user has completed onboarding (cloud mode only)
  useEffect(() => {
    if (isCommunity) return; // Community mode doesn't need cloud onboarding
    if (!settingsData?.settings?.data || !isAuthenticated) return;
    // Wait for homes to load before deciding — a shared home member
    // who never did onboarding shouldn't see the overlay
    if (homesLoading) return;
    try {
      const parsed = JSON.parse(settingsData.settings.data) as import('@/lib/graphql/types').UserSettingsData;
      const completed = parsed.onboarding?.completed || parsed.onboardingCompleted;
      // Answered or dismissed already in this session: see the ref.
      if (onboardingDismissedRef.current) return;
      if (!completed && accountType !== 'waitlist' && accountType !== 'managed' && !user?.isAdmin) {
        // If user already has homes (owned or shared), skip onboarding
        if (homesData && homesData.homes.length > 0) return;
        setShowOnboarding(true);
      }
    } catch { /* ignore parse errors */ }
  }, [settingsData, isAuthenticated, accountType, user?.isAdmin, homesData, homesLoading]);

  // Tutorial: show after setup is complete and user has homes
  useEffect(() => {
    if (!settingsData?.settings?.data || !isAuthenticated) return;
    if (homesLoading || showOnboarding) return;
    if (tutorialDismissedRef.current) return;
    try {
      const parsed = JSON.parse(settingsData.settings.data) as import('@/lib/graphql/types').UserSettingsData;
      if (parsed.tutorialCompleted) return;
      // In cloud mode, wait for onboarding to be done first
      if (!isCommunity && !parsed.onboarding?.completed && !parsed.onboardingCompleted) return;
      // Only show once a relay is serving content — otherwise the user is still
      // on "Waiting for your Mac" / cloud enrollment screens with nothing to tour.
      if (!hasContentAccess) return;
      if (!homesData || homesData.homes.length === 0) return;
      setShowTutorial(true);
    } catch { /* ignore parse errors */ }
  }, [settingsData, isAuthenticated, homesLoading, showOnboarding, homesData, hasContentAccess]);

  const roomsData = relayRoomsData ? { rooms: relayRoomsData } : null;
  const roomsLoading = relayRoomsLoading && !relayRoomsData;
  const refetchRooms = relayRefetchRooms;

  // Fetch ALL accessories (bypassing free plan filter) when selection dialog opens
  useEffect(() => {
    if (!accessorySelectionOpen) return;
    if (isRelayCapable()) {
      // Relay mode: fetch all accessories via local handler (bypasses server-side limit)
      const homesForFetch = homesData?.homes || [];
      if (homesForFetch.length === 0) return;
      Promise.all(
        homesForFetch.map(home =>
          serverConnection.request<{ accessories: HomeKitAccessory[] }>('accessories.list', { homeId: home.id, includeValues: true, includeAll: true })
            .then(r => normalizeAccessories(r.accessories || []))
            .catch(() => [])
        )
      ).then(results => setAllUnfilteredAccessories(results.flat()));
    } else if (allAccessoriesData && allAccessoriesData.length > 0) {
      // Client mode: snapshot current data so real-time updates don't churn the picker
      setAllUnfilteredAccessories([...allAccessoriesData]);
    }
  }, [accessorySelectionOpen]);

  // Fetch room groups for the selected home
  const { data: roomGroupsData, loading: roomGroupsLoading, refetch: refetchRoomGroups } = useQuery<{ roomGroups: StoredEntity[] }>(
    GET_ROOM_GROUPS,
    {
      skip: !selectedHomeId,
      variables: { homeId: selectedHomeId },
      fetchPolicy: 'cache-first',
      nextFetchPolicy: 'cache-first',
    }
  );

  // Parse room groups into a usable format
  const roomGroups = useMemo(() => {
    if (!roomGroupsData?.roomGroups) return [];
    return roomGroupsData.roomGroups.map((entity) => {
      const data: RoomGroupData = entity.dataJson ? JSON.parse(entity.dataJson) : { name: 'Room Group', roomIds: [] };
      const roomIds = data.roomIds || [];
      return {
        id: entity.id,
        entityId: entity.entityId,
        name: data.name,
        roomIds,
        roomCount: roomIds.length,
      };
    });
  }, [roomGroupsData]);

  // Resolve the selected room group id to its data. Null when nothing is
  // selected or the id is stale (deleted group, old URL) — content rendering
  // branches on this, so an unresolvable id gracefully shows the home view.
  const selectedRoomGroup = useMemo(() => {
    if (!selectedRoomGroupId) return null;
    return roomGroups.find(g => g.entityId === selectedRoomGroupId) ?? null;
  }, [roomGroups, selectedRoomGroupId]);

  // Compute set of room IDs that are in any room group (for filtering from main list)
  const roomIdsInGroups = useMemo(() => {
    const ids = new Set<string>();
    for (const group of roomGroups) {
      for (const roomId of group.roomIds) {
        // Normalize the ID for comparison
        ids.add(roomId.toLowerCase().replace(/-/g, ''));
      }
    }
    return ids;
  }, [roomGroups]);

  // Delete room group mutation
  const [deleteRoomGroupMutation] = useMutation(DELETE_ROOM_GROUP);

  const handleDeleteRoomGroup = useCallback(async () => {
    if (!sidebarDeletingRoomGroup) return;
    try {
      await deleteRoomGroupMutation({
        variables: { groupId: sidebarDeletingRoomGroup.groupId },
      });
      toast.success('Room group deleted');
      if (selectedRoomGroupId === sidebarDeletingRoomGroup.groupId) {
        setSelectedRoomGroupId(null);
        updateUrlParams({ roomGroup: null });
      }
      setSidebarDeletingRoomGroup(null);
      refetchRoomGroups();
    } catch (err) {
      console.error('Failed to delete room group:', err);
      toast.error('Failed to delete room group');
    }
  }, [sidebarDeletingRoomGroup, deleteRoomGroupMutation, refetchRoomGroups, selectedRoomGroupId, updateUrlParams]);

  // Update room group mutation (for reordering rooms within a group)
  const [updateRoomGroupMutation] = useMutation(UPDATE_ROOM_GROUP);

  const handleUpdateRoomGroupRooms = useCallback(async (groupId: string, newRoomIds: string[]) => {
    try {
      await updateRoomGroupMutation({
        variables: { groupId, roomIds: newRoomIds },
      });
      refetchRoomGroups();
    } catch (err) {
      console.error('Failed to update room group:', err);
      toast.error('Failed to update room group');
    }
  }, [updateRoomGroupMutation, refetchRoomGroups]);

  // Scroll the sidebar so a just-expanded group's rooms are visible. Runs after
  // the AnimatedCollapse height transition (200ms) so the revealed rooms have
  // their final height; block:'nearest' scrolls the room list's own scroller
  // just enough to bring them into view.
  const scrollRoomGroupIntoView = useCallback((groupEntityId: string) => {
    window.setTimeout(() => {
      // Both the mobile sheet and desktop sidebar render the group; the hidden
      // one has no layout box, so scrollIntoView on it is a no-op.
      document.querySelectorAll(`[data-room-group-entity-id="${window.CSS.escape(groupEntityId)}"]`).forEach((el) => {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }, 230);
  }, []);

  // Toggle room group expansion
  const toggleRoomGroupExpanded = useCallback((groupId: string) => {
    if (!expandedRoomGroups.has(groupId)) {
      scrollRoomGroupIntoView(groupId);
    }
    setExpandedRoomGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  }, [expandedRoomGroups, scrollRoomGroupIntoView]);

  // Select a room group: show its rooms in the main content area and expand it
  // in the sidebar. Clicking the already-selected group toggles expansion,
  // mirroring how re-clicking the selected home toggles its room list.
  const handleSelectRoomGroup = useCallback((groupEntityId: string) => {
    if (selectedRoomGroupId === groupEntityId && selectedRoomId === null) {
      toggleRoomGroupExpanded(groupEntityId);
      return;
    }
    setSelectedRoomGroupId(groupEntityId);
    setSelectedRoomId(null);
    localStorage.removeItem('homecast-selected-room');
    setExpandedRoomGroups((prev) => {
      if (prev.has(groupEntityId)) return prev;
      const next = new Set(prev);
      next.add(groupEntityId);
      return next;
    });
    scrollRoomGroupIntoView(groupEntityId);
    updateUrlParams({ room: null, roomGroup: groupEntityId });
    if (pendingHomeId) {
      debouncedSaveLastView({ type: 'home', homeId: pendingHomeId });
    }
  }, [selectedRoomGroupId, selectedRoomId, toggleRoomGroupExpanded, scrollRoomGroupIntoView, updateUrlParams, pendingHomeId, debouncedSaveLastView]);

  // Combined accessories data - use relay data
  const accessoriesData = relayAccessoriesData ? { accessories: relayAccessoriesData } : null;

  // Shape the loading placeholder from the last known counts, so the real
  // content lands into the layout the skeleton already drew instead of shoving
  // it around. Falls back to a generic shape the first time we ever see a home.
  const skeletonRooms = useMemo(() => {
    const roomCount = getCachedListLength(`rooms:${selectedHomeId}`);
    const accessoryCount = getCachedListLength(`accessories:${selectedHomeId}`);
    if (roomCount == null || roomCount === 0) return undefined;
    const perRoom = accessoryCount ? Math.max(1, Math.round(accessoryCount / roomCount)) : 3;
    return Array.from({ length: Math.min(roomCount, 6) }, () => ({ tiles: Math.min(perRoom, 8) }));
  }, [selectedHomeId, accessoriesData]);

  // Only worth showing while more than one home is still arriving — "0 of 1"
  // is noise, not progress.
  const gridProgress = accessoriesProgress && accessoriesProgress.total > 1 && accessoriesProgress.done < accessoriesProgress.total
    ? accessoriesProgress
    : undefined;
  const accessoriesLoading = relayAccessoriesLoading;
  const accessoriesError = relayAccessoriesError;
  const refetchAccessories = relayRefetchAccessories;

  // Track when we last fetched for this home
  useEffect(() => {
    if (selectedHomeId && accessoriesData?.accessories && !accessoriesLoading) {
      setAccessoriesHomeId(selectedHomeId);
    }
  }, [selectedHomeId, accessoriesData, accessoriesLoading]);

  // Cold-start milestones. 'shell' is the first render past the auth gate;
  // 'accessories' is the app actually being useful, and is what the summary
  // reports as the total. Marks are first-write-wins, so re-renders don't move
  // them. See lib/boot-timing.ts for why this exists in both modes.
  useEffect(() => {
    markBoot('shell');
  }, []);

  useEffect(() => {
    if (homesData?.homes?.length) markBoot('homes');
  }, [homesData]);

  useEffect(() => {
    const list = accessoriesData?.accessories;
    if (!list?.length) return;
    markBoot('accessories');
    reportColdStart({
      warmCache: wasHydratedFromStorage(),
      mode: isCommunity ? 'community' : 'cloud',
      homes: homesData?.homes?.length,
      accessories: list.length,
    });
  }, [accessoriesData, homesData]);

  // The manual-refresh overlay is cleared by refreshAll() when its refetches
  // actually settle — not by these derived flags, which go false immediately
  // when a refetch runs over cached data.

  // Auto-refresh page if connecting overlay is stuck for 10 minutes
  useEffect(() => {
    if (!isConnectingOverlay) return;
    const timer = setTimeout(() => {
      window.location.reload();
    }, 10 * 60 * 1000);
    return () => clearTimeout(timer);
  }, [isConnectingOverlay]);

  // Hold the document still while the connecting overlay is up. The overlay is
  // hand-rolled rather than a Radix dialog, so it gets none of react-remove-scroll's
  // behaviour; in the browser the document itself is the scroller (the container
  // below sets minHeight: 100dvh), so a wheel or drag over the blur moved the page.
  // The previous inline value is restored rather than cleared so a Radix dialog
  // that locked scroll first keeps its own lock afterwards.
  useEffect(() => {
    if (!isConnectingOverlay) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [isConnectingOverlay]);

  // Combined service groups data - use relay data
  const serviceGroupsData = relayServiceGroupsData ? { serviceGroups: relayServiceGroupsData } : null;
  const refetchServiceGroups = relayRefetchServiceGroups;

  // Sync homes and rooms to backend for layout storage
  useEntitySync(homesData?.homes, roomsData?.rooms, selectedHomeId);

  // Fetch all room layouts to populate cache for home view item ordering
  const { data: roomLayoutsData } = useQuery<GetStoredEntitiesResponse>(GET_STORED_ENTITIES, {
    variables: { entityType: 'room' },
    fetchPolicy: 'cache-and-network',
  });

  // Populate Apollo cache with individual room layouts for getOrderedItems to read.
  // Key on the row's own entityType, not a hard-coded 'room': Community mode's
  // resolver used to ignore the entityType variable and return every row, so a
  // home's layout was being written into the cache key `room:<homeId>`.
  useEffect(() => {
    if (!roomLayoutsData?.storedEntities) return;
    for (const entity of roomLayoutsData.storedEntities) {
      if (entity.entityType !== 'room') continue;
      apolloClient.writeQuery({
        query: GET_STORED_ENTITY_LAYOUT,
        variables: { entityType: entity.entityType, entityId: entity.entityId },
        data: {
          storedEntityLayout: {
            __typename: 'StoredEntityLayout',
            id: entity.id,
            entityType: entity.entityType,
            entityId: entity.entityId,
            parentId: entity.parentId,
            dataJson: entity.dataJson,
            layoutJson: entity.layoutJson,
            updatedAt: entity.updatedAt,
          }
        }
      });
    }
  }, [roomLayoutsData, apolloClient]);

  const [setCharacteristic] = useMutation<SetCharacteristicResponse>(SET_CHARACTERISTIC);
  const [setServiceGroup] = useMutation<SetServiceGroupResponse>(SET_SERVICE_GROUP);
  const [updateCollectionMutation] = useMutation<UpdateCollectionResponse>(UPDATE_COLLECTION);
  const [deleteCollectionMutation] = useMutation<{ deleteCollection: boolean }>(DELETE_COLLECTION);

  // Stable ref for homeId lookups — avoids putting allAccessoriesData in callback deps
  const allAccessoriesRef = useRef(allAccessoriesData);
  allAccessoriesRef.current = allAccessoriesData;

  // Update a characteristic value in the local cache (relay hooks cache)
  // This is used for optimistic updates, so isServerUpdate is false to always apply
  const updateCharacteristicInCache = useCallback((accessoryId: string, characteristicType: string, newValue: any) => {
    // The accessory's own home wins over the one being viewed. Inside a home
    // view the two agree; they diverge for a collection spanning homes, and for
    // a pinned tab controlling an accessory that lives somewhere else — where
    // trusting selectedHomeId wrote the update into the wrong home's cache, so
    // the tile never moved.
    const homeId = allAccessoriesRef.current?.find(a => a.id === accessoryId)?.homeId || selectedHomeId;
    if (!homeId) return;
    // The newValue is already JSON-stringified by callers, so parse it first
    const parsedValue = typeof newValue === 'string' ? JSON.parse(newValue) : newValue;
    // Pass isServerUpdate=false so optimistic updates always apply immediately
    updateAccessoryCharacteristicInCache(homeId, accessoryId, characteristicType, parsedValue, false);
  }, [selectedHomeId]);

  const rooms = tutorialDemoActive ? DEMO_ROOMS : (roomsData?.rooms || []);
  const accessories = tutorialDemoActive ? DEMO_ACCESSORIES : ((accessoriesData?.accessories || []) as HomeKitAccessory[]);
  const serviceGroups = tutorialDemoActive ? [] : (serviceGroupsData?.serviceGroups || []);
  // What a Homecast automation's row names its trigger with. Memoised so the
  // rows do not rebuild their sentences on every dashboard render.
  const automationEntityNames = useMemo(() => ({ accessories, serviceGroups }), [accessories, serviceGroups]);

  // Selected home role - used to enforce view-only permissions
  const selectedHomeRole = useMemo(() => {
    if (!selectedHomeId) return 'owner';
    const home = homes.find(h => h.id === selectedHomeId);
    return (home?.role as string) || 'owner';
  }, [selectedHomeId, homes]);
  const isViewOnly = selectedHomeRole === 'view';
  const canShare = selectedHomeRole === 'owner' || selectedHomeRole === 'admin';

  /**
   * View-only for a named home, rather than the one on screen.
   *
   * A pinned tab can act on a home the user is not currently in, where the
   * ambient `isViewOnly` describes the wrong home's permissions in both
   * directions — blocking a write they may make, or allowing one they may not.
   */
  const isHomeViewOnly = useCallback((homeId?: string | null) => {
    if (!homeId) return isViewOnly;
    return homes.find(h => h.id === homeId)?.role === 'view';
  }, [homes, isViewOnly]);

  // Whether the selected home is unreachable, from the one serving fact.
  //
  // Routing through SetupState pre-empts the accessoriesError path so the user
  // sees the dedicated "Your relay is offline" card instead of NO_DEVICE. The
  // fact is the composed one, so a home this device is serving itself never
  // reads as offline here: the relay being down is true but no longer the
  // user's problem, and telling them their home is unreachable while they are
  // using it would be simply wrong. Before the fact existed this read a cached
  // `relayConnected` and an explicit Local Mode check (homecast-cloud#99).
  const selectedHomeServing = useHomeServing(selectedHomeId);
  const selectedHomeRelayOffline = useMemo(() => {
    if (!selectedHomeId || !selectedHomeServing) return false;
    const home = homes.find(h => h.id === selectedHomeId);
    if (!home) return false;
    // On the Mac relay itself, accessories come from the local bridge, so a
    // transient answer about its own relay during startup must not flash
    // "Your relay is offline" inside the relay app. Cloud-managed homes are
    // served by a different relay, so the fact is still meaningful there.
    if (isRelayCapable() && isRelayEnabled() && !home.isCloudManaged) return false;
    return selectedHomeServing.state !== 'served';
  }, [selectedHomeId, homes, selectedHomeServing]);

  // `reconnecting` is the server saying "expected back" — its own 120s grace —
  // so the 120s client-side grace that used to sit on top of it is gone. What
  // remains is short, and exists for one reason: Local Mode engages 8s into an
  // outage on a device that can serve the home itself, and it should get there
  // before the offline card does. A device with no Local Mode sees the card
  // after 12s instead of 120s.
  const RELAY_OFFLINE_GRACE_MS = 12000;
  const [relayOfflineConfirmed, setRelayOfflineConfirmed] = useState(false);
  useEffect(() => {
    if (!selectedHomeRelayOffline) {
      setRelayOfflineConfirmed(false);
      return;
    }
    const timer = setTimeout(() => setRelayOfflineConfirmed(true), RELAY_OFFLINE_GRACE_MS);
    return () => clearTimeout(timer);
  }, [selectedHomeRelayOffline, selectedHomeId]);

  // A relay the server expects back is "reconnecting", never the setup card:
  // the last-known dashboard stays up with a calm banner (or a spinner when
  // there is nothing cached to show).
  const relayExpectedBack = selectedHomeServing?.state === 'reconnecting';
  const showRelayOfflineSetup = selectedHomeRelayOffline && relayOfflineConfirmed && !relayExpectedBack;
  const relayOfflinePendingConfirm = selectedHomeRelayOffline && !accessoriesData && !showRelayOfflineSetup;
  const relayReconnecting = selectedHomeRelayOffline && !!accessoriesData && !showRelayOfflineSetup;

  // Diagnostics: the relay-offline screen appearing is rare and should always
  // be explainable. Ship a snapshot on the rising edge (and a lighter marker
  // when we enter the "reconnecting" state) so intermittent false offlines
  // can be diagnosed from Cloud Logging without a repro.
  const prevShowOfflineRef = useRef(false);
  useEffect(() => {
    if (showRelayOfflineSetup && !prevShowOfflineRef.current) {
      logRelayOfflineBanner(buildRelayOfflineSnapshot({
        trigger: selectedHomeServing?.state === 'waiting' ? 'serving-waiting' : 'serving-offline',
        homes,
        homeId: selectedHomeId,
      }));
    }
    prevShowOfflineRef.current = showRelayOfflineSetup;
  }, [showRelayOfflineSetup, selectedHomeServing, homes, selectedHomeId]);

  const prevReconnectingRef = useRef(false);
  useEffect(() => {
    if (relayReconnecting && !prevReconnectingRef.current) {
      browserLogger.logInfo('relay_reconnecting_shown', { homeId: selectedHomeId });
    }
    prevReconnectingRef.current = relayReconnecting;
  }, [relayReconnecting, selectedHomeId]);

  // Home name lookup map
  const homeNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const home of homes) {
      map.set(home.id, home.name);
    }
    return map;
  }, [homes]);
  const getHomeName = useCallback((homeId?: string) => homeId ? homeNameMap.get(homeId) : undefined, [homeNameMap]);

  /**
   * The home the status bubble's chain is describing, named.
   *
   * Normally the selected one. A collection can be open with no home selected
   * at all, and on a single-home account that is still unambiguously *the*
   * home — which is most accounts, and the case where "Home" reads worst. With
   * several homes and none selected there is no honest answer, so the chain
   * falls back to its generic (parob/homecast-cloud#61).
   */
  const statusHomeName = useMemo(() => {
    const selected = selectedHomeId ? homeNameMap.get(selectedHomeId) : undefined;
    if (selected) return selected;
    return homeNameMap.size === 1 ? [...homeNameMap.values()][0] : null;
  }, [homeNameMap, selectedHomeId]);
  // The same rule for the id, so the badge reads the serving fact (and the
  // reliability preview) for the one home a single-home account is looking
  // at even when a collection is open with nothing selected.
  const statusHomeId = useMemo(() => {
    if (selectedHomeId) return selectedHomeId;
    return homeNameMap.size === 1 ? [...homeNameMap.keys()][0] : null;
  }, [homeNameMap, selectedHomeId]);

  // Whether the shell scrolls inside a viewport-sized box rather than the
  // document: the two app shells do (the Mac app's title bar and the phone
  // app's status bar are the page's to paint under). A phone BROWSER scrolls
  // the document, plainly. Two other models were built and measured against
  // iOS 26 Safari on the simulator (parob/homecast-web#132) and both lost:
  // an inner scroller keeps content out of the bands under Safari's bars but
  // Safari minimises those bars only for a document scroll, so the full-height
  // tab bar stays for good; and a clipped "window" moved by scroll-driven
  // animations (which alone lets Safari paint the WALLPAPER into its bands)
  // falls hundreds of pixels out of step with the scroll whenever the main
  // thread stalls, which on a real dashboard it does. Sticky, fixed and
  // in-flow content are positioned by the scrolling thread and never lag.
  //
  // What keeps the bands clean here is the fixed blur strips (`.scroll-scrim`)
  // and the solid slivers under them: with a fixed backdrop-filter layer at
  // the viewport's edge Safari stops painting the document into its bands and
  // fills them with one colour sampled from the page's edge — the slivers make
  // that colour the canvas tint, so the bars take the wallpaper's colour and
  // the tiles end at the viewport, blurred.
  const shellScrolls = (isInMobileApp || isInMacApp) && !nativeHeaderActive;
  // The phone's web header: once the big heading has scrolled under the bar,
  // the bar shows the page's name with the switcher — what the native bar
  // does with its large title. Watched, not computed from scroll offsets:
  // the heading's own box says when it is gone.
  const phoneBrowser = isMobile && !isInMobileApp && !isInMacApp;
  const { headingRef, headingHidden } = useHeadingVisibility();
  // The request-log dock squashes the app only where the shell scrolls an
  // inner container (see `DebugDock`). Wherever the document scrolls — a
  // browser, or under the native header — it overlays the bottom instead, so
  // the page clears it itself. Zero whenever the dock is closed.
  const debugDockHeight = useDebugDockHeight();

  // What the iOS native title menu lists (parob/homecast-cloud#120) — the
  // Home app's chevron menu of homes. Memoised: the header publishes on
  // identity change.
  const nativeHomes = useMemo(
    () => [...homeNameMap.entries()].map(([id, name]) => ({ id, name })),
    [homeNameMap],
  );

  // What the left-edge swipe does (see `useEdgeSwipeOpen` above): out of a
  // room, group or collection to the whole home.
  useEffect(() => {
    edgeSwipeBackRef.current = () => {
      if (!selectedHomeId) return;
      if (selectedRoomId || selectedRoomGroupId || selectedCollectionId) {
        handleSelectHome(selectedHomeId);
      }
    };
  });

  // Auto-refresh while the page is visible:
  //  - every 5s when there's no data at all (first load / empty account)
  //  - every 20s while any home's relay isn't fully connected — relay status
  //    is otherwise push-only, so a client that fetched homes during a relay
  //    blip (or missed the reconnect broadcast) would show a stale offline
  //    state forever. The poll self-heals it without a manual refresh, and
  //    also picks up the reconnecting→offline transition when the server-side
  //    grace expires.
  const anyRelayNotConnected = useMemo(
    () => homes.some(h => isHomeUnserved(h.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- servingVersion is the store's change signal
    [homes, servingVersion]
  );
  useEffect(() => {
    const hasNoData = homes.length === 0 && accessories.length === 0;
    if ((!hasNoData && !anyRelayNotConnected) || !hasContentAccess) return;

    let intervalId: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (intervalId) return;
      intervalId = setInterval(() => {
        refetchHomes();
        if (hasNoData && selectedHomeId) {
          refetchAccessories();
        }
      }, hasNoData ? 5000 : 20000);
    };

    const stopPolling = () => {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        // Refetch immediately when becoming visible
        refetchHomes();
        if (selectedHomeId) {
          refetchAccessories();
        }
        startPolling();
      } else {
        stopPolling();
      }
    };

    // Start polling if page is currently visible
    if (document.visibilityState === 'visible') {
      startPolling();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [homes.length, accessories.length, anyRelayNotConnected, hasContentAccess, selectedHomeId, refetchHomes, refetchAccessories]);

  // Refetch settings when they change anywhere, and the accessories only if
  // the free plan's included set is what changed — that is the one setting
  // that alters which accessories this page may show. Every settings save
  // comes back as this broadcast, including this page's own (the last view
  // it saves, debounced, two seconds after a navigation), and reloading the
  // accessories for each of those emptied the grid for a moment: the page
  // lost its height, the scroll offset clamped to the top, and the home you
  // had just come back to jumped to its top two seconds later.
  const includedAccessoryIdsRef = useRef(includedAccessoryIds);
  includedAccessoryIdsRef.current = includedAccessoryIds;
  useEffect(() => {
    const unsubscribe = serverConnection.subscribeToBroadcasts((message) => {
      if (message.type !== 'settings_updated') return;
      if (import.meta.env.DEV) console.log('[Dashboard] Settings updated, refetching');
      const before = includedAccessoryIdsRef.current;
      refetchSettings().then((result) => {
        let after: string[] = [];
        try {
          const parsed = JSON.parse(result.data?.settings?.data ?? '{}');
          if (Array.isArray(parsed.includedAccessoryIds)) after = parsed.includedAccessoryIds as string[];
        } catch { /* unreadable settings: leave the accessories be */ }
        const same = after.length === before.length && after.every((id, i) => id === before[i]);
        if (same) return;
        invalidateHomeKitCache('accessories', { prefix: true });
        refetchAccessories();
      }).catch(() => { /* the poll and the next broadcast will catch up */ });
    });
    return unsubscribe;
  }, [refetchSettings, refetchAccessories]);

  // Sort homes by custom order or alphabetically
  const sortedHomes = useMemo(() => {
    if (homeOrder.length === 0) {
      return [...homes].sort((a, b) => a.name.localeCompare(b.name));
    }
    const orderMap = new Map(homeOrder.map((id, idx) => [id, idx]));
    return [...homes].sort((a, b) => {
      const aIdx = orderMap.get(a.id);
      const bIdx = orderMap.get(b.id);
      if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
      if (aIdx !== undefined) return -1;
      if (bIdx !== undefined) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [homes, homeOrder]);

  // Edit mode for sidebar - null when viewing a collection (collection edit doesn't affect sidebar)
  

  // Count filtered accessories per home (for free plan, only count included accessories)
  // Ref preserves the last computed value so sidebar doesn't flash all homes during cache re-fetches
  const filteredAccessoryCountByHomeRef = useRef<Map<string, number> | null>(null);
  const filteredAccessoryCountByHome = useMemo(() => {
    if (accountType !== 'free') return null;
    if (!allAccessoriesData) return filteredAccessoryCountByHomeRef.current;
    const includedSet = includedAccessoryIds.length > 0 ? new Set(includedAccessoryIds) : null;
    const counts = new Map<string, number>();
    for (const acc of allAccessoriesData) {
      if (acc.homeId && (!includedSet || includedSet.has(acc.id))) {
        counts.set(acc.homeId, (counts.get(acc.homeId) || 0) + 1);
      }
    }
    filteredAccessoryCountByHomeRef.current = counts;
    return counts;
  }, [accountType, allAccessoriesData, includedAccessoryIds]);

  // Filter hidden homes when not showing hidden items
  const visibleHomes = useMemo(() => {
    // Tutorial demo bypasses every filter — we always render the demo home.
    if (tutorialDemoActive) return sortedHomes;
    // Build set of shared home names to suppress stale owned duplicates
    const sharedHomeNames = new Set(
      sortedHomes.filter(h => h.role && h.role !== 'owner').map(h => h.name.toLowerCase())
    );
    const pendingEnrollmentNames = new Set(
      pendingEnrollments.map(e => e.homeName.toLowerCase())
    );
    return sortedHomes.filter(h => {
      if (!showHiddenItems && visibility.ui.hiddenHomes.includes(h.id)) return false;
      if (filteredAccessoryCountByHome && filteredAccessoryCountByHome.get(h.id) === undefined) return false;
      // Always hide owned homes superseded by a pending cloud enrollment
      if (h.role === 'owner' && pendingEnrollmentNames.has(h.name.toLowerCase())) return false;
      // Hide stale owned homes that are superseded by a shared/cloud-managed home (only when relay disconnected)
      if (h.role === 'owner' && !isHomeServed(h.id) && sharedHomeNames.has(h.name.toLowerCase())) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- servingVersion is the store's change signal
  }, [sortedHomes, visibility.ui.hiddenHomes, showHiddenItems, filteredAccessoryCountByHome, pendingEnrollments, tutorialDemoActive, servingVersion]);

  // Calculate hidden counts for edit mode badges (including cascading hidden devices, avoiding double-counting)
  const hiddenCounts = useMemo(() => {
    // Count explicitly hidden devices, excluding those already in hidden rooms/homes
    const countExplicitDevices = () => {
      const devices = visibility.ui.hiddenDevices;
      const hiddenHomeIds = new Set(visibility.ui.hiddenHomes);
      const hiddenRoomsMap = visibility.ui.hiddenRooms;
      let count = 0;
      for (const homeId in devices) {
        // Skip if home is already hidden (devices counted via home)
        if (hiddenHomeIds.has(homeId)) continue;
        for (const contextId in devices[homeId]) {
          // Skip if room is already hidden (devices counted via room)
          if (hiddenRoomsMap[homeId]?.includes(contextId)) continue;
          count += (devices[homeId][contextId] || []).length;
        }
      }
      return count;
    };

    // Count devices in hidden rooms (cascading), excluding rooms in hidden homes
    const countDevicesInHiddenRooms = () => {
      const hiddenRooms = visibility.ui.hiddenRooms;
      const hiddenHomeIds = new Set(visibility.ui.hiddenHomes);
      let count = 0;
      for (const homeId in hiddenRooms) {
        // Skip if home is already hidden (devices counted via home)
        if (hiddenHomeIds.has(homeId)) continue;
        const hiddenRoomIds = hiddenRooms[homeId] || [];
        for (const roomId of hiddenRoomIds) {
          const room = rooms.find(r => r.id === roomId);
          if (room) {
            count += room.accessoryCount || 0;
          }
        }
      }
      return count;
    };

    // Count devices in hidden homes (cascading)
    const countDevicesInHiddenHomes = () => {
      const hiddenHomeIds = visibility.ui.hiddenHomes;
      let count = 0;
      for (const homeId of hiddenHomeIds) {
        const home = homes.find(h => h.id === homeId);
        if (home) {
          count += home.accessoryCount || 0;
        }
      }
      return count;
    };

    // Count explicitly hidden rooms, excluding those in hidden homes
    const countExplicitRooms = () => {
      const hiddenRooms = visibility.ui.hiddenRooms;
      const hiddenHomeIds = new Set(visibility.ui.hiddenHomes);
      let count = 0;
      for (const homeId in hiddenRooms) {
        // Skip if home is already hidden (rooms counted via home)
        if (hiddenHomeIds.has(homeId)) continue;
        count += (hiddenRooms[homeId] || []).length;
      }
      return count;
    };

    // Count rooms in hidden homes (cascading)
    const countRoomsInHiddenHomes = () => {
      const hiddenHomeIds = visibility.ui.hiddenHomes;
      let count = 0;
      for (const homeId of hiddenHomeIds) {
        const home = homes.find(h => h.id === homeId);
        if (home) {
          count += home.roomCount || 0;
        }
      }
      return count;
    };

    // Count explicitly hidden groups, excluding those in hidden homes
    const countGroups = () => {
      const groups = visibility.ui.hiddenGroups;
      const hiddenHomeIds = new Set(visibility.ui.hiddenHomes);
      let count = 0;
      for (const homeId in groups) {
        if (hiddenHomeIds.has(homeId)) continue;
        count += (groups[homeId] || []).length;
      }
      return count;
    };

    // Calculate total hidden devices (no double counting)
    const getTotalHiddenDevices = () => {
      const explicit = countExplicitDevices();
      const inHiddenRooms = countDevicesInHiddenRooms();
      const inHiddenHomes = countDevicesInHiddenHomes();
      return explicit + inHiddenRooms + inHiddenHomes;
    };

    // Calculate total hidden rooms (no double counting)
    const getTotalHiddenRooms = () => {
      const explicit = countExplicitRooms();
      const inHiddenHomes = countRoomsInHiddenHomes();
      return explicit + inHiddenHomes;
    };

    return {
      ui: {
        homes: (visibility.ui.hiddenHomes || []).length,
        rooms: getTotalHiddenRooms(),
        groups: countGroups(),
        devices: getTotalHiddenDevices(),
      },
    };
  }, [visibility, rooms, homes]);

  // Handle home drag start - track which home is being dragged
  const handleHomeDragStart = useCallback((event: { active: { id: string | number } }) => {
    setDraggingHomeId(String(event.active.id));
    beginLift();
  }, [beginLift]);

  const handleHomeDragCancel = useCallback(() => {
    setDraggingHomeId(null);
    endLift();
  }, [endLift]);

  // Handle home drag end
  const handleHomeDragEnd = useCallback(async (event: DragEndEvent) => {
    setDraggingHomeId(null);
    endLift();
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = sortedHomes.findIndex(h => h.id === active.id);
    const newIndex = sortedHomes.findIndex(h => h.id === over.id);

    if (oldIndex === -1 || newIndex === -1) return;

    const newOrder = arrayMove(sortedHomes.map(h => h.id), oldIndex, newIndex);

    // Optimistic update - apply immediately, revert on failure
    const previous = homeOrder;
    setHomeOrder(newOrder);
    const success = await saveSettings({ homeOrder: newOrder }, 'homeOrder', true);
    if (!success) setHomeOrder(previous);
  }, [sortedHomes, homeOrder, saveSettings]);

  // Sort rooms by custom order (per home) or alphabetically
  // Uses entity layout (StoredEntity) for room order
  const sortedRooms = useMemo(() => {
    if (!selectedHomeId) return [...rooms].sort((a, b) => a.name.localeCompare(b.name));
    const order = homeLayout?.roomOrder || [];
    if (order.length === 0) {
      // No custom order, sort alphabetically
      return [...rooms].sort((a, b) => a.name.localeCompare(b.name));
    }
    // Sort by custom order, with any new rooms at the end (alphabetically)
    const orderMap = new Map(order.map((id, idx) => [id, idx]));
    return [...rooms].sort((a, b) => {
      const aIdx = orderMap.get(a.id);
      const bIdx = orderMap.get(b.id);
      if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
      if (aIdx !== undefined) return -1;
      if (bIdx !== undefined) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [rooms, selectedHomeId, homeLayout?.roomOrder]);

  // Count filtered accessories per room (for free plan sidebar filtering)
  const filteredAccessoryCountByRoom = useMemo(() => {
    if (accountType !== 'free') return null;
    const counts = new Map<string, number>();
    for (const acc of accessories) {
      if (acc.roomId) {
        counts.set(acc.roomId, (counts.get(acc.roomId) || 0) + 1);
      }
    }
    return counts;
  }, [accountType, accessories]);

  // Room IDs that have at least one allowed accessory (for free plan room group filtering)
  const allowedRoomIds = useMemo(() => {
    if (!filteredAccessoryCountByRoom) return null;
    return new Set(filteredAccessoryCountByRoom.keys());
  }, [filteredAccessoryCountByRoom]);

  /*
   * Hidden rooms come back as soon as the hold takes, not when you let go.
   *
   * `showHiddenItems` now does too, so the `||` is belt and braces rather than
   * the load-bearing difference it once was: this stayed true through the drop
   * while the tile reveal was still deferred, and it keeps rooms revealed on the
   * menu route, where no lift ever happens.
   *
   * Declared here rather than beside `filteredRooms` because `sidebarTree`
   * below reads it too, and a `const` referenced above its declaration is a
   * temporal-dead-zone throw at render, not a lint warning.
   */
  const revealHiddenRooms = showHiddenItems || (isTouchDevice && editMode);

  // Filter hidden rooms when not in edit mode, and exclude rooms that are in room groups.
  // This feeds the sidebar tree only, so it asks the `menu` surface.
  const visibleRooms = useMemo(() => {
    if (!selectedHomeId) return sortedRooms;
    return sortedRooms.filter(r => {
      // Exclude rooms hidden from the menu
      if (isRoomHidden(selectedHomeId, r.id, 'menu')) return false;
      // Exclude rooms that are in a room group
      const normalizedId = r.id.toLowerCase().replace(/-/g, '');
      if (roomIdsInGroups.has(normalizedId)) return false;
      // Hide rooms with no filtered accessories on free plan
      if (filteredAccessoryCountByRoom && !filteredAccessoryCountByRoom.has(r.id)) return false;
      return true;
    });
  }, [sortedRooms, selectedHomeId, isRoomHidden, roomIdsInGroups, filteredAccessoryCountByRoom]);

  // Optimistic state for sidebar order (for smooth drag-and-drop)
  const [optimisticSidebarOrder, setOptimisticSidebarOrder] = useState<string[] | null>(null);
  // Optimistic state for room group room orders (groupEntityId -> roomIds)
  const [optimisticGroupRoomOrders, setOptimisticGroupRoomOrders] = useState<Record<string, string[]>>({});

  // Create combined sidebar items (rooms + room groups + rooms inside groups) for unified sorting
  // Build sidebar as a tree structure (rooms and room groups with children)
  const sidebarTree = useMemo((): TreeItem[] => {
    // Build lookup maps for fast access
    const roomMap = new Map(visibleRooms.map(r => [r.id, r]));
    const allRoomsMap = new Map(rooms.map(r => [r.id.toLowerCase().replace(/-/g, ''), r]));
    const groupMap = new Map(roomGroups.map(g => [`room-group-${g.entityId}`, g]));

    // Use optimistic order if available, otherwise use saved order
    const savedOrder = optimisticSidebarOrder || homeLayout?.roomOrder || [];

    // Helper to get room IDs for a group (uses optimistic order if available)
    const getGroupRoomIds = (group: typeof roomGroups[0]) => {
      return optimisticGroupRoomOrders[group.entityId] || group.roomIds;
    };

    // Helper to build children for a room group, filtering out empty rooms on free plan
    const buildGroupChildren = (group: typeof roomGroups[0]): TreeItem[] => {
      const children: TreeItem[] = [];
      for (const roomId of getGroupRoomIds(group)) {
        const normalizedId = roomId.toLowerCase().replace(/-/g, '');
        const room = allRoomsMap.get(normalizedId);
        if (!room) continue;
        // On free plan, skip rooms with no included accessories
        if (allowedRoomIds && !allowedRoomIds.has(room.id)) continue;
        children.push({
          id: room.id,
          type: 'room',
          data: room,
          children: [],
        });
      }
      return children;
    };

    const items: TreeItem[] = [];
    const usedIds = new Set<string>();

    // First, add items in saved order
    for (const id of savedOrder) {
      if (usedIds.has(id)) continue;

      if (id.startsWith('room-group-')) {
        const group = groupMap.get(id);
        if (group) {
          const children = buildGroupChildren(group);
          // Hide empty room groups on free plan
          if (allowedRoomIds && children.length === 0) continue;
          items.push({
            id,
            type: 'roomGroup',
            data: group,
            children,
          });
          usedIds.add(id);
        }
      } else if (!id.startsWith('in-group-')) {
        const room = roomMap.get(id);
        if (room) {
          items.push({
            id: room.id,
            type: 'room',
            data: room,
            children: [],
          });
          usedIds.add(room.id);
        }
      }
    }

    // Add any remaining rooms not in saved order (at the end, sorted by name)
    const remainingRooms = visibleRooms
      .filter(r => !usedIds.has(r.id))
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const room of remainingRooms) {
      items.push({
        id: room.id,
        type: 'room',
        data: room,
        children: [],
      });
    }

    // Add any remaining room groups not in saved order (at the end)
    for (const group of roomGroups) {
      const id = `room-group-${group.entityId}`;
      if (!usedIds.has(id)) {
        const children = buildGroupChildren(group);
        // Hide empty room groups on free plan
        if (allowedRoomIds && children.length === 0) continue;
        items.push({
          id,
          type: 'roomGroup',
          data: group,
          children,
        });
        usedIds.add(id);
      }
    }

    /**
     * A room hidden from the menu sits at the bottom of it, and only once edit
     * mode reveals it — the same rule the home view already uses, and the only
     * way back for a room whose row is otherwise gone. `visibleRooms` has
     * already dropped them when nothing is revealing, so this is a reorder in
     * practice; it filters too so the two can never disagree.
     */
    return orderMenuTreeHiddenLast(
      items,
      hiddenRoomsFor(homeLayout?.visibility, 'menu'),
      revealHiddenRooms,
    );
  }, [visibleRooms, rooms, roomGroups, homeLayout?.roomOrder, homeLayout?.visibility, revealHiddenRooms, optimisticSidebarOrder, optimisticGroupRoomOrders, allowedRoomIds]);

  // Get root-level sortable IDs (rooms and room groups at top level)
  const sidebarRootIds = useMemo(() => {
    return sidebarTree.map(item => item.id);
  }, [sidebarTree]);

  // Get room IDs for a specific group (for in-group dragging)
  const getGroupRoomIds = useCallback((groupEntityId: string) => {
    const group = sidebarTree.find(item => item.id === `room-group-${groupEntityId}`);
    if (group?.type === 'roomGroup') {
      return group.children.map(child => child.id);
    }
    return [];
  }, [sidebarTree]);

  // Get sortable IDs based on current drag context
  const sidebarSortableIds = useMemo(() => {
    if (sidebarDragGroupContext) {
      // Dragging within a group - only that group's rooms are sortable
      return getGroupRoomIds(sidebarDragGroupContext);
    }
    // Dragging at root level - root items are sortable
    return sidebarRootIds;
  }, [sidebarDragGroupContext, sidebarRootIds, getGroupRoomIds]);

  // Clear optimistic state when layout updates from server
  useEffect(() => {
    if (homeLayout?.roomOrder) {
      setOptimisticSidebarOrder(null);
    }
  }, [homeLayout?.roomOrder]);

  // Clear optimistic group room orders when roomGroups updates from server
  useEffect(() => {
    setOptimisticGroupRoomOrders({});
  }, [roomGroups]);

  // Helper to get group by entityId
  const getGroupByEntityId = useCallback((entityId: string) => {
    return roomGroups.find(g => g.entityId === entityId);
  }, [roomGroups]);

  // Handle sidebar drag start - determine drag context (within group or at root)
  const handleSidebarDragStart = useCallback((event: DragStartEvent) => {
    const activeId = String(event.active.id);
    setSidebarActiveId(activeId);
    beginLift();

    // Check if this item is inside a group
    for (const item of sidebarTree) {
      if (item.type === 'roomGroup') {
        const group = item.data as { entityId: string };
        if (item.children.some(child => child.id === activeId)) {
          // Dragging a room inside a group
          setSidebarDragGroupContext(group.entityId);
          return;
        }
      }
    }
    // Dragging at root level
    setSidebarDragGroupContext(null);
  }, [sidebarTree]);

  // Handle sidebar drag end - simple reordering within context
  const handleSidebarDragEnd = useCallback(async (event: DragEndEvent) => {
    const { active, over } = event;

    // Reset state
    const groupContext = sidebarDragGroupContext;
    setSidebarActiveId(null);
    setSidebarDragGroupContext(null);
    endLift();

    if (!over || active.id === over.id || !selectedHomeId) return;

    const activeId = String(active.id);
    const overId = String(over.id);

    if (groupContext) {
      // Reordering within a group
      const group = roomGroups.find(g => g.entityId === groupContext);
      if (!group) return;

      const roomIds = optimisticGroupRoomOrders[groupContext] || group.roomIds;
      const normalizedActiveId = activeId.toLowerCase().replace(/-/g, '');
      const normalizedOverId = overId.toLowerCase().replace(/-/g, '');

      const oldIndex = roomIds.findIndex(id => id.toLowerCase().replace(/-/g, '') === normalizedActiveId);
      const newIndex = roomIds.findIndex(id => id.toLowerCase().replace(/-/g, '') === normalizedOverId);

      if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
        const newRoomIds = arrayMove(roomIds, oldIndex, newIndex);
        setOptimisticGroupRoomOrders(prev => ({ ...prev, [groupContext]: newRoomIds }));
        handleUpdateRoomGroupRooms(groupContext, newRoomIds);
      }
    } else {
      // Reordering at root level
      const rootIds = sidebarTree.map(item => item.id);
      const oldIndex = rootIds.indexOf(activeId);
      const newIndex = rootIds.indexOf(overId);

      if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
        const newOrder = arrayMove(rootIds, oldIndex, newIndex);
        setOptimisticSidebarOrder(newOrder);
        await updateHomeLayout(prev => ({ ...prev, roomOrder: newOrder }));
      }
    }
  }, [sidebarDragGroupContext, sidebarTree, selectedHomeId, updateHomeLayout, handleUpdateRoomGroupRooms, optimisticGroupRoomOrders, roomGroups]);

  // Clear state on drag cancel
  const handleSidebarDragCancel = useCallback(() => {
    setSidebarActiveId(null);
    setSidebarDragGroupContext(null);
    endLift();
  }, [endLift]);

  // Parse collection payload to get groups for sidebar
  const collectionPayload = useMemo((): CollectionPayload => {
    if (!selectedCollection) return { groups: [], items: [] };
    return parseCollectionPayload(selectedCollection.payload);
  }, [selectedCollection]);

  // Count items per group for display
  const collectionGroupItemCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const group of collectionPayload.groups) {
      counts[group.id] = collectionPayload.items.filter(item => item.group_id === group.id).length;
    }
    return counts;
  }, [collectionPayload]);

  // Derived values for search prioritization
  const selectedRoomName = useMemo(() => {
    if (!selectedRoomId) return null;
    return rooms.find(r => r.id === selectedRoomId)?.name || null;
  }, [selectedRoomId, rooms]);

  const searchCollectionItemIds = useMemo(() => {
    if (!selectedCollectionId || collectionPayload.items.length === 0) return null;
    const ids = new Set<string>();
    for (const item of collectionPayload.items) {
      if (item.accessory_id) ids.add(item.accessory_id);
      if (item.service_group_id) ids.add(item.service_group_id);
    }
    return ids.size > 0 ? ids : null;
  }, [selectedCollectionId, collectionPayload.items]);

  // Handle collection group drag end (reorder groups)
  const handleCollectionGroupDragEnd = useCallback(async (event: DragEndEvent) => {
    const { active, over } = event;
    endLift();
    if (!over || active.id === over.id || !selectedCollection) return;

    const groups = collectionPayload.groups;
    const oldIndex = groups.findIndex(g => g.id === active.id);
    const newIndex = groups.findIndex(g => g.id === over.id);

    if (oldIndex === -1 || newIndex === -1) return;

    const newGroups = arrayMove(groups, oldIndex, newIndex);
    const newPayload: CollectionPayload = {
      ...collectionPayload,
      groups: newGroups,
    };

    // Optimistically update the selected collection
    const updatedCollection = {
      ...selectedCollection,
      payload: JSON.stringify(newPayload),
    };
    setSelectedCollection(updatedCollection);

    // Save to backend
    try {
      await updateCollectionMutation({
        variables: {
          collectionId: selectedCollection.id,
          payload: JSON.stringify(newPayload),
        },
      });
    } catch {
      // Revert on failure
      setSelectedCollection(selectedCollection);
      toast.error('Failed to reorder groups');
    }
  }, [selectedCollection, collectionPayload, updateCollectionMutation]);

  // Handle sidebar group rename
  const handleSidebarGroupRename = useCallback(async (newName: string) => {
    if (!selectedCollection || !sidebarRenamingGroup || !newName.trim()) return;
    const updatedGroups = collectionPayload.groups.map(g =>
      g.id === sidebarRenamingGroup.id ? { ...g, name: newName.trim() } : g
    );
    const newPayload = { ...collectionPayload, groups: updatedGroups };
    try {
      const result = await updateCollectionMutation({
        variables: { collectionId: selectedCollection.id, payload: JSON.stringify(newPayload) },
      });
      if (result.data?.updateCollection) {
        setSelectedCollection(result.data.updateCollection);
        toast.success('Group renamed');
      }
    } catch {
      toast.error('Failed to rename group');
    }
    setSidebarRenamingGroup(null);
  }, [selectedCollection, sidebarRenamingGroup, collectionPayload, updateCollectionMutation]);

  // Handle sidebar group delete
  const handleSidebarGroupDelete = useCallback(async () => {
    if (!selectedCollection || !sidebarDeletingGroupId) return;
    const updatedGroups = collectionPayload.groups.filter(g => g.id !== sidebarDeletingGroupId);
    const updatedItems = collectionPayload.items.map(item =>
      item.group_id === sidebarDeletingGroupId ? { ...item, group_id: undefined } : item
    );
    const newPayload = { ...collectionPayload, groups: updatedGroups, items: updatedItems };
    try {
      const result = await updateCollectionMutation({
        variables: { collectionId: selectedCollection.id, payload: JSON.stringify(newPayload) },
      });
      if (result.data?.updateCollection) {
        setSelectedCollection(result.data.updateCollection);
        if (selectedCollectionGroupId === sidebarDeletingGroupId) {
          handleSelectCollectionGroup(null);
        }
        toast.success('Group deleted');
      }
    } catch {
      toast.error('Failed to delete group');
    }
    setSidebarDeletingGroupId(null);
  }, [selectedCollection, sidebarDeletingGroupId, collectionPayload, selectedCollectionGroupId, updateCollectionMutation]);

  // Handle sidebar collection rename
  const handleSidebarCollectionRename = useCallback(async (newName: string) => {
    if (!sidebarRenamingCollection || !newName.trim()) return;
    try {
      const result = await updateCollectionMutation({
        variables: { collectionId: sidebarRenamingCollection.id, name: newName.trim() },
      });
      if (result.data?.updateCollection) {
        if (selectedCollection?.id === sidebarRenamingCollection.id) {
          setSelectedCollection(result.data.updateCollection);
        }
        refetchCollectionsRef.current?.();
        toast.success('Collection renamed');
      }
    } catch {
      toast.error('Failed to rename collection');
    }
    setSidebarRenamingCollection(null);
  }, [sidebarRenamingCollection, selectedCollection, updateCollectionMutation]);

  // Handle sidebar collection delete
  const handleSidebarCollectionDelete = useCallback(async () => {
    if (!sidebarDeletingCollection) return;
    try {
      const result = await deleteCollectionMutation({
        variables: { collectionId: sidebarDeletingCollection.id },
      });
      if (result.data?.deleteCollection) {
        if (selectedCollection?.id === sidebarDeletingCollection.id) {
          setSelectedCollection(null);
        }
        refetchCollectionsRef.current?.();
        toast.success('Collection deleted');
      }
    } catch {
      toast.error('Failed to delete collection');
    }
    setSidebarDeletingCollection(null);
  }, [sidebarDeletingCollection, selectedCollection, deleteCollectionMutation]);

  // Get set of accessory IDs that are in service groups.
  // Groups may reference members via `accessoryIds` or `serviceIds` — resolve
  // service IDs back to their owning accessory so either form dedupes the
  // accessory out of the ungrouped list.
  const groupedAccessoryIds = useMemo(() => {
    const ids = new Set<string>();
    const serviceOwner = new Map<string, string>();
    for (const acc of accessories) {
      for (const svc of acc.services ?? []) serviceOwner.set(svc.id, acc.id);
    }
    for (const g of serviceGroups) {
      for (const id of g.accessoryIds ?? []) ids.add(id);
      for (const sid of g.serviceIds ?? []) {
        const ownerId = serviceOwner.get(sid);
        if (ownerId) ids.add(ownerId);
      }
    }
    return ids;
  }, [serviceGroups, accessories]);

  // Toggle compact mode (optimistic update with transition for smooth UI)
  const toggleCompactMode = useCallback((value: boolean) => {
    startCompactModeTransition(() => {
      setCompactModeRaw(value);
    });
    saveSettings({ compactMode: value }, 'compactMode');
  }, [saveSettings]);

  const changeTabBarMode = useCallback((mode: TabBarMode) => {
    setTabBarMode(mode);
    saveSettings({ tabBarMode: mode }, 'tabBarMode');
  }, [saveSettings]);

  // Toggle hide info devices (optimistic)
  const toggleHideInfoDevices = useCallback((value: boolean) => {
    setHideInfoDevices(value);
    saveSettings({ hideInfoDevices: value }, 'hideInfoDevices');
  }, [saveSettings]);

  // Toggle hide accessory counts (optimistic)
  const toggleHideAccessoryCounts = useCallback((value: boolean) => {
    setHideAccessoryCounts(value);
    saveSettings({ hideAccessoryCounts: value }, 'hideAccessoryCounts');
  }, [saveSettings]);

  // Change layout mode (optimistic)
  const changeLayoutMode = useCallback((mode: 'grid' | 'masonry') => {
    setLayoutMode(mode);
    saveSettings({ layoutMode: mode }, 'layoutMode');
  }, [saveSettings]);

  // Toggle group by room (optimistic)
  const toggleGroupByRoom = useCallback((value: boolean) => {
    setGroupByRoom(value);
    saveSettings({ groupByRoom: value }, 'groupByRoom');
  }, [saveSettings]);

  const toggleDeveloperMode = useCallback((value: boolean) => {
    setDeveloperMode(value);
    if (!value) setRequestPanelEnabled(false);
    saveSettings({ developerMode: value }, 'developerMode');
  }, [saveSettings]);

  const toggleSendActivityLogs = useCallback((value: boolean) => {
    setSendActivityLogs(value);
    saveSettings({ sendActivityLogs: value }, 'sendActivityLogs');
  }, [saveSettings]);

  // Push both flags down to the activity-logging gate. The emitters that ask it
  // — the connection router, the relay socket — are plain modules outside React
  // and are asked on every request, so they cannot read this state directly.
  useEffect(() => {
    setActivityLoggingFlags({ developerMode, sendActivityLogs });
  }, [developerMode, sendActivityLogs]);

  // Apply the text size setting.
  //
  // This used to move the root font size (16/18/20px), which made every rem in
  // the app move with it — button heights, the tab bar, icons, padding, the
  // sidebar. "Small" shrank the interface rather than the type in it, which is
  // not what the setting says it does.
  //
  // So the root font size is now fixed, at the rung the default (large) sat on,
  // and the setting drives `--text-scale` instead. Only Tailwind's `text-*`
  // tokens and the inherited body size multiply by it (see tailwind.config.ts
  // and index.css), so type is the same size at every rung as it was before
  // — 0.875rem × 20px × 0.8 is the same 14px it was at a 16px root — while
  // everything around it holds still.
  useEffect(() => {
    document.documentElement.style.fontSize = `${TEXT_SCALE_BASE_PX}px`;
    document.documentElement.style.setProperty('--text-scale', String(TEXT_SCALES[fontSize]));
  }, [fontSize]);


  // Editing adds two action buttons to the trailing edge of every row, which
  // eats into the space the home or room name had. Widening the panel gives the
  // name that space back rather than making you guess which room you are hiding.
  //
  // One width at every text size: the panel is chrome, and it stopped tracking
  // the setting when the setting stopped resizing chrome. These are the numbers
  // large used, which is the default and so what almost everyone already had.
  // The sidebar widens while editing, which reflows the column beside it — so
  // when the mode was entered by a lift, that waits for the drop rather than
  // moving the grid under the finger. On a phone the sidebar is a closed
  // overlay, so this is invisible there either way.
  const editingSidebar = isTouchDevice && editMode && !liftInFlight;
  const EDIT_SIDEBAR_EXTRA = 56;
  // The panel grows with the window above a threshold rather than staying a
  // flat 248px — see lib/sidebar-width.ts for the curve and why. Editing's
  // 56px goes in as the clamp's `extra`, so the mode widens the panel by
  // exactly that much at every window width rather than losing it to the
  // ceiling on a wide screen.
  const sidebarExtra = editingSidebar ? EDIT_SIDEBAR_EXTRA : 0;
  const sidebarWidth = sidebarWidthCss(sidebarExtra);
  const mobileSidebarWidth = 296 + sidebarExtra;

  // Change font size (optimistic)
  const changeFontSize = useCallback((size: 'small' | 'medium' | 'large') => {
    setFontSize(size);
    saveSettings({ fontSize: size }, 'fontSize');
  }, [saveSettings]);

  // Change icon style (optimistic)
  const changeIconStyle = useCallback((style: 'standard' | 'colourful') => {
    setIconStyle(style);
    saveSettings({ iconStyle: style }, 'iconStyle');
    // Also save to collection layout if viewing a collection (for shared views)
    if (selectedCollectionId && updateCollectionLayout) {
      updateCollectionLayout((prev) => ({ ...prev, iconStyle: style }));
    }
  }, [saveSettings, selectedCollectionId, updateCollectionLayout]);

  // Toggle auto backgrounds (optimistic)
  const toggleAutoBackgrounds = useCallback((value: boolean) => {
    setAutoBackgrounds(value);
    saveSettings({ autoBackgrounds: value }, 'autoBackgrounds');
  }, [saveSettings]);

  // Toggle the status readings under a home's name (optimistic)
  const toggleShowHomeStatus = useCallback((value: boolean) => {
    setShowHomeStatus(value);
    saveSettings({ showHomeStatus: value }, 'showHomeStatus');
  }, [saveSettings]);

  // Toggle full width (optimistic, browser-only)
  const toggleFullWidth = useCallback((value: boolean) => {
    setFullWidth(value);
    saveSettings({ fullWidth: value }, 'fullWidth');
  }, [saveSettings]);

  // Helper to copy text - uses native app when in WebView, falls back to clipboard API
  const copyToClipboard = useCallback((text: string): boolean => {
    const win = window as Window & { webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string; text?: string }) => void } } } };
    if (win.webkit?.messageHandlers?.homecast) {
      win.webkit.messageHandlers.homecast.postMessage({ action: 'copy', text });
    } else {
      navigator.clipboard.writeText(text);
    }
    return true;
  }, []);

  // Copy URL to clipboard with a unique key
  // Open settings to a specific tab
  const openSettingsTo = useCallback((tab: SettingsTab) => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
    updateUrlParams({ settings: tab });
  }, [updateUrlParams]);

  // Handle widget click to expand/collapse
  const handleWidgetClick = useCallback((widgetId: string) => {
    // Expanding is not arranging. The tile itself already refuses in edit mode,
    // but compact tiles are expanded by *this* wrapper rather than by the card,
    // so gating WidgetCard alone left them opening anyway.
    if (isTouchDevice && editMode) return;
    setExpandedWidgetId(prev => prev === widgetId ? null : widgetId);
  }, [isTouchDevice, editMode]);

  // Ref for collapse timeout
  const collapseTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Collapse with small delay when mouse leaves (allows time to enter expanded overlay)
  const handleWidgetMouseLeave = useCallback(() => {
    collapseTimeoutRef.current = setTimeout(() => {
      // Moving the pointer away is not the same as being finished. A widget
      // with a field in it — a virtual accessory's text box, its date picker,
      // whose native popup renders outside the tile entirely — has to survive
      // the pointer leaving, or it unmounts mid-edit and the change is lost
      // before the field can commit it. Focus says whether they are still in
      // there; the pointer doesn't.
      if (document.activeElement?.closest('[data-expandable-widget]')) return;
      setExpandedWidgetId(null);
    }, 100);
  }, []);

  // Cancel pending collapse (when entering expanded overlay)
  const cancelCollapseTimeout = useCallback(() => {
    if (collapseTimeoutRef.current) {
      clearTimeout(collapseTimeoutRef.current);
      collapseTimeoutRef.current = null;
    }
  }, []);

  // Collapse expanded widget
  const collapseExpandedWidget = useCallback(() => {
    cancelCollapseTimeout();
    setExpandedWidgetId(null);
  }, [cancelCollapseTimeout]);

  // Handle group toggle (power on/off all accessories in group)
  const handleGroupToggle = useCallback(async (groupId: string, newValue: boolean, homeId?: string) => {
    const effectiveHomeId = homeId || selectedHomeId;
    if (!effectiveHomeId) return;
    const targetHome = homes.find(h => h.id === effectiveHomeId);
    if (isViewOnly || targetHome?.role === 'view') {
      toast.error('View-only access: you cannot control devices in this home');
      return;
    }

    // Mark this as a pending group update to prevent stale server updates from overwriting
    // 'power_state' is what the request below actually sends. Marking 'on'
    // built a key nothing would ever echo, so the guard never fired.
    markGroupPendingUpdate(groupId, 'power_state', newValue);

    // Find all accessories in this group and update cache optimistically
    const group = serviceGroups.find(g => g.id === groupId) || allServiceGroupsData?.find(g => g.id === groupId);
    if (group) {
      for (const accessoryId of group.accessoryIds) {
        // Try both 'on' and 'power_state' characteristic types
        updateCharacteristicInCache(accessoryId, 'power_state', JSON.stringify(newValue));
      }
    }

    try {
      // Always use relay (local loopback in Mac app, WebSocket in browser)
      await trackWrite(
        // Members too, so an expanded group's own tiles ring with it.
        [groupKey(groupId), ...(group?.accessoryIds ?? []).map(accessoryKey)],
        serverConnection.request('serviceGroup.set', {
          homeId: effectiveHomeId,
          groupId,
          characteristicType: 'power_state',
          value: newValue
        }),
      );
      // Real-time updates via WebSocket will sync the values
    } catch (error: any) {
      console.error('Failed to toggle group:', error);
      const msg = error instanceof HomecastError
        ? `${error.code}: ${error.message}`
        : 'Failed to control group';
      toast.error(msg);
      // Revert optimistic update on error
      if (group) {
        for (const accessoryId of group.accessoryIds) {
          updateCharacteristicInCache(accessoryId, 'on', JSON.stringify(!newValue));
          updateCharacteristicInCache(accessoryId, 'power_state', JSON.stringify(!newValue));
        }
      }
    }
  }, [selectedHomeId, serviceGroups, allServiceGroupsData, homes, updateCharacteristicInCache, isViewOnly]);

  // Handle group slider (e.g., brightness for all accessories in group)
  const handleGroupSlider = useCallback(async (groupId: string, characteristicType: string, value: number, homeId?: string) => {
    const effectiveHomeId = homeId || selectedHomeId;
    if (!effectiveHomeId) return;
    const targetHome = homes.find(h => h.id === effectiveHomeId);
    if (isViewOnly || targetHome?.role === 'view') {
      toast.error('View-only access: you cannot control devices in this home');
      return;
    }

    // Mark this as a pending group update to prevent stale server updates from overwriting
    markGroupPendingUpdate(groupId, characteristicType, value);

    // Find all accessories in this group
    const group = serviceGroups.find(g => g.id === groupId) || allServiceGroupsData?.find(g => g.id === groupId);
    if (!group) return;

    // Capture previous values for revert
    const previousValues: Record<string, number | null> = {};
    for (const accessoryId of group.accessoryIds) {
      const accessory = accessories.find(a => a.id === accessoryId);
      if (accessory) {
        for (const service of accessory.services || []) {
          for (const char of service.characteristics || []) {
            if (char.characteristicType === characteristicType) {
              previousValues[accessoryId] = char.value !== undefined ? Number(char.value) : null;
              break;
            }
          }
        }
      }
    }

    // Update cache optimistically
    for (const accessoryId of group.accessoryIds) {
      updateCharacteristicInCache(accessoryId, characteristicType, JSON.stringify(value));
    }

    try {
      // Always use relay (local loopback in Mac app, WebSocket in browser)
      await trackWrite(
        [groupKey(groupId), ...group.accessoryIds.map(accessoryKey)],
        serverConnection.request('serviceGroup.set', {
          homeId: effectiveHomeId,
          groupId,
          characteristicType,
          value
        }),
      );
      // Real-time updates via WebSocket will sync the values
    } catch (error: any) {
      console.error('Failed to set group slider:', error);
      const msg = error instanceof HomecastError
        ? `${error.code}: ${error.message}`
        : 'Failed to control group';
      toast.error(msg);
      // Revert optimistic update on error
      for (const accessoryId of group.accessoryIds) {
        const prevValue = previousValues[accessoryId];
        if (prevValue !== null && prevValue !== undefined) {
          updateCharacteristicInCache(accessoryId, characteristicType, JSON.stringify(prevValue));
        }
      }
    }
  }, [selectedHomeId, serviceGroups, allServiceGroupsData, homes, accessories, updateCharacteristicInCache, isViewOnly]);

  // Auto-select home: use saved preference, or primary home, or first home
  // But NOT if a collection is selected
  // Uses visibleHomes so free-plan users don't land on a home with 0 included accessories
  useEffect(() => {
    // A skipped first fetch is not loading, but it has not established that
    // the selected home is gone. Keep URL/saved intent until a list arrives.
    if (!hasHomeList || selectedCollectionId || selectedEnrollmentId) {
      return;
    }
    if (visibleHomes.length > 0) {
      // Check pendingHomeId (immediate) since selectedHomeId uses deferred transition
      // Verify it exists in visibleHomes (not just homes) so free-plan filtering is respected
      if (pendingHomeId && visibleHomes.some(h => h.id === pendingHomeId)) {
        return; // Keep current selection
      }
      // Otherwise, select primary or first visible home
      const primaryHome = visibleHomes.find(h => h.isPrimary);
      const homeToSelect = primaryHome?.id || visibleHomes[0].id;
      setSelectedHomeId(homeToSelect);
      setPendingHomeId(homeToSelect);
      localStorage.setItem('homecast-selected-home', homeToSelect);
    } else if (!homesLoading && pendingHomeId) {
      // No homes available (new user, all homes removed) — clear stale selection
      // so we don't fetch/display another user's background
      setSelectedHomeId(null);
      setPendingHomeId(null);
      localStorage.removeItem('homecast-selected-home');
      localStorage.removeItem('homecast-selected-room');
    }
    // Note: intentionally not including selectedHomeId to prevent oscillation during transitions
    // pendingHomeId is the source of truth for user intent
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleHomes, pendingHomeId, homesLoading, hasHomeList, selectedCollectionId, selectedEnrollmentId, setSelectedHomeId]);

  // Validate saved room belongs to current home's rooms
  // Skip during home transitions — rooms are stale (from the old home) until
  // the deferred selectedHomeId commits, so validating would incorrectly clear the room
  useEffect(() => {
    if (isHomeSwitching) return;
    if (rooms.length > 0 && selectedRoomId) {
      if (!rooms.some(r => r.id === selectedRoomId)) {
        setSelectedRoomId(null);
        localStorage.removeItem('homecast-selected-room');
      }
    }
  }, [rooms, selectedRoomId, isHomeSwitching]);

  // Group accessories by room
  const accessoriesByRoom = useMemo(() => {
    const grouped: Record<string, HomeKitAccessory[]> = Object.fromEntries(rooms.map(room => [room.name, []]));
    grouped[HOME_LEVEL_ROOM] = [];
    for (const accessory of accessories) {
      // An accessory with no room belongs to the home rather than to any part
      // of it. HomeKit has no such thing, so this only happens for helper
      // accessories — but the bucket is about placement, not about what put
      // something in it, and it renders first and unlabelled.
      //
      // On a share link it also happens by design: what a link grants outside
      // any room of its own — a collection's ungrouped accessories — is laid
      // out on the home itself (share/household.ts).
      const roomName = accessory.roomName
        || ((accessory as { isVirtual?: boolean }).isVirtual || isShare ? HOME_LEVEL_ROOM : 'Unknown Room');
      if (!grouped[roomName]) {
        grouped[roomName] = [];
      }
      grouped[roomName].push(accessory);
    }
    return grouped;
  }, [accessories, rooms]);

  // Get service groups that have accessories in a specific room
  const getGroupsForRoom = useCallback((roomAccessories: HomeKitAccessory[]) => {
    const accessoryIds = new Set(roomAccessories.map(a => a.id));
    return serviceGroups.filter(group =>
      group.accessoryIds.some(id => accessoryIds.has(id))
    );
  }, [serviceGroups]);

  // Get accessories in a group
  const getAccessoriesInGroup = useCallback((group: HomeKitServiceGroup) => {
    return accessories.filter(a => group.accessoryIds.includes(a.id));
  }, [accessories]);

  /**
   * The same, over every loaded home.
   *
   * `accessories` is the selected home's list, so a group pinned to the tab bar
   * while another home is on screen would resolve to zero members and render an
   * empty control.
   */
  const getAccessoriesInGroupAllHomes = useCallback((group: HomeKitServiceGroup) => {
    return (allAccessoriesRef.current || []).filter(a => group.accessoryIds.includes(a.id));
  }, []);

  // Categorize accessories by type
  const getAccessoryCategory = useCallback((accessory: HomeKitAccessory): string => {
    const category = accessory.category?.toLowerCase() || '';
    const serviceTypes = (accessory.services || []).map(s => s.serviceType.toLowerCase());

    if (accessory.camera?.snapshot || accessory.camera?.stream) return 'Cameras';
    if (category === 'bridge' || category === 'range extender') return 'Bridges & Hubs';
    if (serviceTypes.some(s => s.includes('sensor') || s.includes('contact'))) return 'Sensors';
    if (serviceTypes.some(s => s.includes('lock') || s.includes('security'))) return 'Security';
    if (serviceTypes.some(s => s === 'lightbulb')) return 'Lights';
    if (serviceTypes.some(s => (s.includes('switch') && !s.includes('programmable')) || s.includes('outlet'))) return 'Switches';
    if (serviceTypes.some(s => s.includes('thermostat') || s.includes('heater') || s.includes('cooler'))) return 'Climate';
    if (serviceTypes.some(s => s.includes('blind') || s.includes('window') || s.includes('covering'))) return 'Blinds & Shades';
    if (serviceTypes.some(s => s.includes('fan'))) return 'Fans';
    if (serviceTypes.some(s => s.includes('garage') || s.includes('door'))) return 'Doors';
    if (serviceTypes.some(s => s.includes('camera') || s.includes('doorbell'))) return 'Cameras';
    if (serviceTypes.some(s => s.includes('speaker') || s.includes('microphone'))) return 'Audio';
    if (serviceTypes.some(s => s.includes('valve') || s.includes('irrigation') || s.includes('faucet'))) return 'Water';
    if (serviceTypes.some(s => s.includes('button') || s.includes('programmable'))) return 'Buttons & Remotes';
    return 'Other';
  }, []);

  // Filter by selected room, apply visibility, and sort by custom order
  const helperAccessories = useVirtualAccessories(selectedHomeId);

  /**
   * Room grids, by container id. Populated during render so the single
   * DndContext below can resolve a drop: it sees only ids, and needs to know
   * which grid an id came from and which grid it landed in.
   */
  const dragContainersRef = useRef<Map<string, {
    itemIds: string[];
    onReorder: (order: string[]) => void;
    roomId: string | null;
  }>>(new Map());

  /**
   * A drag that may cross rooms.
   *
   * Reordering within a grid behaves exactly as before. Moving BETWEEN grids is
   * refused for everything: Apple Home owns which room a real device is in and
   * rejects our writes, and a virtual accessory's location is part of its
   * definition, so it is changed where the rest of the definition is — in the
   * editor. One rule for every tile is easier to learn than two, and each kind
   * says where to go instead.
   */
  /** True while hovering a room the dragged item is not allowed to enter. */
  const [dragCrossRoomBlocked, setDragCrossRoomBlocked] = useState(false);
  /** What to tell someone who tries it, which differs by what they dragged. */
  const crossRoomAdvice = useCallback(
    (accessoryId: string) => (accessoryId.startsWith('scene:') ? 'Open the scene to change its display location'
      : accessoryId.startsWith('action:') ? 'This shortcut controls the whole home'
      : isVirtualAccessoryId(accessoryId)
      ? 'Edit the virtual accessory to change its location'
      : 'Use the Apple Home app to move accessories between rooms'),
    [isVirtualAccessoryId],
  );

  /** Which container an id currently belongs to, or undefined. */
  const containerOf = useCallback((id: string): string | undefined => {
    for (const [cid, c] of dragContainersRef.current) {
      if (cid === id || c.itemIds.includes(id)) return cid;
    }
    return undefined;
  }, []);

  const handleSharedDragOver = useCallback((event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) { setDragCrossRoomBlocked(false); return; }
    const from = containerOf(String(active.id));
    const to = containerOf(String(over.id));
    if (!from || !to || from === to) { setDragCrossRoomBlocked(false); return; }
    // Crossing rooms is never a drag — the badge says where to do it instead.
    setDragCrossRoomBlocked(true);
  }, [containerOf]);

  const handleSharedDragEnd = useCallback((event: DragEndEvent) => {
    setDragCrossRoomBlocked(false);
    const { active, over } = event;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    if (activeId === overId) return;

    const containers = dragContainersRef.current;
    let source: string | undefined;
    let dest: string | undefined;
    for (const [id, c] of containers) {
      if (c.itemIds.includes(activeId)) source = id;
      if (id === overId || c.itemIds.includes(overId)) dest = id;
    }
    if (!source || !dest) return;

    if (source === dest) {
      const c = containers.get(source)!;
      const from = c.itemIds.indexOf(activeId);
      const to = c.itemIds.indexOf(overId);
      if (from === -1 || to === -1) return;
      c.onReorder(arrayMove(c.itemIds, from, to));
      return;
    }
    toast.error(crossRoomAdvice(activeId));
  }, [crossRoomAdvice]);
  helperAccessoriesRef.current = helperAccessories.helpers;
  helperTimersRef.current = helperAccessories.timers;

  const filteredRooms = useMemo(() => {
    /*
     * Hidden rooms are dropped, except while hidden things are being shown —
     * which is what Edit Layout turns on — where they come last instead.
     *
     * They used to be dropped unconditionally (the comment claimed otherwise),
     * so a hidden room could only be brought back from the sidebar. That is the
     * one thing the room's own heading could not do, and the same hole the
     * Scenes grid had until its cards joined this reveal: hidden, by
     * definition, means there is nothing left on screen to act on.
     *
     * Last rather than in place, so revealing them never reorders the rooms you
     * actually use — exactly what `getOrderedItems` does with hidden tiles.
     */
    let visibleRooms = sortedRooms;
    if (selectedHomeId) {
      visibleRooms = orderRoomsHiddenLast(
        sortedRooms,
        hiddenRoomsFor(homeLayout?.visibility, 'home'),
        revealHiddenRooms,
      );
    }
    const visibleRoomIds = new Set(visibleRooms.map(r => r.id));
    const normalizeRoomId = (id: string) => id.toLowerCase().replace(/-/g, '');

    // When a room group is selected, restrict the view to its rooms
    const groupRoomIds = selectedRoomGroup && !selectedRoomId
      ? new Set(selectedRoomGroup.roomIds.map(normalizeRoomId))
      : null;

    const entries = selectedRoomId
      ? Object.entries(accessoriesByRoom).filter(([name, accs]) =>
          rooms.some(room => room.id === selectedRoomId && room.name === name) || accs.some(a => a.roomId === selectedRoomId)
        )
      : Object.entries(accessoriesByRoom).filter(([roomName]) => {
          if (groupRoomIds) {
            // Room group view: only the group's rooms (no home-level shelf)
            const room = rooms.find(r => r.name === roomName);
            return room ? groupRoomIds.has(normalizeRoomId(room.id)) : false;
          }
          if (roomName === HOME_LEVEL_ROOM) return true;
          // Filter by visible rooms
          const room = rooms.find(r => r.name === roomName);
          return room ? visibleRoomIds.has(room.id) : true;
        });

    // Create a map from room name to room ID for ordering
    const roomNameToId = new Map(rooms.map(r => [r.name, r.id]));

    // Sort by the group's own room order when viewing a group, else sortedRooms order
    const orderMap = groupRoomIds
      ? new Map(selectedRoomGroup!.roomIds.map((id, idx) => [normalizeRoomId(id), idx]))
      : new Map(visibleRooms.map((r, idx) => [normalizeRoomId(r.id), idx]));

    // Sort rooms and accessories within each room by category, then apply custom device order
    return entries
      .sort(([aName], [bName]) => {
        // The home-level bucket always leads: it is the home's own shelf.
        if (aName === HOME_LEVEL_ROOM) return -1;
        if (bName === HOME_LEVEL_ROOM) return 1;
        const aId = roomNameToId.get(aName);
        const bId = roomNameToId.get(bName);
        const aIdx = aId !== undefined ? orderMap.get(normalizeRoomId(aId)) : undefined;
        const bIdx = bId !== undefined ? orderMap.get(normalizeRoomId(bId)) : undefined;
        if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
        if (aIdx !== undefined) return -1;
        if (bIdx !== undefined) return 1;
        return aName.localeCompare(bName);
      })
      .map(([roomName, accs]): [string, HomeKitAccessory[]] => {
        const room = rooms.find(r => r.name === roomName);
        // The home-level shelf gets its own id. Falling through to 'all' put
        // it in the same bucket as 'Unknown Room' — which also has no room
        // record — so the two overwrote each other in the drag-container map
        // and whichever lost became undraggable, warning and all.
        const contextId = selectedRoomId || room?.id
          || (roomName === HOME_LEVEL_ROOM ? HOME_LEVEL_CONTEXT_ID : 'all');

        // Sort by category first
        let sorted = [...accs].sort((a, b) => {
          const aCat = getAccessoryCategory(a);
          const bCat = getAccessoryCategory(b);
          const aIdx = CATEGORY_ORDER.indexOf(aCat);
          const bIdx = CATEGORY_ORDER.indexOf(bCat);
          if (aIdx !== bIdx) return aIdx - bIdx;
          return a.name.localeCompare(b.name);
        });

        // Sorting is handled by getOrderedItems at render time

        return [roomName, sorted];
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRoomId, selectedRoomGroup, accessoriesByRoom, rooms, sortedRooms, getAccessoryCategory, CATEGORY_ORDER, selectedHomeId, isRoomHidden, homeLayout, revealHiddenRooms, visibility, visibilityVersion]);

  // Every visible accessory in the current view — what the summary row reads.
  // Memoised because both the Status pill and AreaSummary aggregate over it.
  // The cast bridges the two HomeKitAccessory shapes: the GraphQL one leaves
  // `category` optional where the bridge's requires it. The summary reads only
  // services and characteristics, so the difference doesn't reach it.
  const summaryAccessories = useMemo(
    () => filteredRooms.flatMap(([_, accs]) => accs) as import('@/native/homekit-bridge').HomeKitAccessory[],
    [filteredRooms]
  );

  // Actions read the whole home, not just what's on screen: "all lights off"
  // has to mean every light, including ones in a hidden room or hidden from
  // the dashboard for tidiness. Same list the settings checklist derives from,
  // so the two never disagree about which actions a home has.
  const actionAccessories = useMemo(
    () => accessories as import('@/native/homekit-bridge').HomeKitAccessory[],
    [accessories]
  );

  // Whole home: no room and no room group drilled into. The actions, scenes,
  // automations and stats pills are home-level, so they only show here.
  const isWholeHomeView = !!selectedHomeId && !selectedRoomId && !selectedRoomGroup;

  // Where "Open in Analytics" lands from the Status row's analytics button.
  // A room view names its room, the same way that room's own menu does;
  // the whole-home view passes nothing and gets the home.
  const statusAnalyticsScope = useMemo<AnalyticsScope | undefined>(() => {
    if (isWholeHomeView) return undefined;
    const room = rooms.find(r => r.id === selectedRoomId);
    if (!room) return undefined;
    return {
      level: 'category',
      category: 'climate',
      room: room.name,
      homeId: selectedHomeId ?? undefined,
    };
  }, [isWholeHomeView, rooms, selectedRoomId, selectedHomeId]);

  // What the Status row is summarising, for the analytics dialog's title.
  const statusAreaName = useMemo(() => {
    if (selectedRoomGroup) return selectedRoomGroup.name;
    const room = rooms.find(r => r.id === selectedRoomId);
    if (room) return room.name;
    return homes.find(h => h.id === selectedHomeId)?.name;
  }, [selectedRoomGroup, rooms, selectedRoomId, homes, selectedHomeId]);

  // Which summary-row pills this home shows. Stored as a hidden-list in the
  // home layout blob, so a home that predates the setting shows all four.
  /**
   * Turn a home action off, from the action itself — right-click on the Mac,
   * the Hide button in Edit Layout on touch.
   *
   * The same per-home `hiddenActions` list Settings → Home → Actions writes, so
   * the two can never disagree. Actions are derived from what the home contains
   * rather than authored, so hiding is the only thing "get rid of this" can
   * mean — and the pill removes itself once the last one goes, which Settings
   * can undo.
   */
  const handleToggleHomeActionHidden = useCallback((id: HomeActionId, visible: boolean) => {
    void updateHomeLayout(prev => ({
      ...prev,
      visibility: {
        ...prev?.visibility,
        hiddenActions: withHomeActionVisibility(HOME_ACTION_ORDER, prev?.visibility?.hiddenActions, id, visible),
      },
    })).catch(() => toast.error(visible ? 'Could not unhide that scene' : 'Could not hide that scene'));
  }, [updateHomeLayout]);

  /**
   * Turn one Apple Home scene off for this home, or back on.
   *
   * By scene id, so renaming one in Apple Home does not silently un-hide it.
   * The same list Settings writes, so the two cannot disagree.
   */
  const handleToggleSceneHidden = useCallback((sceneId: string, visible: boolean) => {
    void updateHomeLayout(prev => ({
      ...prev,
      visibility: {
        ...prev?.visibility,
        hiddenScenes: withSceneVisibility(prev?.visibility?.hiddenScenes, sceneId, visible),
      },
    })).catch(() => toast.error('Could not hide that scene'));
  }, [updateHomeLayout]);

  const handleToggleAutomationHidden = useCallback((key: string, visible: boolean) => {
    void updateHomeLayout(prev => ({
      ...prev,
      visibility: {
        ...prev?.visibility,
        hiddenAutomations: withAutomationVisibility(prev?.visibility?.hiddenAutomations, key, visible),
      },
    })).catch(() => toast.error('Could not hide that automation'));
  }, [updateHomeLayout]);

  /** Persist the arrangement inside the Automations dialog. */
  const handleReorderAutomationCards = useCallback((order: string[]) => {
    void updateHomeLayout(prev => ({ ...prev, automationCardOrder: order }))
      .catch(() => toast.error('Could not save that arrangement'));
  }, [updateHomeLayout]);

  // An app-wide display preference now. A home's old `hiddenSummarySections:
  // ['status']` is left in its blob and no longer read.
  const showStatus = showHomeStatus;

  const runHomeAction = useRunHomeAction({
    homeId: selectedHomeId,
    isViewOnly,
    updateCharacteristicInCache,
  });

  const handlePlaceScene = useCallback((sceneId: string, roomId: string | null | undefined) => {
    void updateHomeLayout(prev => {
      const sceneRooms = { ...prev?.sceneRooms };
      if (roomId === undefined) delete sceneRooms[sceneId];
      else sceneRooms[sceneId] = roomId;
      return { ...prev, sceneRooms };
    }).catch(() => toast.error('Could not save scene location'));
  }, [updateHomeLayout]);



  // Check if accessory is an info-only device (bridge, range extender, sensors, etc.)
  const isInfoDevice = (accessory: HomeKitAccessory): boolean => {
    if (accessory.camera?.snapshot || accessory.camera?.stream) return false;
    const category = accessory.category?.toLowerCase() || '';
    const hiddenCategories = ['bridge', 'range extender', 'rangeextender'];
    if (hiddenCategories.includes(category)) return true;
    // Service types that are info/sensor-only (no user-controllable actions)
    const infoOnlyServices = [
      'motion_sensor',
      'temperature_sensor',
      'light_sensor',
      'smoke_sensor',
      'carbon_monoxide_sensor',
      'contact_sensor',
      'leak_sensor',
      'occupancy_sensor',
      'humidity_sensor',
      'air_quality_sensor',
      'stateless_programmable_switch',
      'battery',
      'label',
      'accessory_information',
      'protocol_information',
    ];
    // Check if device has any controllable (non-info-only) services
    const hasControllableService = (accessory.services || []).some(
      s => s.serviceType && !infoOnlyServices.includes(s.serviceType)
    );
    return !hasControllableService;
  };

  // Filter accessories based on hideInfoDevices setting and user visibility preferences
  const filterAccessories = useCallback((accs: HomeKitAccessory[], contextId: string): HomeKitAccessory[] => {
    let filtered = accs;
    // Filter info devices unless viewing in edit mode
    if (hideInfoDevices) {
      filtered = filtered.filter(a => !isInfoDevice(a));
    }
    // Filter hidden devices and devices in hidden rooms (unless in edit mode where we show them dimmed)
    if (selectedHomeId) {
      filtered = filtered.filter(a => {
        // If the accessory's room is hidden from the home view, filter it out.
        // This is view content, not navigation — a room hidden from the menu
        // alone still shows its accessories.
        if (a.roomId && isRoomHidden(selectedHomeId, a.roomId, 'home')) return false;
        // Filter by individual device visibility, on the surface being rendered:
        // hiding a tile from the home view leaves it in the room's own view.
        return !isDeviceHidden(selectedHomeId, contextId, a.id, accessorySurface);
      });
    }
    return filtered;
  }, [hideInfoDevices,  selectedHomeId, isDeviceHidden, isRoomHidden, accessorySurface]);

  // Get effective value - just returns the server value (cache is the source of truth)
  // Must be defined before early returns to satisfy React hooks rules
  const getEffectiveValue = useCallback((_accessoryId: string, _characteristicType: string, serverValue: any) => {
    return serverValue;
  }, []);

  /**
   * The user-facing name of an accessory, for messages about it.
   *
   * Same two-step lookup as the homeId resolution below, and for the same
   * reason: a collection view or a pinned tab can act on an accessory that is
   * not in the home currently on screen.
   */
  const accessoryName = useCallback((accessoryId: string): string | undefined => {
    const acc = accessories.find(a => a.id === accessoryId)
      || allAccessoriesRef.current?.find(a => a.id === accessoryId);
    return acc?.name || undefined;
  }, [accessories]);

  // These hooks must be defined before any early returns to satisfy React hooks rules
  const handleToggle = useCallback(async (accessoryId: string, characteristicType: string, currentValue: boolean) => {
    if (isViewOnly) {
      toast.error('View-only access: you cannot control devices in this home');
      return;
    }
    const newValue = !currentValue;

    // Mark this as a pending update to prevent stale server updates from overwriting
    markPendingUpdate(accessoryId, characteristicType, newValue);

    // Optimistic update - update cache directly (JSON-stringify to match cache format)
    updateCharacteristicInCache(accessoryId, characteristicType, JSON.stringify(newValue));

    // Get homeId from selectedHomeId or look up from accessory (for collection view)
    // Accessory's own home first — see updateCharacteristicInCache. Sending a
    // write tagged with the viewed home routes it to the wrong relay entirely.
    const homeId = accessories.find(a => a.id === accessoryId)?.homeId || allAccessoriesRef.current?.find(a => a.id === accessoryId)?.homeId || selectedHomeId;

    try {
      // Always use relay (local loopback in Mac app, WebSocket in browser).
      // Funnelled through the coalescer so a rapid double-tap cannot put two
      // writes for the same control in flight at once — see write-coalescer.ts.
      await trackWrite(accessoryKey(accessoryId), coalescedWrite(
        writeKey(accessoryId, characteristicType),
        newValue,
        (v) => serverConnection.request('characteristic.set', {
          accessoryId,
          characteristicType,
          value: v,
          homeId
        }),
      ));
      // Cache already has the correct value from optimistic update
    } catch (error: any) {
      toast.error(describeWriteFailure(error, accessoryName(accessoryId)));
      // Revert optimistic update on error
      updateCharacteristicInCache(accessoryId, characteristicType, JSON.stringify(currentValue));
    }
  }, [updateCharacteristicInCache, selectedHomeId, accessories, isViewOnly, accessoryName]);

  /**
   * Write any characteristic value.
   *
   * handleSlider was this, restricted to numbers. Accessories also carry string
   * characteristics — a mode, a text value — and there was no way for a widget
   * to set one. The path is identical; only the type was ever narrower.
   */
  const writeCharacteristic = useCallback(async (accessoryId: string, characteristicType: string, value: unknown) => {
    if (isViewOnly) {
      toast.error('View-only access: you cannot control devices in this home');
      return;
    }
    // Captured BEFORE the optimistic write, in the cache's own JSON-encoded
    // form so it can go straight back. `handleToggle` is handed the previous
    // value by its caller; this one has to read it, because a slider knows
    // where it is going and not where it came from.
    const previousValue = (
      accessories.find(a => a.id === accessoryId)
      || allAccessoriesRef.current?.find(a => a.id === accessoryId)
    )?.services
      ?.flatMap(svc => svc.characteristics || [])
      .find(c => c.characteristicType === characteristicType)?.value;

    // Mark this as a pending update to prevent stale server updates from overwriting
    markPendingUpdate(accessoryId, characteristicType, value);

    // Optimistic update - update cache directly (JSON-stringify to match cache format)
    updateCharacteristicInCache(accessoryId, characteristicType, JSON.stringify(value));

    // Get homeId from selectedHomeId or look up from accessory (for collection view)
    // Accessory's own home first — see updateCharacteristicInCache. Sending a
    // write tagged with the viewed home routes it to the wrong relay entirely.
    const homeId = accessories.find(a => a.id === accessoryId)?.homeId || allAccessoriesRef.current?.find(a => a.id === accessoryId)?.homeId || selectedHomeId;

    try {
      // Always use relay (local loopback in Mac app, WebSocket in browser).
      //
      // Through the coalescer, which is what keeps a drag honest. The slider
      // commits on a time-based 250ms throttle that never checks whether the
      // last write came back, so on a slow link a two-second drag used to put
      // eight writes in flight at once — and the relay spawns each one
      // concurrently, so they could reach HomeKit in any order and leave the
      // device on a value that was not the one the finger stopped at.
      await trackWrite(accessoryKey(accessoryId), coalescedWrite(
        writeKey(accessoryId, characteristicType),
        value,
        (v) => serverConnection.request('characteristic.set', {
          accessoryId,
          characteristicType,
          value: v,
          homeId
        }),
      ));
      // Cache already has the correct value from optimistic update
    } catch (error: any) {
      toast.error(describeWriteFailure(error, accessoryName(accessoryId)));
      // Revert the optimistic update, exactly as handleToggle does. Without
      // this the tile kept showing a brightness, mode or temperature the
      // device never took — permanently, since nothing else rewrites a
      // characteristic until the next refresh. A slow link made that the
      // common case rather than the rare one.
      //
      // Skipped when there was no prior value to restore: an accessory whose
      // characteristic HomeKit could not read has nothing to go back to, and
      // writing `undefined` would erase the tile rather than restore it.
      if (previousValue !== undefined && previousValue !== null) {
        updateCharacteristicInCache(accessoryId, characteristicType, previousValue);
      }
    }
  }, [updateCharacteristicInCache, selectedHomeId, accessories, isViewOnly, accessoryName]);

  /** The numeric-only face of writeCharacteristic, kept for existing callers. */
  const handleSlider = useCallback(
    (accessoryId: string, characteristicType: string, value: number) =>
      writeCharacteristic(accessoryId, characteristicType, value),
    [writeCharacteristic],
  );

  // === Pinned tab activation ===
  // Everything below answers questions the tab bar can't: it is presentational
  // and holds no queries, while a pin can point at any loaded home rather than
  // the one on screen.

  /** The pin's accessory, from the cross-home list rather than the current home's. */
  const resolvePinnedAccessory = useCallback((tab: PinnedTab) => {
    if (tab.type !== 'accessory') return undefined;
    return (allAccessoriesData || []).find(a => a.id === tab.id);
  }, [allAccessoriesData]);

  const resolvePinnedGroup = useCallback((tab: PinnedTab) => {
    if (tab.type !== 'serviceGroup') return undefined;
    return allServiceGroupsData?.find(g => g.id === tab.id);
  }, [allServiceGroupsData]);

  /**
   * Whether a pin still resolves.
   *
   * `loading` and `missing` are kept apart on purpose: before the relay has
   * answered, everything looks deleted. Only once the list has actually arrived
   * is an absent id evidence of anything.
   */
  const resolvePinnedTabStatus = useCallback((tab: PinnedTab): PinnedTabStatus => {
    switch (tab.type) {
      case 'accessory':
        if (!allAccessoriesData) return 'loading';
        return resolvePinnedAccessory(tab) ? 'ready' : 'missing';
      case 'serviceGroup':
        if (!allServiceGroupsData) return 'loading';
        return resolvePinnedGroup(tab) ? 'ready' : 'missing';
      case 'action':
        // Derived from accessories, so it exists as long as its home does.
        if (!allAccessoriesData) return 'loading';
        return homes.some(h => h.id === tab.homeId) ? 'ready' : 'missing';
      case 'home':
        return homes.length === 0 ? 'loading' : homes.some(h => h.id === tab.id) ? 'ready' : 'missing';
      default:
        // Scenes, rooms and collections are cheap to attempt and expensive to
        // verify from here — a wrong "missing" is worse than a failed tap.
        return 'ready';
    }
  }, [allAccessoriesData, allServiceGroupsData, homes, resolvePinnedAccessory, resolvePinnedGroup]);

  /**
   * The widget a popover-type tab shows.
   *
   * The real one, not a bespoke panel: a pinned lamp gets the same brightness
   * bar and colour picker as its tile, and gains whatever the tile gains.
   * Handlers are the grid's own, which is why the cross-home homeId precedence
   * had to be fixed first — these run while another home is on screen.
   */
  const renderPinnedControl = useCallback((tab: PinnedTab): React.ReactNode => {
    if (tab.type === 'accessory') {
      const accessory = resolvePinnedAccessory(tab);
      if (!accessory) return null;
      return (
        <PinnedControl context={pinnedContextLabel({
          homeName: getHomeName(accessory.homeId),
          roomNames: [accessory.roomName],
        })}>
          <AccessoryWidget
            homeName={getHomeName(accessory.homeId)}
            accessory={accessory}
            onToggle={handleToggle}
            onSlider={handleSlider}
            onSetValue={writeCharacteristic}
            getEffectiveValue={getEffectiveValue}
            onFinishEditing={() => {}}
            compact={false}
            expanded
            iconStyle={activeIconStyle}
          />
        </PinnedControl>
      );
    }
    if (tab.type === 'serviceGroup') {
      const group = resolvePinnedGroup(tab);
      if (!group) return null;
      const members = getAccessoriesInGroupAllHomes(group);
      return (
        <PinnedControl context={pinnedContextLabel({
          // A group has no room of its own — its members carry them.
          homeName: getHomeName(group.homeId ?? members[0]?.homeId),
          roomNames: members.map(m => m.roomName),
        })}>
          <ServiceGroupWidget
            group={group}
            accessories={members}
            compact={false}
            expanded
            homeName={getHomeName(group.homeId ?? members[0]?.homeId)}
            onToggle={(checked) => handleGroupToggle(group.id, checked, group.homeId ?? members[0]?.homeId)}
            onSlider={(charType, value) => handleGroupSlider(group.id, charType, value, group.homeId ?? members[0]?.homeId)}
            onAccessoryToggle={handleToggle}
            onAccessorySlider={handleSlider}
            getEffectiveValue={getEffectiveValue}
            iconStyle={activeIconStyle}
          />
        </PinnedControl>
      );
    }
    if (tab.type === 'action') {
      // Rebuilt from the pin's own home, not the one on screen: the same
      // shortcut can be pinned in two homes and they derive differently.
      const homeAccessories = (allAccessoriesData || [])
        .filter(a => a.homeId === tab.homeId) as import('@/native/homekit-bridge').HomeKitAccessory[];
      const action = deriveHomeActions(homeAccessories).find(a => a.id === tab.id);
      if (!action || !tab.homeId) return null;
      return (
        <PinnedControl context={pinnedContextLabel({ homeName: getHomeName(tab.homeId) })}>
          <PinnedActionCard
            action={action}
            homeId={tab.homeId}
            isViewOnly={isHomeViewOnly(tab.homeId)}
            onRunAction={runHomeAction}
          />
        </PinnedControl>
      );
    }

    if (tab.type === 'scene') {
      if (!tab.homeId) return null;
      return (
        <PinnedControl context={pinnedContextLabel({ homeName: getHomeName(tab.homeId) })}>
          <PinnedSceneCard
            sceneId={tab.id}
            homeId={tab.homeId}
            name={tab.customName || tab.name}
          />
        </PinnedControl>
      );
    }

    return null;
  }, [resolvePinnedAccessory, resolvePinnedGroup, handleToggle, handleSlider, writeCharacteristic,
      getEffectiveValue, handleGroupToggle, handleGroupSlider, getAccessoriesInGroupAllHomes,
      activeIconStyle, getHomeName, allAccessoriesData, isHomeViewOnly, runHomeAction]);

  /**
   * An action awaiting its confirm dialog, raised from the tab bar.
   *
   * Carries its own home rather than looking one up by action id afterwards:
   * the same action can be pinned in two homes, and finding it by id alone
   * would confirm one home's "Everything off" and run the other's.
   */
  const [pinnedActionConfirm, setPinnedActionConfirm] =
    useState<{ action: HomeAction; homeId: string } | null>(null);

  const runPinnedAction = useCallback(async (action: HomeAction, homeId: string) => {
    await runHomeAction(action, { homeId, isViewOnly: isHomeViewOnly(homeId) });
  }, [runHomeAction, isHomeViewOnly]);

  /**
   * What a run-type tab does when pressed, and what a dead tab says.
   *
   * Resolves only when the work is done — the bar spins its icon until then.
   */
  const activatePinnedTab = useCallback(async (tab: PinnedTab) => {
    const label = tab.customName || tab.name;

    if (resolvePinnedTabStatus(tab) === 'missing') {
      toast.error(`"${label}" is no longer available`, {
        description: 'It may have been deleted. Unpin it from the menu, under Edit Layout.',
      });
      return;
    }

    if (tab.type === 'scene') {
      try {
        await executeSceneMutation({ variables: { sceneId: tab.id, homeId: tab.homeId } });
        toast.success(`Ran "${label}"`);
      } catch (e: any) {
        toast.error('Scene failed', { description: String(e?.message ?? e) });
      }
      return;
    }

    if (tab.type === 'action') {
      // Rebuilt from the pin's own home, not the one on screen.
      const homeAccessories = (allAccessoriesData || [])
        .filter(a => a.homeId === tab.homeId) as import('@/native/homekit-bridge').HomeKitAccessory[];
      const action = deriveHomeActions(homeAccessories).find(a => a.id === tab.id);
      if (!action) {
        toast.error(`"${label}" has nothing to act on in this home`);
        return;
      }
      if (action.disabled) {
        toast.info(action.subtitle);
        return;
      }
      // Security and Everything off are gated the same way here as in the grid.
      if (action.confirm) {
        setPinnedActionConfirm({ action, homeId: tab.homeId! });
        return;
      }
      await runPinnedAction(action, tab.homeId!);
    }
  }, [resolvePinnedTabStatus, executeSceneMutation, allAccessoriesData, runPinnedAction]);



  // Desktop's Show Hidden Items, off the context menus. Switching it off is the
  // same act as Done — the revealed things are being put away — so it leaves the
  // same way rather than blinking out.
  const handleToggleShowHidden = useCallback(() => {
    if (showHiddenRef.current) putHiddenItemsAway();
    else revealHiddenItems();
  }, [putHiddenItemsAway, revealHiddenItems]);

  /**
   * How far down the page starts. The edit bar deliberately matches the header
   * it covers, so this is one number — kept named rather than inlined because
   * three places need to agree on it.
   */
  const editBarHeight = 80;
  /**
   * A phone browser's header is a 40px row in a box 10px down (see
   * AppHeader), so its controls end 50px under the viewport top.
   * The body's own `pt-2` and the title's line-height supply the gap below
   * them, so the page starts right there — the iOS large-title spacing. The
   * Edit Layout bar keeps its 80 and, for the duration of the mode, overlaps
   * the title's margin, which is empty.
   */
  const phoneBrowserPageTop = 10 + 40 - 10; // less the container's own 10px margin (`--band-gap`)

  /**
   * The band the scroller keeps clear at the bottom: room for the floating tab
   * pill when tabs are pinned, otherwise just enough that the last tile is not
   * flush with the screen edge. On top of the safe-area inset, like the strips
   * below.
   */
  const bottomBandHeight = (isPhone && pinnedTabs.length > 0 ? 72 : 16) + (shellScrolls ? 0 : debugDockHeight);

  /**
   * …and the heights of the two blur strips that float over those bands.
   *
   * These were the band expressions exactly, which had a tidy property: a strip
   * covered only what the layout had already reserved for chrome, so nothing
   * that had been legible became less so. They are their own numbers now.
   *
   * At the top that property is given up deliberately. A falloff that ends
   * exactly where the chrome does reads as a hard edge rather than as depth, so
   * the strip runs 24px past it and takes the first sliver of content out of
   * focus with it — which is the point, not a side effect.
   *
   * At the bottom the opposite: 16px less than the band, so the pill has a
   * little clear glass under it instead of blur running to the very edge. Only
   * the tabs-pinned case is trimmed; the bare 16px band is already the minimum
   * that keeps the last tile off the screen edge, so there is nothing there to
   * take away.
   *
   * Sized apart from the padding, and not merely offset from it in the style
   * attribute, because that is the invariant that actually matters here:
   * changing where the blur ends must never move content. Nothing but
   * `--scroll-scrim-size` reads these two.
   */
  const scrimTopHeight = editBarHeight + 24;
  const scrimBottomHeight = isPhone && pinnedTabs.length > 0 ? 56 : 16;

  /** `inert` for the edit bar while it is parked off-screen. See its use. */
  const INERT = { inert: '' } as unknown as React.HTMLAttributes<HTMLDivElement>;


  // Leaving edit mode puts the hidden things back out of sight. On touch the
  // Show hidden toggle only exists inside the mode, so without this a reveal
  // would strand the dashboard showing dimmed tiles with no visible control to
  // turn them off. Desktop is untouched — it toggles from the context menus and
  // never enters edit mode.
  const setEditModeAndTidy = useCallback((next: boolean) => {
    setEditMode(next);
    // Editing always shows hidden things — you cannot bring back what you cannot
    // see, and a toggle for it was one more control to misread. `getOrderedItems`
    // already sorts revealed items to the end of the grid, so they are out of the
    // way of the ones you are actually arranging. Leaving puts them back — over
    // HIDDEN_EXIT_MS rather than in the frame Done was tapped, which is the one
    // thing on this screen that used to vanish while everything around it (the
    // bar, the badges on every tile) animated out.
    if (next) revealHiddenItems();
    else putHiddenItemsAway();
  }, [revealHiddenItems, putHiddenItemsAway]);

  /**
   * Holding the page itself, rather than anything on it.
   *
   * The full tidy-up runs here, unlike a lift: nothing was picked up, so there
   * is no drag for the reveal and the collapse to disturb.
   */
  const dashboardBodyRef = useRef<HTMLDivElement>(null);
  useBackgroundLongPress(
    dashboardBodyRef,
    useCallback(() => setEditModeAndTidy(true), [setEditModeAndTidy]),
    isTouchDevice && !editMode && !isShare,
  );


  // Tells every tile and group whether hiding belongs to a menu (desktop) or to
  // Edit Layout (touch), without threading a flag through 28 widget components,
  // and hands every DndContext the two ends of a lift. Declared here rather than
  // with the rest of the edit state because it closes over beginLift/endLift.
  const layoutEditState = useMemo(
    () => ({ touchMode: isTouchDevice, editMode: isTouchDevice && editMode, beginLift, endLift }),
    [isTouchDevice, editMode, beginLift, endLift],
  );

  // Track previous background to avoid flashing during loading
  const prevBackgroundRef = useRef<BackgroundSettings | null>(null);
  // Local override for immediate UI update after saving (bypasses Apollo cache delays)
  const [savedBackgroundOverride, setSavedBackgroundOverride] = useState<BackgroundSettings | null>(null);
  // Image luminance reported by BackgroundImage (synchronized with visual crossfade)
  const [wallpaperImage, setWallpaperImage] = useState<HTMLImageElement | null>(null);
  const [bgImageLuminance, setBgImageLuminance] = useState<number | null>(null);
  // The strip the header sits on. On a photo this is routinely the opposite
  // verdict to the image as a whole — see `analyzeLoadedImageBand`.
  const [bgHeaderLuminance, setBgHeaderLuminance] = useState<number | null>(null);
  // Average top-row color from image backgrounds (for iOS 26 Liquid Glass tinting)
  const [bgImageTopColor, setBgImageTopColor] = useState<string | null>(null);

  // Compute effective background: collectionGroup > collection > room > home (with inheritance)
  // NOTE: This hook MUST be before early returns to satisfy React's Rules of Hooks
  const effectiveBackground = useMemo((): BackgroundSettings | null => {
    // When viewing a collection
    if (selectedCollectionId) {
      // If group is selected but still loading, don't fall through yet
      if (selectedCollectionGroupId && collectionGroupLayoutLoading) {
        return prevBackgroundRef.current;
      }
      // Collection group background takes precedence
      if (selectedCollectionGroupId && collectionGroupLayout?.background && collectionGroupLayout.background.type !== 'none') {
        return collectionGroupLayout.background;
      }
      // If collection is still loading, don't fall through yet
      if (collectionLayoutLoading) {
        return prevBackgroundRef.current;
      }
      // Fall back to collection background
      if (collectionLayout?.background && collectionLayout.background.type !== 'none') {
        return collectionLayout.background;
      }
      return null;
    }
    // When viewing a home/room
    // If room is selected but still loading, don't fall through to home yet
    if (selectedRoomId && roomLayoutLoading) {
      return prevBackgroundRef.current;
    }
    // Room background takes precedence if set
    if (selectedRoomId && roomLayout?.background && roomLayout.background.type !== 'none') {
      return roomLayout.background;
    }
    // Room group background when viewing a group (rooms take precedence above)
    if (!selectedRoomId && selectedRoomGroup) {
      if (selectedRoomGroupLayoutLoading) {
        return prevBackgroundRef.current;
      }
      if (selectedRoomGroupLayout?.background && selectedRoomGroupLayout.background.type !== 'none') {
        return selectedRoomGroupLayout.background;
      }
    }
    // If home layout is still loading, hold previous background
    if (selectedHomeId && homeLayoutLoading) {
      return prevBackgroundRef.current;
    }
    // Fall back to home background
    if (selectedHomeId && homeLayout?.background && homeLayout.background.type !== 'none') {
      return homeLayout.background;
    }
    return null;
  }, [
    selectedRoomId, selectedHomeId, selectedCollectionId, selectedCollectionGroupId, selectedRoomGroup,
    roomLayout?.background, homeLayout?.background, collectionLayout?.background, collectionGroupLayout?.background, selectedRoomGroupLayout?.background,
    // Use raw JSON strings as stable dependencies - these change whenever any property changes
    roomLayoutJson, homeLayoutJson, collectionLayoutJson, collectionGroupLayoutJson, selectedRoomGroupLayoutJson,
    homeLayoutLoading, roomLayoutLoading, collectionLayoutLoading, collectionGroupLayoutLoading, selectedRoomGroupLayoutLoading
  ]);

  // Update previous background ref after computing (for next render)
  useEffect(() => {
    if (effectiveBackground !== prevBackgroundRef.current) {
      prevBackgroundRef.current = effectiveBackground;
    }
  }, [effectiveBackground]);

  // Clear the saved background override when navigation changes
  // Use a ref to track previous values and only clear on actual navigation
  const prevNavRef = useRef({ selectedRoomId, selectedHomeId, selectedCollectionId, selectedCollectionGroupId, selectedRoomGroupId });
  useEffect(() => {
    const prev = prevNavRef.current;
    const hasNavigated =
      prev.selectedRoomId !== selectedRoomId ||
      prev.selectedHomeId !== selectedHomeId ||
      prev.selectedCollectionId !== selectedCollectionId ||
      prev.selectedCollectionGroupId !== selectedCollectionGroupId ||
      prev.selectedRoomGroupId !== selectedRoomGroupId;

    if (hasNavigated) {
      setSavedBackgroundOverride(null);
      setBgImageLuminance(null);
      // The sampled top colour is NOT cleared here. BackgroundImage reports a
      // fresh one whenever the image actually changes, and says nothing when
      // a room shares its home's wallpaper — so clearing on every navigation
      // left the canvas tint (and Safari's bars, which follow it) on the grey
      // "pending" colour for as long as you stayed in that room.
    }
    prevNavRef.current = { selectedRoomId, selectedHomeId, selectedCollectionId, selectedCollectionGroupId, selectedRoomGroupId };
  }, [selectedRoomId, selectedHomeId, selectedCollectionId, selectedCollectionGroupId, selectedRoomGroupId]);

  // Use override if set, otherwise use computed effective background
  const activeBackground = savedBackgroundOverride ?? effectiveBackground;

  // Current entity ID for auto backgrounds
  const currentEntityId = selectedCollectionGroupId || selectedCollectionId || selectedRoomId || selectedRoomGroup?.entityId || selectedHomeId || undefined;

  // Compute the actual displayed background (including auto backgrounds) for dark mode detection
  const displayedBackground = useMemo(() => {
    // If explicit background is set (preset or custom), use it
    if (activeBackground && (activeBackground.type === 'preset' || activeBackground.type === 'custom')) {
      return activeBackground;
    }
    // If auto backgrounds enabled and we have an entity ID, generate auto preset
    if (autoBackgrounds && currentEntityId) {
      const autoPresetId = getAutoPresetId(currentEntityId);
      return {
        type: 'preset' as const,
        presetId: autoPresetId,
        blur: 10,
        brightness: 50,
      };
    }
    // No background
    return activeBackground;
  }, [activeBackground, autoBackgrounds, currentEntityId]);

  // Determine if there's an active background and if it's dark enough for light text
  const { hasBackground, isDarkBackground, effectiveLuminance } = useBackgroundDarkness(displayedBackground, bgImageLuminance);
  // Agent sits beside the page on a window with room for it, and over it otherwise.
  const agentDocked = agentFits && !isMobile;
  const agentColumnOpen = agentDocked && agentOpen && agentAvailable;
  // Where the tab goes: over the Agent button, down to the window's top edge.
  // Measured, because the header and the page are laid out separately and
  // nothing else ties the two together.
  useLayoutEffect(() => {
    const column = agentColumnRef.current;
    const button = agentButtonRef.current;
    if (!agentColumnOpen || !column || !button) return;
    const place = () => {
      const box = column.getBoundingClientRect();
      const padding = getComputedStyle(column);
      const pane = { left: box.left + parseFloat(padding.paddingLeft), top: box.top + parseFloat(padding.paddingTop) };
      const b = button.getBoundingClientRect();
      // The tab: from the top of the Agent button, rounded there like the
      // button it stands in for, on down to the window's top edge. Drawn in
      // the column as part of the window's own glass (see `agentGlassPath`);
      // `slotLeft` and `slotTop` are where the capsule's glass is cut away
      // over it. The window is the column's content box, and its corners are
      // the pane's `rounded-2xl`, which is one rem.
      const capsule = button.parentElement?.getBoundingClientRect() ?? b;
      const next = {
        left: b.left - box.left,
        top: b.top - box.top,
        width: b.width,
        height: Math.max(0, pane.top - b.top),
        slotLeft: b.left - capsule.left,
        slotTop: b.top - capsule.top,
        paneLeft: pane.left - box.left,
        paneWidth: Math.max(0, box.width - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight)),
        paneHeight: Math.max(0, box.height - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom)),
        paneRadius: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
      };
      setAgentTabBox(prev => (prev && (Object.keys(next) as Array<keyof typeof next>).every(key => prev[key] === next[key]) ? prev : next));
    };
    place();
    window.addEventListener('resize', place);
    // The column's own box changes without the window's doing so: its width is
    // set as Agent opens, and its height follows the page's.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    observer?.observe(column);
    return () => {
      window.removeEventListener('resize', place);
      observer?.disconnect();
    };
  }, [agentColumnOpen, agentAvailable]);
  // Attached: under the header's buttons and joined to the Agent one. Only
  // where the web header is what is on screen — under the iOS native bar the
  // button is not ours to join to, and the column keeps its old place.
  const agentAttached = agentColumnOpen && !nativeHeaderActive;
  // Joined: the tab has somewhere to go, so the page draws tab and window as
  // one piece of glass and the window is told not to draw its own.
  const agentJoined = agentAttached && !!agentTabBox && agentTabBox.height > 0 && agentTabBox.paneWidth > 0 && agentTabBox.paneHeight > 0;
  // Sized to the tiles while the layout is still the one they were measured
  // in; a resize, or the left menu coming or going, puts it back on the fixed
  // widths until Agent is next opened.
  const agentTileCurrent = agentTile && layoutRoom && agentTile.row === layoutRoom.row && agentTile.menu === layoutRoom.menu
    ? agentTile : null;
  const agentColumn = agentColumnWidthFor({ roomy: agentRoomy, tile: agentTileCurrent });
  // What is on screen, sent with each message so "here" and "this room" mean
  // something to Agent. Names only; see describeAgentView.
  const agentView = useMemo(() => describeAgentView({
    homeName: statusHomeName,
    roomName: selectedRoomId ? selectedRoomName : null,
    roomGroupName: selectedRoomGroup?.name,
    collectionName: selectedCollectionId ? selectedCollection?.name : null,
    automations: automationsView,
    analyticsOpen,
  }), [statusHomeName, selectedRoomId, selectedRoomName, selectedRoomGroup, selectedCollectionId, selectedCollection, automationsView, analyticsOpen]);
  // The demo is there to be looked at, so Agent is open wherever it has a
  // column of its own, and out of the way where it would cover the home.
  useEffect(() => {
    if (isDemo) setAgentOpen(agentDocked);
  }, [agentDocked]);

  // Adding a scene, and everything a scene keeps in the layout, is the
  // household's to do. A view-only member cannot write either; a share link
  // has no account behind it at all — its layout lives only in the page.
  const canManageScenes = !!selectedHomeId && !isViewOnly && !isShare;
  const dashboardScenes = useSceneCards({
    homeId: selectedHomeId ?? '', accessories: actionAccessories, homeLayout, rooms,
    open: true, tile: true, compact: compactMode, isDarkBackground, isViewOnly,
    iconStyle: activeIconStyle,
    onRunAction: runHomeAction, showHidden: showHiddenItems,
    // The one door for everything a scene stores in the layout — its icon and
    // colour, what a Homecast scene leaves out, the dismissed introduction.
    onUpdateLayout: canManageScenes ? updateHomeLayout : undefined,
    // After a scene runs, the tiles under it are moved to what it set: the
    // relay cannot report that itself. See useSceneCards.
    updateCharacteristicInCache,
    layoutEdit: layoutEditState, revealHidden: editingSidebar || showHiddenItems,
    onToggleActionHidden: selectedHomeId && !isViewOnly ? handleToggleHomeActionHidden : undefined,
    onToggleSceneHidden: selectedHomeId && !isViewOnly ? handleToggleSceneHidden : undefined,
    onPlaceScene: selectedHomeId && !isViewOnly ? handlePlaceScene : undefined,
  });

  const renderSharedDragOverlay = useCallback((activeId: string) => {
    const sceneCard = dashboardScenes.cards.find(card => cardKey(card) === activeId);
    if (sceneCard) return <div className="opacity-90">{dashboardScenes.renderCard(sceneCard)}</div>;
    if (activeId.startsWith('group-')) {
      const group = serviceGroups.find(g => `group-${g.id}` === activeId);
      if (!group) return null;
      const groupMembers = getAccessoriesInGroup(group);
      // The room the grid would have given it. A group tile titles itself with
      // the room stripped off — "Lights", under a Kitchen heading that already
      // says where it is — and the stripping only happens when it is told the
      // room. Without this the lifted copy grew the room back the instant you
      // picked it up ("Kitchen Lights"), which reads as a different tile.
      //
      // Undefined when the grid is not grouped by room, because there is no
      // heading above it then and the grid does not strip either.
      const overlayRoomName = groupByRoom ? groupMembers[0]?.roomName : undefined;
      return (
        <div className="relative cursor-grabbing opacity-90">
          {/* editMode must match the grid, or the lifted copy is not the tile
              you picked up — its controls come back and its edit buttons go. */}
          <ServiceGroupWidget
            group={group}
            accessories={groupMembers}
            homeName={getHomeName(groupMembers[0]?.homeId)}
            roomName={overlayRoomName}
            onHide={() => {}}
            onToggle={() => {}}
            onSlider={() => {}}
            getEffectiveValue={getEffectiveValue}
            compact={compactMode}
            iconStyle={activeIconStyle}
            editMode={isTouchDevice && editMode}
          />
        </div>
      );
    }
    const accessory = accessories.find(a => a.id === activeId);
    if (!accessory) return null;
    return (
      <div className="relative cursor-grabbing opacity-90">
        <AccessoryWidget
          homeName={getHomeName(accessory.homeId)}
          accessory={accessory}
          onHide={() => {}}
          onToggle={() => {}}
          onSlider={() => {}}
          getEffectiveValue={getEffectiveValue}
          compact={compactMode}
          iconStyle={activeIconStyle}
          editMode={isTouchDevice && editMode}
        />
        {dragCrossRoomBlocked && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-[100]">
            <div className="bg-amber-500 text-white text-xs px-2 py-1 rounded-full whitespace-nowrap shadow-md">
              {crossRoomAdvice(activeId)}
            </div>
          </div>
        )}
      </div>
    );
  }, [accessories, serviceGroups, getAccessoriesInGroup, getEffectiveValue,
      compactMode, activeIconStyle, getHomeName, dragCrossRoomBlocked, crossRoomAdvice,
      isTouchDevice, editMode, groupByRoom, dashboardScenes]);
  // Same hook, same settings, a different reading of the image. Solids and
  // gradients ignore the argument, so those answer identically to the above and
  // need no special case.
  // The header's glyphs take the page's ink, so the row reads as one thing —
  // a white "My Home" beside a black ⋮ looks broken however well each half
  // contrasts on its own. The band reading is what decides whether that ink
  // needs a heavier halo to survive; see `lib/header-chrome.ts`.
  const { effectiveLuminance: headerBandLuminance } = useBackgroundDarkness(displayedBackground, bgHeaderLuminance ?? bgImageLuminance);
  const headerInkLight = isDarkBackground;
  const headerHaloStrong = headerHaloNeedsReinforcing(headerInkLight, headerBandLuminance);

  // Memoised because a context read bypasses React.memo: an inline object here
  // is a new identity every Dashboard render, so every widget that reads the
  // background would re-render with it. Dashboard renders on every optimistic
  // cache write, which means once per slider commit mid-drag.
  const backgroundContextValue = useMemo(
    () => ({ hasBackground, isDarkBackground, effectiveLuminance, wallpaperImage, wallpaperBrightness: displayedBackground?.brightness ?? 50 }),
    [hasBackground, isDarkBackground, effectiveLuminance, wallpaperImage, displayedBackground?.brightness],
  );
  // Light background: has background but not dark enough for dark mode styling
  const isLightBackground = hasBackground && !isDarkBackground;

  // Android app: the status bar's icons contrast with what is under them — the
  // wallpaper, or whatever full-screen sheet covers it (see android-status-bar).
  useEffect(() => watchAndroidStatusBar(isDarkBackground), [isDarkBackground]);

  // Paint the canvas to match the wallpaper. In a browser the wallpaper is a
  // fixed layer that cannot reach the rubber-band strip, and in the native
  // shells the WKWebView draws its own backdrop; useCanvasTint covers both.
  useCanvasTint({
    background: displayedBackground,
    sampledTopColor: bgImageTopColor,
    isDark: isDarkBackground,
    isNativeShell: isInMacApp || isInMobileApp,
  });

  // Handle saving background settings
  // NOTE: This hook MUST be before early returns to satisfy React's Rules of Hooks
  const handleSaveBackgroundSettings = useCallback(async (settings: BackgroundSettings) => {
    if (!backgroundSettingsTarget) return;

    const targetId = backgroundSettingsTarget.id;

    // Immediately update local override for instant UI response
    // Use flushSync to force synchronous update before async save
    flushSync(() => {
      setSavedBackgroundOverride(settings);
    });

    if (backgroundSettingsTarget.type === 'room') {
      await saveBgRoomLayout(targetId, {
        ...bgTargetRoomLayout,
        background: settings,
      });
      if (targetId === selectedRoomId) {
        refetchRoomLayout();
      }
    } else if (backgroundSettingsTarget.type === 'home') {
      await saveBgHomeLayout(targetId, {
        ...bgTargetHomeLayout,
        background: settings,
      });
      if (targetId === selectedHomeId) {
        refetchHomeLayout();
      }
    } else if (backgroundSettingsTarget.type === 'collection') {
      await saveBgCollectionLayout(targetId, {
        ...bgTargetCollectionLayout,
        background: settings,
      });
      if (targetId === selectedCollectionId) {
        refetchCollectionLayout();
      }
    } else if (backgroundSettingsTarget.type === 'collectionGroup') {
      await saveBgGroupLayout(targetId, {
        ...bgTargetGroupLayout,
        background: settings,
      });
      if (targetId === selectedCollectionGroupId) {
        refetchCollectionGroupLayout();
      }
    } else if (backgroundSettingsTarget.type === 'roomGroup') {
      await saveBgRoomGroupLayout(targetId, {
        ...bgTargetRoomGroupLayout,
        background: settings,
      });
    }
  }, [backgroundSettingsTarget, bgTargetRoomLayout, bgTargetHomeLayout, bgTargetCollectionLayout, bgTargetGroupLayout, bgTargetRoomGroupLayout, saveBgRoomLayout, saveBgHomeLayout, saveBgCollectionLayout, saveBgGroupLayout, saveBgRoomGroupLayout, selectedRoomId, selectedHomeId, selectedCollectionId, selectedCollectionGroupId, refetchRoomLayout, refetchHomeLayout, refetchCollectionLayout, refetchCollectionGroupLayout]);

  // Handle saving background to all homes
  const handleSaveBackgroundToAllHomes = useCallback(async (settings: BackgroundSettings) => {
    for (const home of homes) {
      await saveBgHomeLayout(home.id, { background: settings });
    }
    // Refetch current home layout if viewing one
    if (selectedHomeId) {
      refetchHomeLayout();
    }
  }, [homes, saveBgHomeLayout, selectedHomeId, refetchHomeLayout]);

  // Handle saving background to all rooms
  const handleSaveBackgroundToAllRooms = useCallback(async (settings: BackgroundSettings) => {
    for (const room of rooms) {
      await saveBgRoomLayout(room.id, { background: settings });
    }
    // Refetch current room layout if viewing one
    if (selectedRoomId) {
      refetchRoomLayout();
    }
  }, [rooms, saveBgRoomLayout, selectedRoomId, refetchRoomLayout]);

  // Handle saving background to all collections
  const handleSaveBackgroundToAllCollections = useCallback(async (settings: BackgroundSettings) => {
    for (const collection of allCollections) {
      await saveBgCollectionLayout(collection.id, { background: settings });
    }
    // Refetch current collection layout if viewing one
    if (selectedCollectionId) {
      refetchCollectionLayout();
    }
  }, [allCollections, saveBgCollectionLayout, selectedCollectionId, refetchCollectionLayout]);

  // Handle saving background to all groups in current collection
  const handleSaveBackgroundToAllGroups = useCallback(async (settings: BackgroundSettings) => {
    const groups = collectionPayload.groups || [];
    for (const group of groups) {
      await saveBgGroupLayout(group.id, { background: settings });
    }
    // Refetch current group layout if viewing one
    if (selectedCollectionGroupId) {
      refetchCollectionGroupLayout();
    }
  }, [collectionPayload.groups, saveBgGroupLayout, selectedCollectionGroupId, refetchCollectionGroupLayout]);

  // Handler for opening background settings from context menu
  const openBackgroundSettingsFromContext = useCallback(() => {
    if (selectedCollectionId && selectedCollectionGroupId) {
      const group = collectionPayload.groups.find(g => g.id === selectedCollectionGroupId);
      setBackgroundSettingsTarget({
        type: 'collectionGroup',
        id: selectedCollectionGroupId,
        name: group?.name || 'Group',
        parentId: selectedCollectionId,
      });
    } else if (selectedCollectionId) {
      const collection = selectedCollection;
      setBackgroundSettingsTarget({
        type: 'collection',
        id: selectedCollectionId,
        name: collection?.name || 'Collection',
      });
    } else if (selectedRoomId && selectedHomeId) {
      const room = rooms.find(r => r.id === selectedRoomId);
      setBackgroundSettingsTarget({
        type: 'room',
        id: selectedRoomId,
        name: room?.name || 'Room',
      });
    } else if (selectedHomeId) {
      const home = homes.find(h => h.id === selectedHomeId);
      setBackgroundSettingsTarget({
        type: 'home',
        id: selectedHomeId,
        name: home?.name || 'Home',
      });
    } else {
      return; // No entity selected
    }
    setBackgroundSettingsOpen(true);
  }, [selectedCollectionId, selectedCollectionGroupId, selectedRoomId, selectedHomeId, collectionPayload.groups, selectedCollection, rooms, homes]);

  const selectedHome = homes.find(h => h.id === selectedHomeId);

  const handleCloseAccessorySelection = useCallback(() => {
    setAccessorySelectionOpen(false);
  }, []);

  // Accessory selection save handler
  const handleAccessorySelectionSave = useCallback(async (selectedIds: string[], selectedServiceGroupIds: string[]) => {
    const success = await saveSettings({ includedAccessoryIds: selectedIds, includedServiceGroupIds: selectedServiceGroupIds }, 'includedAccessoryIds', true);
    if (success) {
      setAccessorySelectionOpen(false);
      refetchSettings();
      // Update relay local-handler
      if (isRelayCapable()) {
        setRelayAllowedIds(selectedIds);
      }
      // Invalidate and refetch accessories so sidebar/widgets update
      invalidateHomeKitCache('accessories', { prefix: true });
      refetchAccessories();
      toast.success('Accessory selection saved');
    }
  }, [saveSettings, refetchAccessories]);

  // Auto-open accessory selection when free plan and no selection exists (relay mode).
  // Skipped during onboarding — new users haven't picked a relay/cloud mode yet,
  // so prompting them to pick "which 10 accessories matter" is premature noise.
  const autoOpenedSelectionRef = useRef(false);
  useEffect(() => {
    if (accountType !== 'free') return;
    if (!isRelayCapable()) return;
    if (autoOpenedSelectionRef.current) return;
    if (!serverConnected) return;
    if (!settingsData) return; // Wait for settings to load
    if (showOnboarding) return; // Hold off until they've completed setup
    if (includedAccessoryIds.length > 0) return; // Already has selection

    // Also bail if onboarding flag isn't set yet — covers the brief window
    // between sign-in and the onboarding overlay appearing on cloud mode.
    try {
      const parsed = settingsData?.settings?.data
        ? JSON.parse(settingsData.settings.data) as import('@/lib/graphql/types').UserSettingsData
        : null;
      const completed = parsed?.onboarding?.completed || parsed?.onboardingCompleted;
      if (!isCommunity && !completed) return;
    } catch { /* fall through */ }

    const homes = homesData?.homes;
    if (!homes || homes.length === 0) return;

    autoOpenedSelectionRef.current = true;
    setAccessorySelectionOpen(true);
  }, [accountType, serverConnected, settingsData, homesData, includedAccessoryIds, showOnboarding]);

  // Tracks which billing action is in-flight so the relevant button can show
  // a spinner and ignore duplicate clicks. Watchdog clears it after 60s if
  // a try/finally somehow gets bypassed (e.g. background-tabbed during a
  // StoreKit prompt) so the buttons never become permanently disabled.
  const [billingBusy, setBillingBusy] = useState<null | 'upgrade' | 'manage'>(null);
  useEffect(() => {
    if (!billingBusy) return;
    const t = setTimeout(() => setBillingBusy(null), 60_000);
    return () => clearTimeout(t);
  }, [billingBusy]);

  // Upgrade handler. There is one plan to buy; `intent` records what the
  // customer was doing, for the return from Stripe (see lib/checkout-intent).
  const startUpgrade = useCallback(async (intent?: CheckoutIntent) => {
    if (billingBusy) return;
    // An App Store subscriber cannot start a Stripe purchase as well (the
    // server refuses, to prevent double billing). Their plan is managed on
    // Apple's subscriptions page.
    if (accountData?.account?.subscriptionSource === 'apple') {
      openManageSubscriptions();
      toast.info('Manage your subscription from the App Store subscriptions page.');
      return;
    }
    setBillingBusy('upgrade');
    try {
      if (intent) rememberCheckoutIntent(intent);
      const result = await purchasePlan();
      if (result.redirectUrl) {
        window.location.href = result.redirectUrl;
        return;
      }
      // Nothing is leaving for checkout, so there is no return to prepare for.
      clearCheckoutIntent();
      if (result.upgraded) {
        toast.success('Upgraded to Standard');
        await apolloClient.refetchQueries({ include: ['GetAccount', 'GetMe'] });
      } else if (result.error) {
        toast.error(result.error);
      }
    } finally {
      setBillingBusy(null);
    }
  }, [billingBusy, accountData]);
  const handleUpgrade = useCallback(() => startUpgrade(), [startUpgrade]);
  /** Upgrading in order to put a home on the cloud relay — from Settings → Homes. */
  const handleUpgradeForCloudRelay = useCallback(() => startUpgrade('cloud-home'), [startUpgrade]);

  // Smart Deal badge — rendered as a child component so it reads DealsContext from inside the provider
  const getDealBadge = useCallback((accessory: import('@/lib/graphql/types').HomeKitAccessory) => {
    if (!showSmartDeals) return null;
    return <AccessoryDealBadge accessory={accessory} />;
  }, [showSmartDeals]);

  // Manage subscription handler — branches on which billing system owns the
  // user's active sub. Apple-paid → StoreKit sheet. Stripe-paid → Stripe
  // portal (works for legacy web customers signed into the App Store build,
  // managing an existing externally-paid sub which Apple permits).
  const handleManageSubscription = useCallback(async () => {
    if (billingBusy) return;
    setBillingBusy('manage');
    try {
      const source = accountData?.account?.subscriptionSource;
      if (source === 'apple') {
        openManageSubscriptions();
        return;
      }
      const { data } = await createPortalMutation();
      if (data?.createPortalSession?.url) {
        const w = window as any;
        if (w.webkit?.messageHandlers?.homecast) {
          w.webkit.messageHandlers.homecast.postMessage({
            action: 'openUrl',
            url: data.createPortalSession.url,
          });
        } else {
          window.location.href = data.createPortalSession.url;
        }
      } else if (data?.createPortalSession?.error) {
        toast.error(data.createPortalSession.error);
      }
    } catch (e) {
      toast.error('Failed to open subscription management');
    } finally {
      setBillingBusy(null);
    }
  }, [accountData, createPortalMutation, billingBusy]);

  // Onboarding completion handler
  const handleOnboardingComplete = useCallback(async (setupPath: SetupPath, enrollmentId?: string) => {
    onboardingDismissedRef.current = true;
    setShowOnboarding(false);
    setOnboardingInitialStep('intent');
    try {
      const currentSettings: import('@/lib/graphql/types').UserSettingsData = settingsData?.settings?.data ? JSON.parse(settingsData.settings.data) : {};
      const updated = {
        ...currentSettings,
        onboardingCompleted: true,
        onboarding: {
          completed: true,
          setupPath,
          ...(enrollmentId ? { pendingEnrollmentId: enrollmentId } : {}),
        },
      };
      await updateSettingsMutation({ variables: { data: JSON.stringify(updated) } });
    } catch { /* ignore save errors */ }
  }, [settingsData, updateSettingsMutation]);

  /**
   * Hand the wizard over to Settings → Homes, which owns the real add-a-home
   * flow. Reached by someone who is already on Standard (nothing to buy) or
   * already has homes (adding another is a Settings task, not a first run).
   *
   * Onboarding is marked complete on the way out, or the first-run effect
   * re-opens the wizard on top of the settings dialog we just opened.
   * `cloudCheckoutJustCompleted` is what makes HomesSection open its add
   * dialog straight away — the same route taken after a cloud checkout.
   */
  const handleAddHomeInSettings = useCallback(() => {
    handleOnboardingComplete('cloud-relay');
    setCloudCheckoutJustCompleted(true);
    setSettingsInitialTab('homes');
    setSettingsOpen(true);
  }, [handleOnboardingComplete]);

  const handleSetupMac = useCallback(async () => {
    try {
      const currentSettings: import('@/lib/graphql/types').UserSettingsData = settingsData?.settings?.data ? JSON.parse(settingsData.settings.data) : {};
      const updated = {
        ...currentSettings,
        onboarding: {
          completed: currentSettings.onboarding?.completed ?? true,
          ...currentSettings.onboarding,
          setupPath: 'mac-relay' as const,
        },
      };
      await updateSettingsMutation({ variables: { data: JSON.stringify(updated) } });
    } catch { /* ignore save errors */ }
  }, [settingsData, updateSettingsMutation]);

  // Tutorial completion handler
  const handleTutorialComplete = useCallback(async () => {
    tutorialDismissedRef.current = true;
    setShowTutorial(false);
    try {
      const currentSettings: import('@/lib/graphql/types').UserSettingsData = settingsData?.settings?.data ? JSON.parse(settingsData.settings.data) : {};
      const updated = { ...currentSettings, tutorialCompleted: true };
      const updatedJson = JSON.stringify(updated);
      await updateSettingsMutation({
        variables: { data: updatedJson },
        optimisticResponse: {
          updateSettings: {
            __typename: 'UpdateSettingsResult',
            success: true,
            settings: { __typename: 'UserSettings', data: updatedJson },
          },
        },
      });
    } catch { /* ignore save errors */ }
  }, [settingsData, updateSettingsMutation]);

  // Same visual as index.html's #app-loader and the Suspense fallback, so the
  // boot sequence is one continuous screen. It used to be bg-background, which
  // flashed white between the black splash and the wallpaper.
  if (authLoading) {
    // Community mode waits on a relay that may simply never answer — a Mac that
    // is asleep, on another network, or not running the app. A black screen and
    // a spinner, indefinitely, is the worst possible answer to that. Say which
    // machine we are waiting for, and past twenty seconds offer a way out of it.
    const relayAddress = isCommunity && isClientMode() ? getRelayAddress() : null;
    const connectingTo = relayAddress
      ? `Connecting to ${relayAddress}\u2026`
      : isCommunity ? 'Connecting to this Mac\u2026' : 'Signing in\u2026';
    return (
      <AppBootFallback
        status={connectingTo}
        stuckAfterMs={20000}
        stuckMessage={relayAddress
          ? `Still trying to reach ${relayAddress}. Check that Mac is awake, that Homecast is running on it, and that both devices are on the same network.`
          : isCommunity
            ? "Still starting up. If this Mac has just woken, give it a moment."
            : "Still signing in. Check your connection."}
        stuckActions={
          // This screen is hard black in both themes, so these cannot use the
          // themed variants: `secondary` renders a light pill, and `ghost`'s
          // themed hover background sticks after a tap on iOS — which is how
          // Sign out became a solid white pill with white/60 text on it.
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              size="sm"
              className="bg-white text-black hover:bg-white/90"
              onClick={() => window.location.reload()}
            >
              Try again
            </Button>
            {relayAddress && (
              <Button
                size="sm"
                variant="outline"
                className="border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white"
                onClick={forgetRelay}
              >
                Change host
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="text-white/60 hover:bg-white/10 hover:text-white"
              onClick={logout}
            >
              Sign out
            </Button>
          </div>
        }
      />
    );
  }

  markBoot('auth');

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (accountType === 'managed') {
    return <ManagedRelayDashboard />;
  }

  if (accountType === 'waitlist' && !isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="max-w-sm w-full text-center space-y-4">
          <div className="flex justify-center">
            <img src="/icon-192.png" alt="Homecast" className="h-12 w-12 rounded-xl" />
          </div>
          <h1 className="text-xl font-semibold">You're on the waiting list</h1>
          <p className="text-sm text-muted-foreground">
            Your account has been created but is not yet activated. We'll let you know when you're in!
          </p>
          {/* The app rechecks whenever it comes back to the foreground, but if
              you have just been told you are in, waiting for that is its own
              small frustration. */}
          <div className="flex items-center justify-center gap-2 mt-4">
            <Button
              size="sm"
              disabled={checkingActivation}
              onClick={async () => {
                setCheckingActivation(true);
                try { await refetchAccount(); } finally { setCheckingActivation(false); }
              }}
            >
              {checkingActivation ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Check again'}
            </Button>
            <Button variant="outline" size="sm" onClick={logout}>
              Log Out
            </Button>
          </div>
          {/* A waitlisted account can't reach Settings, and it is still an
              account created in the app — App Store guideline 5.1.1(v) says it
              must be deletable from here (homecast-cloud#214). */}
          <div className="pt-2">
            <DeleteAccountSection logout={logout} variant="button" />
          </div>
        </div>
      </div>
    );
  }

  // Get all displayable characteristics from an accessory
  const getDisplayableCharacteristics = (accessory: HomeKitAccessory) => {
    const result: Array<{
      type: string;
      value: any;
      meta: CharacteristicMeta;
      isWritable: boolean;
    }> = [];

    for (const service of accessory.services || []) {
      // Skip accessory_information service (contains model, manufacturer, etc.)
      if (service.serviceType === 'accessory_information') continue;

      for (const char of service.characteristics || []) {
        const meta = getCharacteristicMeta(char.characteristicType);
        // Parse the JSON-encoded value from the server
        const parsedValue = parseCharacteristicValue(char.value);
        // Only include non-hidden characteristics that have values (or are writable controls)
        const isControl = meta.controlType === 'toggle' || meta.controlType === 'slider';
        if (meta.controlType !== 'hidden' && (parsedValue != null || isControl)) {
          result.push({
            type: char.characteristicType,
            value: parsedValue,
            meta,
            isWritable: char.isWritable ?? isControl,
          });
        }
      }
    }

    // Remove duplicates (same characteristic type)
    const seen = new Set<string>();
    return result.filter(c => {
      if (seen.has(c.type)) return false;
      seen.add(c.type);
      return true;
    });
  };

  const getAccessoryIcon = (category: string | undefined) => {
    switch ((category || '').toLowerCase()) {
      case 'lightbulb': return <Lightbulb className="h-4 w-4" />;
      case 'switch': return <Power className="h-4 w-4" />;
      case 'thermostat': return <Thermometer className="h-4 w-4" />;
      case 'fan': return <Wind className="h-4 w-4" />;
      case 'lock': return <Lock className="h-4 w-4" />;
      case 'sensor': return <Droplets className="h-4 w-4" />;
      case 'door': return <DoorOpen className="h-4 w-4" />;
      case 'outlet': return <Plug className="h-4 w-4" />;
      case 'camera': return <Camera className="h-4 w-4" />;
      case 'speaker': return <Speaker className="h-4 w-4" />;
      case 'tv': case 'television': return <Tv className="h-4 w-4" />;
      default: return <Power className="h-4 w-4" />;
    }
  };


  const refreshAll = () => {
    setIsManualRefreshing(true);
    setRefreshProgress({ done: 0, total: 0 });

    // Hold the overlay on the actual refetches. It used to be cleared by an
    // effect watching `accessoriesLoading`, but refetching over cached data
    // never sets that flag — so "Refreshing…" appeared for a single frame and
    // vanished long before any data arrived, which read as the refresh having
    // done nothing.
    const pending: Promise<unknown>[] = [Promise.resolve(refetchSessions())];
    // Refetch collections if viewing a collection
    if (selectedCollection && refetchCollectionsRef.current) {
      pending.push(Promise.resolve(refetchCollectionsRef.current()));
    }
    if (hasContentAccess) {
      pending.push(Promise.resolve(refetchHomes()));
      if (selectedHomeId) {
        pending.push(Promise.resolve(refetchRooms()));
        pending.push(Promise.resolve(refetchAccessories()));
        pending.push(Promise.resolve(refetchServiceGroups()));
      }
    }

    // Report real progress rather than spinning indefinitely. An indeterminate
    // spinner over a refresh that can legitimately take many seconds gives no
    // way to tell "working" from "wedged", which is exactly how it read.
    setRefreshProgress({ done: 0, total: pending.length });
    let settled = 0;
    for (const p of pending) {
      void p.then(
        () => setRefreshProgress({ done: ++settled, total: pending.length }),
        () => setRefreshProgress({ done: ++settled, total: pending.length }),
      );
    }

    // A wedged relay must not strand the overlay; the 10-minute page reload
    // below is a last resort, not a loading state.
    const ceiling = new Promise(resolve => setTimeout(resolve, 20_000));
    void Promise.race([Promise.allSettled(pending), ceiling])
      .then(() => setIsManualRefreshing(false));
  };
  refreshAllRef.current = refreshAll;

  const startHardReloadCountdown = () => {
    if (hardReloadTimerRef.current) clearInterval(hardReloadTimerRef.current);
    setHardReloadCountdown(3);
    let remaining = 3;
    hardReloadTimerRef.current = setInterval(async () => {
      remaining--;
      if (remaining <= 0) {
        if (hardReloadTimerRef.current) clearInterval(hardReloadTimerRef.current);
        hardReloadTimerRef.current = null;
        if ('caches' in window) {
          await caches.keys().then(names => Promise.all(names.map(n => caches.delete(n))));
        }
        window.location.reload();
      } else {
        setHardReloadCountdown(remaining);
      }
    }, 1000);
  };

  const cancelHardReload = () => {
    if (hardReloadTimerRef.current) clearInterval(hardReloadTimerRef.current);
    hardReloadTimerRef.current = null;
    setHardReloadCountdown(null);
  };

  const handlePullRefresh = async () => {
    // Pull super far (500px+ raw finger distance) → hard reload countdown
    if (pullMaxDeltaRef.current > 500) {
      startHardReloadCountdown();
      return Promise.resolve();
    }

    refreshAll();
    // Resolve immediately — the blurred overlay handles the loading state
    return Promise.resolve();
  };



  // Right menu for header (three dots menu)
  /**
   * The ⋯ menu, as data.
   *
   * One list drives two renderers: the web `DropdownMenu` below and, on iOS
   * with the native header preview on (parob/homecast-cloud#120), a `UIMenu`
   * on the bar's own ⋯ button. Item ids are what the native side hands back;
   * `symbol` is the SF Symbol the native side draws.
   */
  type OverflowItem = {
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    symbol: string;
    onSelect: () => void;
    destructive?: boolean;
    disabled?: boolean;
    spin?: boolean;
    tour?: string;
  };
  type OverflowSection = {
    id: string;
    /** Drawn as the rounded context card with a title and a refresh control. */
    title?: string;
    /** A plain section that wants a separator above it. */
    separator?: boolean;
    items: OverflowItem[];
  };

  const refreshing = accessoriesLoading || collectionsLoading;
  const refreshItem: OverflowItem = { id: 'refresh', label: 'Refresh', icon: RotateCw, symbol: 'arrow.clockwise', onSelect: refreshAll, disabled: refreshing, spin: refreshing };
  const overflowSections: OverflowSection[] = [];

  if (selectedCollectionId && selectedCollectionGroupId && hasContentAccess) {
    overflowSections.push({
      id: 'group',
      title: collectionPayload.groups.find(g => g.id === selectedCollectionGroupId)?.name || 'Group',
      items: [
        { id: 'group-share', label: 'Share', icon: Share, symbol: 'square.and.arrow.up', tour: 'share-menu-item', onSelect: () => {
          const collection = allCollections.find(c => c.id === selectedCollectionId);
          const collectionPayloadForGroup = collection ? parseCollectionPayload(collection.payload) : { groups: [], items: [] };
          const group = collectionPayloadForGroup.groups.find(g => g.id === selectedCollectionGroupId);
          if (group) setSidebarShareGroup({ collectionId: selectedCollectionId, groupId: selectedCollectionGroupId, groupName: group.name });
        } },
        { id: 'group-select', label: 'Select Accessories', icon: Plus, symbol: 'plus', onSelect: () => setCollectionAddItemsOpen(true) },
        { id: 'group-background', label: 'Background', icon: ImageIcon, symbol: 'photo', tour: 'background-menu-item', onSelect: () => {
          const group = collectionPayload.groups.find(g => g.id === selectedCollectionGroupId);
          setBackgroundSettingsTarget({ type: 'collectionGroup', id: selectedCollectionGroupId!, name: group?.name || 'Group', parentId: selectedCollectionId });
          setBackgroundSettingsOpen(true);
        } },
        { id: 'group-rename', label: 'Rename', icon: Pencil, symbol: 'pencil', onSelect: () => {
          const group = collectionPayload.groups.find(g => g.id === selectedCollectionGroupId);
          if (group) setSidebarRenamingGroup({ id: group.id, name: group.name });
        } },
        { id: 'group-delete', label: 'Delete', icon: Trash2, symbol: 'trash', destructive: true, onSelect: () => setSidebarDeletingGroupId(selectedCollectionGroupId!) },
      ],
    });
  } else if (selectedCollectionId && hasContentAccess) {
    overflowSections.push({
      id: 'collection',
      title: selectedCollection?.name || 'Collection',
      items: [
        { id: 'collection-share', label: 'Share', icon: Share, symbol: 'square.and.arrow.up', tour: 'share-menu-item', onSelect: () => {
          const collection = allCollections.find(c => c.id === selectedCollectionId);
          if (collection) setSidebarShareCollection(collection);
        } },
        { id: 'collection-select', label: 'Select Accessories', icon: Plus, symbol: 'plus', onSelect: () => setCollectionAddItemsOpen(true) },
        { id: 'collection-group', label: 'Add Group', icon: FolderPlus, symbol: 'folder.badge.plus', onSelect: () => setCollectionAddingGroup(true) },
        { id: 'collection-background', label: 'Background', icon: ImageIcon, symbol: 'photo', tour: 'background-menu-item', onSelect: () => {
          setBackgroundSettingsTarget({ type: 'collection', id: selectedCollectionId, name: selectedCollection?.name || 'Collection' });
          setBackgroundSettingsOpen(true);
        } },
        { id: 'collection-rename', label: 'Rename', icon: Pencil, symbol: 'pencil', onSelect: () => {
          const collection = allCollections.find(c => c.id === selectedCollectionId);
          if (collection) setSidebarRenamingCollection(collection);
        } },
        { id: 'collection-delete', label: 'Delete', icon: Trash2, symbol: 'trash', destructive: true, onSelect: () => {
          const collection = allCollections.find(c => c.id === selectedCollectionId);
          if (collection) setSidebarDeletingCollection(collection);
        } },
      ],
    });
  } else if (selectedRoomId && selectedHomeId && hasContentAccess) {
    overflowSections.push({
      id: 'room',
      title: rooms.find(r => r.id === selectedRoomId)?.name || 'Room',
      items: [
        { id: 'room-share', label: 'Share', icon: Share, symbol: 'square.and.arrow.up', tour: 'share-menu-item', onSelect: () => {
          const room = rooms.find(r => r.id === selectedRoomId);
          if (room) setSidebarShareRoom({ room, homeId: selectedHomeId! });
        } },
        { id: 'room-analytics', label: 'Analytics', icon: LineChart, symbol: 'chart.xyaxis.line', onSelect: () => {
          const room = rooms.find(r => r.id === selectedRoomId);
          openAnalyticsScoped({ level: 'category', category: 'climate', room: room?.name ?? null, homeId: selectedHomeId ?? undefined });
        } },
        { id: 'room-background', label: 'Background', icon: ImageIcon, symbol: 'photo', tour: 'background-menu-item', onSelect: () => {
          const room = rooms.find(r => r.id === selectedRoomId);
          setBackgroundSettingsTarget({ type: 'room', id: selectedRoomId!, name: room?.name || 'Room' });
          setBackgroundSettingsOpen(true);
        } },
        // Hide Room used to sit here. Hiding the room you are standing in
        // sent you somewhere else to prove it worked; it now lives on the
        // room's own sidebar row, next to every other room you might hide.
      ],
    });
  } else if (selectedHomeId && hasContentAccess) {
    overflowSections.push({
      id: 'home',
      title: homes.find(h => h.id === selectedHomeId)?.name || 'Home',
      items: [
        { id: 'home-share', label: 'Share', icon: Share, symbol: 'square.and.arrow.up', tour: 'share-menu-item', onSelect: () => {
          const home = homes.find(h => h.id === selectedHomeId);
          if (home) setSidebarShareHome(home);
        } },
        { id: 'home-analytics', label: 'Analytics', icon: LineChart, symbol: 'chart.xyaxis.line', onSelect: () => openAnalyticsScoped({ level: 'home', homeId: selectedHomeId ?? undefined }) },
        { id: 'home-background', label: 'Background', icon: ImageIcon, symbol: 'photo', tour: 'background-menu-item', onSelect: () => {
          const home = homes.find(h => h.id === selectedHomeId);
          setBackgroundSettingsTarget({ type: 'home', id: selectedHomeId!, name: home?.name || 'Home' });
          setBackgroundSettingsOpen(true);
        } },
        // Hide Home moved to the home's sidebar row, for the same reason as
        // Hide Room above.
      ],
    });
  } else if (hasContentAccess) {
    overflowSections.push({ id: 'refresh', items: [refreshItem] });
  }

  if (selectedHomeId && !selectedCollectionId && hasContentAccess) {
    const section = overflowSections.find(section => section.id === 'home' || section.id === 'room');
    // One Create, on the home menu and the room menu alike. It replaced
    // Create Scene, Add Room Group and Add Accessory, which were three of the
    // seven things this menu led with — and it is the first way to start an
    // automation that does not go through the list of existing ones.
    // Automations is not here: it is a page of the home, in the left menu and
    // the phone's dropdown beside the rooms, not something this menu opens.
    section?.items.unshift(
      { id: 'home-create', label: 'Create', icon: Plus, symbol: 'plus', onSelect: () => setCreateOpen(true) },
    );
  }

  const createOptions = visibleCreateOptions({ isViewOnly });
  const handleCreateChoice = (id: CreateOptionId) => {
    setCreateOpen(false);
    // Let the chooser finish closing before the next dialog opens: two Radix
    // dialogs swapping in the same tick fight over focus and the body's
    // pointer-events lock.
    window.setTimeout(() => {
      switch (id) {
        case 'automation':
          setAutomationCreatePending(true);
          openAutomations();
          break;
        case 'scene':
          dashboardScenes.createScene();
          break;
        case 'room-group': {
          const home = homes.find(h => h.id === selectedHomeId);
          if (home) { setCreateRoomGroupHome(home); setCreateRoomGroupDialogOpen(true); }
          break;
        }
        case 'collection':
          setCreateCollectionOpen(true);
          break;
        case 'virtual-accessory':
          // Pre-selects the room you are in, since that is where you asked.
          openHelperEditor({ roomId: selectedRoomId || undefined });
          break;
      }
    }, 150);
  };

  const generalItems: OverflowItem[] = [];
  // Touch reveals hidden things by entering Edit Layout, which shows them
  // automatically. The Mac has no edit mode, so without this the only way
  // to find something you had hidden is to already know it is there and
  // right-click the tile next to it.
  if (!isTouchDevice && hasContentAccess) {
    generalItems.push(showHiddenItems
      ? { id: 'hidden-hide', label: 'Hide Hidden Items', icon: EyeOff, symbol: 'eye.slash', onSelect: handleToggleShowHidden }
      : { id: 'hidden-show', label: 'Show Hidden Items', icon: Eye, symbol: 'eye', onSelect: handleToggleShowHidden });
  }
  if (isTouchDevice && hasContentAccess) {
    generalItems.push({ id: 'edit-layout', label: editMode ? 'Done Editing' : 'Edit Layout', icon: Pencil, symbol: 'pencil', onSelect: () => setEditModeAndTidy(!editMode) });
  }
  // Agent has its own button in the header at every width, and the iOS native
  // bar draws one too. A build of the app from before its bar had the button
  // is the one place without: there, and only there, Agent is reached from
  // this menu.
  if (agentAvailable && hasContentAccess && nativeHeaderActive && !nativeHeaderDrawsAgent()) {
    generalItems.push({ id: 'agent', label: 'Agent', icon: AgentIcon, symbol: 'sparkles', onSelect: openAgent });
  }
  generalItems.push({ id: 'settings', label: 'Settings', icon: Settings, symbol: 'gearshape', onSelect: () => setSettingsOpen(true) });
  if (hasStagingAccess) {
    generalItems.push({ id: 'environment', label: config.isStaging ? 'Switch to Production' : 'Switch to Staging', icon: FlaskConical, symbol: 'flask', onSelect: async () => {
      if (config.isStaging) {
        switchEnvironment('production');
        return;
      }
      // Staging's server is scaled to zero between deploys, and going there
      // then lands on a login that can't succeed. Wake it first instead.
      if (!(await stagingServerIsUp())) {
        const id = toast.loading('Waking staging for 6 hours…', { description: 'Usually takes about three minutes.' });
        const result = await wakeStagingAndSwitch();
        if (result.ok) toast.success('Staging is awake for 6 hours', { id });
        else toast.error("Couldn't wake staging", { id, description: result.error });
        return;
      }
      switchEnvironment('staging');
    } });
  }
  // Only where the admin panel actually exists: it ships in the cloud
  // package, and a build without that (the community build, a dev checkout
  // without `src/cloud/`) rendered a null component and crashed the page.
  if (isAdmin && !isCommunity && AdminDashboard) {
    generalItems.push({ id: 'admin', label: 'Admin', icon: Server, symbol: 'server.rack', onSelect: () => navigate('/portal/admin') });
  }
  overflowSections.push({ id: 'general', separator: overflowSections[0]?.id === 'refresh', items: generalItems });
  // The demo has no account to sign out of.
  if (!isDemo && (!isCommunity || !isRelayCapable())) {
    overflowSections.push({ id: 'session', separator: true, items: [
      { id: 'sign-out', label: 'Sign Out', icon: LogOut, symbol: 'rectangle.portrait.and.arrow.right', onSelect: isCommunity ? resetAndUninstall : logout },
    ] });
  }

  // The same list, in the shape the native bar reads. A context card's
  // refresh control becomes a plain item there. Rebuilt every render, like the
  // JSX it mirrors — `AppHeader` publishes it only when its content changes.
  // No hooks here: this sits below an early return.
  const nativeMenu: NativeHeaderMenuSection[] = overflowSections.map(section => ({
    id: section.id,
    ...(section.title ? { title: section.title } : {}),
    items: [...section.items, ...(section.title ? [refreshItem] : [])].map(item => ({
      id: `${section.id}:${item.id}`,
      label: item.label,
      symbol: item.symbol,
      ...(item.destructive ? { destructive: true } : {}),
      ...(item.disabled ? { disabled: true } : {}),
    })),
  }));
  // A fresh closure each render is fine: the header keeps the latest one in a
  // ref, so a native pick always runs against this render's sections.
  const handleNativeMenuAction = (itemId: string) => {
    const [sectionId, id] = itemId.split(':');
    const section = overflowSections.find(s => s.id === sectionId);
    if (!section) return;
    const item = id === 'refresh' && section.title ? refreshItem : section.items.find(i => i.id === id);
    item?.onSelect();
  };
  // The big text at the top of the native header: the room, room group or
  // collection being viewed. Empty on the home view, where the home name is
  // the large text and hands over to the bar's title on scroll.
  const nativeHeading = selectedCollectionId
    ? ((selectedCollectionGroupId && collectionPayload.groups.find(g => g.id === selectedCollectionGroupId)?.name) || selectedCollection?.name || '')
    : (selectedRoomId || selectedRoomGroupId) ? (statusAreaName ?? '') : automationsView ? 'Automations' : '';

  // What the native bar should look like: light-on-dark whenever the page is.
  const nativeAppearance: 'dark' | 'light' = isDarkBackground ? 'dark' : 'light';

  // What the native ☰ menu offers (parob/homecast-cloud#120). Homes are not
  // here — the title menu has them — so this is the current home's rooms and
  // room groups, then the collections. The web drawer stays one item away for
  // everything it does that a menu cannot (reorder, hide, create).
  const normalizeRoomId = (id: string) => id.toLowerCase().replace(/-/g, '');
  const onWholeHome = !selectedRoomId && !selectedRoomGroupId && !selectedCollectionId;
  // `icon` is for the web rendering of the same menu (mobile web has no
  // native bar); it is a function, so JSON drops it on the way to native.
  type NavItem = NativeHeaderNavItem & { icon?: React.ComponentType<{ className?: string }>; children?: NavItem[] };
  type NavSection = { id: string; title?: string; items: NavItem[] };
  const roomItem = (room: { id: string; name: string }): NavItem => ({
    id: `room:${room.id}`,
    label: room.name,
    symbol: getRoomSymbol(room.name),
    icon: getRoomIcon(room.name),
    selected: !selectedCollectionId && selectedRoomId === room.id,
  });
  const nativeNavigation: NavSection[] = [];
  if (selectedHomeId && hasContentAccess) {
    const roomItems: NavItem[] = [
      { id: 'home', label: 'All Rooms', symbol: 'house', icon: House, selected: onWholeHome && !automationsView },
      // A page of the home, listed with its rooms — the same row the left
      // menu shows above them.
      ...(automationsOffered ? [{ id: 'automations', label: 'Automations', symbol: 'bolt.badge.clock', icon: Zap, selected: automationsView }] : []),
    ];
    for (const group of roomGroups) {
      const members = group.roomIds
        .map((rid) => rooms.find((r) => normalizeRoomId(r.id) === normalizeRoomId(rid)))
        .filter((r): r is NonNullable<typeof r> => !!r);
      roomItems.push({
        id: `roomgroup:${group.entityId}`,
        label: group.name,
        symbol: 'square.3.layers.3d',
        icon: Layers,
        children: [
          { id: `roomgroup:${group.entityId}`, label: 'All', symbol: 'square.3.layers.3d', icon: Layers, selected: !selectedCollectionId && selectedRoomGroupId === group.entityId && !selectedRoomId },
          ...members.map(roomItem),
        ],
      });
    }
    roomItems.push(...visibleRooms.map(roomItem));
    nativeNavigation.push({ id: 'rooms', items: roomItems });
  }
  if (hasContentAccess && allCollections.length > 0) {
    nativeNavigation.push({
      id: 'collections',
      title: 'Collections',
      items: allCollections.map((collection) => {
        const groups = parseCollectionPayload(collection.payload).groups;
        const selectedHere = selectedCollectionId === collection.id;
        if (groups.length === 0) {
          return { id: `collection:${collection.id}`, label: collection.name, symbol: 'folder', icon: Folder, selected: selectedHere };
        }
        return {
          id: `collection:${collection.id}`,
          label: collection.name,
          symbol: 'folder',
          icon: Folder,
          children: [
            { id: `collection:${collection.id}`, label: 'All', symbol: 'folder', icon: Folder, selected: selectedHere && !selectedCollectionGroupId },
            ...groups.map((group) => ({
              id: `collectiongroup:${collection.id}/${group.id}`,
              label: group.name,
              symbol: 'rectangle.3.group',
              icon: Layers,
              selected: selectedHere && selectedCollectionGroupId === group.id,
            })),
          ],
        };
      }),
    });
  }
  // Mobile web has no native bar and, now, no ☰: the home name in the page
  // heading carries the same menu the native title does — homes first, then
  // this home's rooms and groups, then the collections.
  // The left menu hidden on a desktop: the column is gone, the header grows a
  // ☰ that brings it back, and the page's name becomes the switcher the way
  // it is on a phone, so changing room does not mean opening the menu first.
  const leftMenuHidden = leftMenuIsHidden({
    preference: leftMenuHiddenPref,
    isMobile,
    nativeHeaderActive,
    hasContentAccess,
    tourRunning: tutorialDemoActive,
  });
  const showWebHomeMenu = (isMobile || leftMenuHidden) && !nativeHeaderActive && hasContentAccess && !shareIsOnePlace;
  // The phone's web heading is drawn at the native bar's large-title size.
  // On a room or group page the path (home, group) goes small on the line
  // above and only the page's own name is large; the separator before that
  // name is then a line break, not a slash.
  const largeHeading = isMobile && !nativeHeaderActive;
  const crumbsClass = largeHeading
    // The path line's box is native's eyebrow: a 18pt frame at y=2, with the
    // big name's 41pt line starting at 23.5 (NativeHeaderBar.swift — `eyebrow`
    // = WebHostingLayout.eyebrowHeight, `titleY` = eyebrow + (52 - 41) / 2).
    // `leading-5` + `mb-0.5` came to 27.5, so the name sat 4px low against the
    // native build. Literal px, not rem: native's figures are absolute, so they
    // must not drift with the root font size.
    ? 'block text-[15px] leading-[18px] pt-[2px] tracking-normal opacity-80 mb-[3.5px] truncate'
    : 'contents';
  const crumbNameClass = largeHeading ? 'block truncate' : '';
  const renderNavItems = (items: NavItem[]): React.ReactNode => items.map((item) => {
    const Icon = item.icon;
    if (item.children && item.children.length > 0) {
      // A submenu opens beside its parent, and on a phone there is no room
      // beside a 300px menu on either side: it landed off the screen. So a
      // group is flattened into the list there — the group itself as a row
      // (its first child is "All of <group>", the same target), then its
      // members indented beneath it. What iOS does with a submenu, in effect:
      // shows it in place.
      if (isMobile) {
        // `children` is typed through the wire shape's intersection, which
        // loses `icon`; every child here was built as a NavItem.
        const children = item.children as NavItem[];
        const self = children.find((c) => c.id === item.id) ?? children[0];
        const members = children.filter((c) => c !== self);
        return (
          <React.Fragment key={item.id}>
            <DropdownMenuItem onClick={() => handleNativeNavigate(self.id)}>
              {Icon && <Icon className="h-4 w-4 mr-2" />}
              <span className="truncate">{item.label}</span>
              {self.selected && <Check className="ml-auto h-4 w-4" />}
            </DropdownMenuItem>
            {members.map((member) => {
              const MemberIcon = member.icon;
              return (
                <DropdownMenuItem key={member.id} className="pl-8" onClick={() => handleNativeNavigate(member.id)}>
                  {MemberIcon && <MemberIcon className="h-4 w-4 mr-2 opacity-70" />}
                  <span className="truncate">{member.label}</span>
                  {member.selected && <Check className="ml-auto h-4 w-4" />}
                </DropdownMenuItem>
              );
            })}
          </React.Fragment>
        );
      }
      return (
        <DropdownMenuSub key={item.id}>
          <DropdownMenuSubTrigger>
            {Icon && <Icon className="h-4 w-4 mr-2" />}
            {item.label}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>{renderNavItems(item.children)}</DropdownMenuSubContent>
        </DropdownMenuSub>
      );
    }
    return (
      <DropdownMenuItem key={item.id} onClick={() => handleNativeNavigate(item.id)}>
        {Icon && <Icon className="h-4 w-4 mr-2" />}
        <span className="truncate">{item.label}</span>
        {item.selected && <Check className="ml-auto h-4 w-4" />}
      </DropdownMenuItem>
    );
  });
  // The connection dot sits beside the home name in the heading, after the
  // chevron — the same spot the iOS native bar draws its own. Only on the
  // whole-home heading; a breadcrumb has enough in it already.
  const headingStatusDot = (
    <span className="ml-2 inline-flex items-center align-middle">
      {/* A link holder has no connection to Homecast of their own: the dot
          reports the share's socket instead. */}
      {isShare ? <ShareStatusDot inkIsLight={headerInkLight} /> : (
      <StatusBadge variant="inline" inkIsLight={headerInkLight} haloStrong={headerHaloStrong} hasCloudRelayHome={accountHasCloudRelayHome} homeName={statusHomeName} homeId={statusHomeId} onOpenReliability={statusHomeId ? () => { setSettingsInitialHome({ homeId: statusHomeId }); setSettingsInitialTab('homes'); setSettingsOpen(true); } : undefined} onOpenRelaySettings={!isCommunity && isRelayCapable() ? () => { setSettingsInitialTab('self-hosted-relay'); setSettingsOpen(true); } : undefined} />
      )}
    </span>
  );
  // Between crumbs: a slash on the desktop line, a small chevron on the
  // phone's path line ("George Street › Bedrooms"). Nothing after the last
  // crumb on a phone — the page's own name is on the line below.
  const crumbSeparator = (last: boolean): React.ReactNode => {
    if (largeHeading) return last ? null : <ChevronRight className="inline h-3.5 w-3.5 mx-1 opacity-50 align-[-2px]" />;
    return <span className="mx-2 opacity-40">/</span>;
  };
  // The switcher's rows — homes, then this home's rooms, groups and
  // collections — shared by the home name, the room name and the bar's
  // collapsed title on a phone, so all three open the same thing.
  const renderSwitcherItems = (): React.ReactNode => (
    <>
      {nativeHomes.length > 1 && (
        <>
          {/* The homes, as the iOS app's menu lays them out: the first three
              side by side — an icon over a name, the current one filled — and
              any more as ordinary rows straight after. In a menu that is not
              the native style the wrapper is just a box and these are rows. */}
          <div data-menu-row="" role="group" aria-label="Homes">
            {nativeHomes.slice(0, HOMES_PER_MENU_ROW).map((home) => {
              const current = home.id === statusHomeId;
              return (
                <DropdownMenuItem key={home.id} data-current={current ? '' : undefined} aria-current={current || undefined} onClick={() => handleSelectHome(home.id)}>
                  {current ? <HouseFilled className="h-4 w-4 mr-2" /> : <House className="h-4 w-4 mr-2" />}
                  <span className="truncate">{home.name}</span>
                  {current && <Check className="ml-auto h-4 w-4" />}
                </DropdownMenuItem>
              );
            })}
          </div>
          {nativeHomes.slice(HOMES_PER_MENU_ROW).map((home) => (
            <DropdownMenuItem key={home.id} onClick={() => handleSelectHome(home.id)}>
              <House className="h-4 w-4 mr-2" />
              <span className="truncate">{home.name}</span>
              {home.id === statusHomeId && <Check className="ml-auto h-4 w-4" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
        </>
      )}
      {nativeNavigation.map((section, i) => (
        <React.Fragment key={section.id}>
          {i > 0 && <DropdownMenuSeparator />}
          {section.title && <DropdownMenuLabel className="text-xs text-muted-foreground">{section.title}</DropdownMenuLabel>}
          {renderNavItems(section.items)}
        </React.Fragment>
      ))}
    </>
  );
  // The disc chevron the heading and the native bar draw after a name.
  const discChevron = (
    <span className={`inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full transition-colors ${isDarkBackground ? 'bg-white/20 group-data-[state=open]/title:bg-white/35' : 'bg-black/10 group-data-[state=open]/title:bg-black/20'}`}>
      <ChevronDown className="h-3 w-3" strokeWidth={3} />
    </span>
  );
  // The bar's collapsed title on a phone: the page's name and the switcher,
  // shown once the big heading has scrolled under the bar.
  // The same pair the native bar carries: the page's name with the chevron,
  // and on a room, group or collection page the home's name small beneath.
  const compactPageName = automationsView ? 'Automations' : (statusAreaName || (selectedCollectionId ? (selectedCollection?.name ?? '') : (statusHomeName ?? '')));
  const compactHomeName = compactPageName && statusHomeName && compactPageName !== statusHomeName ? statusHomeName : null;
  const compactTitle = largeHeading && hasContentAccess && compactPageName ? (
    <div className={`transition-opacity duration-base ${headingHidden ? 'opacity-100' : 'opacity-0 pointer-events-none'}`} aria-hidden={!headingHidden}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild plain>
          <button type="button" data-menu-source="" className={`group/title flex max-w-full flex-col items-center justify-center rounded-full px-3.5 ${compactHomeName ? 'py-1' : 'h-[max(2.5rem,40px)]'} leading-tight ${headerGlassClass(headerInkLight)}`}>
            <span className="flex max-w-full items-center gap-1.5 text-[15px] font-semibold">
              <span className="truncate">{compactPageName}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0" strokeWidth={3} />
            </span>
            {compactHomeName && <span className="block max-w-full truncate text-[11px] font-medium opacity-70">{compactHomeName}</span>}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent native cover="text" align="center">
          {renderSwitcherItems()}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  ) : null;
  // A room's or a room group's name on a share link: the switcher on a phone,
  // plain words on a desktop. What a signed-in dashboard lists under it —
  // share, hide, wallpaper — is the owner's to do.
  const sharePageTitle = (name: string): React.ReactNode => largeHeading ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild plain>
        <button type="button" className="group/title inline-flex items-center gap-2.5 max-w-full rounded-full px-3 -mx-3 py-1 -my-1">
          <span className="truncate">{name}</span>
          {discChevron}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent native cover="text" className="[--mn-cover-inset:0.25rem]" align="start" alignOffset={15}>
        {renderSwitcherItems()}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : <span className={crumbNameClass}>{name}</span>;
  const renderHomeTitle = (name: string, className?: string, onPlainClick?: () => void): React.ReactNode => {
    const isHeading = !className && !onPlainClick && !(nativeHeaderActive && isMobile);
    // On a phone a crumb is a plain link back: the switcher lives on the
    // page's own name below, not on both.
    //
    // No chevron on it. This first carried one, and the report it came from
    // said plainly that it was not what the native bar draws
    // (parob/homecast-cloud#157): UIKit puts the back button in the top bar
    // and leaves the path line as text. The chevron moved there — see
    // `headerBackButton` — and this went back to what it was.
    if (!showWebHomeMenu || (className && largeHeading)) {
      if (onPlainClick) return <button type="button" data-expanded-overlay-dismiss className={className} onClick={onPlainClick}>{name}</button>;
      return <>{name}{isHeading && headingStatusDot}</>;
    }
    // As a heading the chevron is the native bar's: a small filled disc after
    // the name, brighter while the menu is up. In a breadcrumb it is just a
    // glyph. `plain` keeps the shared trigger from painting a white slab
    // behind the words when the menu opens.
    const asHeading = !className;
    return (
      <><DropdownMenu>
        <DropdownMenuTrigger asChild plain>
          {/* As a heading, a pill: the menu's scrim is cut out around its
              trigger in the trigger's own shape, and a square box around
              the words left a hard-edged rectangle of undimmed page. The
              negative margins keep the text where it was. */}
          <button type="button" data-expanded-overlay-dismiss data-tour="home-selector" className={`group/title inline-flex items-center rounded-full ${asHeading ? 'gap-2.5 max-w-full px-3 -mx-3 py-1 -my-1' : 'gap-1.5 px-2 -mx-2 py-0.5 -my-0.5'} ${className ?? ''}`}>
            <span className="truncate">{name}</span>
            {asHeading ? discChevron : (
              <ChevronDown className="h-4 w-4 shrink-0" />
            )}
          </button>
        </DropdownMenuTrigger>
        {/* The pill's negative margin pulls the trigger's box past the text;
            the menu lines up with the words, not the box. */}
        <DropdownMenuContent data-tour="home-navigation-menu" native cover={asHeading ? 'text' : false} className="[--mn-cover-inset:0.25rem]" align="start" alignOffset={asHeading ? 15 : 10}>
          {renderSwitcherItems()}
        </DropdownMenuContent>
      </DropdownMenu>{isHeading && headingStatusDot}</>
    );
  };

  // The native pull-to-refresh (parob/homecast-cloud#120). The web's own
  // pull is off under the bar — the document scrolls there, not its inner
  // container — so UIKit's refresh control on the web view's scroll view
  // takes over, and a deep pull means what a 500px pull meant here: the
  // hard-reload countdown. Done is reported at once either way; `refreshAll`
  // shows its own loading state and the countdown is its own screen.
  const handleNativeRefresh = (kind: NativeHeaderRefreshKind) => {
    if (kind === 'hard') startHardReloadCountdown();
    else refreshAll();
    publishRefreshDone();
  };

  const handleNativeNavigate = (itemId: string) => {
    const [kind, rest] = [itemId.slice(0, itemId.indexOf(':') === -1 ? itemId.length : itemId.indexOf(':')), itemId.slice(itemId.indexOf(':') + 1)];
    switch (kind) {
      case 'home':
        if (selectedHomeId) handleSelectHome(selectedHomeId);
        break;
      case 'automations':
        openAutomations();
        break;
      case 'room':
        if (selectedCollectionId && selectedHomeId) handleSelectHome(selectedHomeId);
        handleSelectRoom(rest);
        break;
      case 'roomgroup':
        if (selectedCollectionId && selectedHomeId) handleSelectHome(selectedHomeId);
        handleSelectRoomGroup(rest);
        break;
      case 'collection': {
        const collection = allCollections.find((c) => c.id === rest);
        if (collection) handleSelectCollection(collection);
        break;
      }
      case 'collectiongroup': {
        const [collectionId, groupId] = rest.split('/');
        const collection = allCollections.find((c) => c.id === collectionId);
        if (collection) {
          handleSelectCollection(collection);
          handleSelectCollectionGroup(groupId);
        }
        break;
      }
      case 'menu':
        // Everything the drawer does that a menu cannot: the real web drawer.
        activateHeaderControl('menu');
        break;
    }
  };

  const renderOverflowItem = (item: OverflowItem) => (
    <DropdownMenuItem key={item.id} data-tour={item.tour} data-menu-item={item.id} onClick={item.onSelect} disabled={item.disabled} className={item.destructive ? 'text-destructive focus:text-destructive' : undefined}>
      <item.icon className={`h-4 w-4 mr-2 ${item.spin ? 'animate-spin' : ''}`} />
      {item.label}
    </DropdownMenuItem>
  );

  // Search and ⋯ share one glass capsule, as they do in the iOS native bar
  // (parob/homecast-cloud#120): the same two controls, the same shape, on
  // every platform.
  // iOS's back button, where iOS actually puts it: a bare chevron at the
  // LEADING edge of the top bar, opposite the search and ⋯ controls.
  //
  // This was first built as a chevron on the path line above the room's name,
  // and the report it came from said that is not the native look
  // (parob/homecast-cloud#157). It is not: `NativeHeaderBar.swift` sets
  // `backButtonDisplayMode = .minimal` on the pushed controller, which is a
  // chevron ALONE in the navigation bar — no title beside it — while the page
  // below keeps its own small path line as plain text. So the glyph belongs in
  // the bar and the crumb goes back to being a crumb.
  //
  // It wears the same glass capsule as its neighbours rather than sitting bare
  // on the wallpaper. UIKit can afford a bare glyph because its bar is opaque
  // chrome; this row is transparent over a photograph, which is the whole
  // reason `lib/header-chrome.ts` exists. Same 40px box and same classes as
  // the ☰ button that occupies this slot when the home menu is not on the
  // name, so the row keeps one vocabulary.
  //
  // Only where the web draws its own header and only off the home view: the
  // native bar draws its own back button, and a desktop has the breadcrumb.
  const headerBackButton = largeHeading && hasContentAccess && (!onWholeHome || automationsView) && selectedHomeId ? (
    // The same capsule the search and ⋯ controls sit in, with the same
    // control inside it: `headerGlassClass` on a `p-[2px]` box, and a
    // 36x40 `rounded-full` ghost button wearing `headerGlassControlClass`.
    // Asked for on review — it was built at 40x40 with the glass on the
    // button itself, copied from the ☰ trigger, which made it a slightly
    // taller circle than the capsule opposite it.
    <div className={`flex items-center p-[2px] transition-colors duration-300 ${headerGlassClass(headerInkLight)}`}>
      <Button
        data-testid="header-back"
        aria-label="Back"
        variant="ghost"
        size="icon"
        className={`h-[max(2.25rem,36px)] w-[max(2.5rem,40px)] rounded-full focus-visible:ring-0 focus-visible:ring-offset-0 transition-colors duration-300 ${headerGlassControlClass(headerInkLight)}`}
        onClick={() => handleSelectHome(selectedHomeId)}
      >
        <ChevronLeft className="h-5 w-5" />
      </Button>
    </div>
  ) : null;

  // On a share link the capsule says so instead: a link holder has no
  // account to search or to open settings for.
  const headerRightMenu = isShare ? <ShareHeaderLabel inkIsLight={headerInkLight} /> : (
    <div data-menu-source="" className={`flex items-center p-[2px] transition-colors duration-300 ${agentAttached ? `relative isolate rounded-full ${headerInkLight ? 'text-white' : 'text-neutral-900'}` : headerGlassClass(headerInkLight)}`}>
    {/* With Agent's window attached, the capsule's glass moves onto a layer of
        its own behind the buttons, with a slot cut out of it over the Agent
        button. The window's tab shows through the slot from underneath — so
        the button is made of the window's glass and nothing else, not that
        glass laid over the capsule's. Only the glass is cut; the buttons and
        their marks are not on this layer. */}
    {agentAttached && (
      <span
        aria-hidden
        className={`agent-capsule-glass ${headerGlassClass(headerInkLight)}`}
        style={agentTabBox ? ({ '--agent-slot-l': `${agentTabBox.slotLeft}px`, '--agent-slot-r': `${agentTabBox.slotLeft + agentTabBox.width}px`, '--agent-slot-t': `${agentTabBox.slotTop}px` } as React.CSSProperties) : undefined}
      />
    )}
    {hasContentAccess && (
    <Button data-native-header="search" variant="ghost" size="icon" className={`h-[max(2.25rem,36px)] w-[max(2.5rem,40px)] rounded-full focus-visible:ring-0 focus-visible:ring-offset-0 transition-colors duration-300 ${headerGlassControlClass(headerInkLight)}`} disabled={isConnectingOverlay} onClick={() => { searchInitialKeyRef.current = ''; setSearchOpen(true); }}>
      <Search className="h-5 w-5" />
    </Button>
    )}
    {agentAvailable && hasContentAccess && (
    /* Its corners are the tab's, not the capsule's pill: hovered or pressed,
       its highlight is the shape the tab's top will be, so the click that
       opens Agent does not swap one rounding for another. And once it is the
       tab it changes at once — the highlight used to fade out over 300ms as a
       pill sitting inside the tab that had just been drawn round it. */
    <Button ref={agentButtonRef} data-native-header="agent" variant="ghost" size="icon" aria-label="Agent" aria-pressed={agentOpen} className={`h-[max(2.25rem,36px)] w-[max(2.5rem,40px)] rounded-[var(--agent-tab-radius)] focus-visible:ring-0 focus-visible:ring-offset-0 ${agentAttached ? `transition-none !bg-transparent ${isDarkBackground ? 'text-[#8ab8ff]' : 'text-primary'}` : `transition-colors duration-300 ${agentOpen ? 'bg-primary text-primary-foreground hover:bg-primary/90' : headerGlassControlClass(headerInkLight)}`}`} disabled={isConnectingOverlay} onClick={() => (agentOpen ? setAgentOpen(false) : openAgent())}>
      <AgentIcon className="h-5 w-5" />
    </Button>
    )}
    <DropdownMenu>
      <DropdownMenuTrigger asChild plain>
        <Button data-native-header="overflow" data-tour="header-menu" variant="ghost" size="icon" className={`relative h-[max(2.25rem,36px)] w-[max(2.5rem,40px)] rounded-full focus-visible:ring-0 focus-visible:ring-offset-0 transition-colors duration-300 ${headerGlassControlClass(headerInkLight)}`}>
          <MoreHorizontal className="h-5 w-5" />
        </Button>
      </DropdownMenuTrigger>
      {/* In the capsule's place, as the system menu opens: the capsule is
          the menu's first frame and is hidden while it is up. */}
      <DropdownMenuContent native cover align="end">
        {/* One card with hairline dividers between logical groups — what a
            native UIMenu looks like — rather than the titled section sitting
            in its own boxed, separately-tinted panel (parob/homecast-cloud#199).
            The title is just a header row inside the same card; a separator
            marks it off from whatever comes after, not a background colour. */}
        {overflowSections.map((section, index) => (
          <React.Fragment key={section.id}>
            {section.title ? (
              <>
                {/* Refresh is the last row of the titled section, as it is in
                    the iOS app's menu (`nativeMenu` above appends the same
                    item). It was a small button beside the title, which the
                    system menu has no place for. */}
                <DropdownMenuLabel className="truncate text-xs font-medium text-muted-foreground">{section.title}</DropdownMenuLabel>
                {[...section.items, refreshItem].map(renderOverflowItem)}
              </>
            ) : (
              <>
                {section.separator && <DropdownMenuSeparator />}
                {section.items.map(renderOverflowItem)}
              </>
            )}
            {section.title && index < overflowSections.length - 1 && <DropdownMenuSeparator />}
          </React.Fragment>
        ))}
        {hasStagingAccess && (() => {
          const appVer = appVersionLabel(window);
          const webVer = config.version !== 'dev' ? config.version : null;
          const srvVer = serverVersion && serverVersion !== 'dev' ? serverVersion : null;
          const lines: string[] = [];
          if (srvVer) {
            const status = !prodFetched ? '' : prodVersions.server ? (srvVer === prodVersions.server ? 'in sync' : `ahead (staging:${srvVer} prod:${prodVersions.server})`) : `unknown (staging:${srvVer})`;
            lines.push(`server: ${status || srvVer}`);
          }
          if (webVer) {
            const status = !prodFetched ? '' : prodVersions.web ? (webVer === prodVersions.web ? 'in sync' : `ahead (staging:${webVer} prod:${prodVersions.web})`) : `unknown (staging:${webVer})`;
            lines.push(`web: ${status || webVer}`);
          }
          if (appVer) lines.push(`app: ${appVer}`);
          if (lines.length === 0) return null;
          return (
            <>
              <DropdownMenuSeparator />
              <div className="px-2 py-1.5 text-[11px] text-muted-foreground/50 select-text selectable space-y-0.5">
                {lines.map((line, i) => <div key={i}>{line}</div>)}
              </div>
            </>
          );
        })()}
      </DropdownMenuContent>
    </DropdownMenu>
    </div>
  );

  return (
    <LayoutEditProvider value={layoutEditState}>
    <DeveloperModeProvider value={developerMode}>
    <PinnedTabsProvider value={pinnedTabsActions}>
    <VirtualAccessoryEditProvider value={virtualAccessoryActions}>
    <DealsProvider
      enabled={dealsEffectivelyEnabled}
      accessories={allAccessoriesData || []}
      onOpenPriceHistory={setPriceHistoryTarget}
    >
    <DashboardHistory
        onRecordingHomesChange={setRecordingHomeIds} homeId={selectedHomeId} homeIds={allHomeIds} onOpenHistory={setHistoryTarget} onOpenAnalytics={openAnalyticsScoped}>
    <BackgroundContext.Provider value={backgroundContextValue}>
        {/* Main container */}
        {/* Main container — at least the dynamic viewport tall, so the wallpaper
             extends behind iOS 26 Safari's bottom Liquid Glass bar. It was 120vh,
             which let a short page scroll a fifth of a screen into nothing.
             Native app uses fixed inset-0 (no Liquid Glass bars in WKWebView). */}
        {/* No bg-background under a wallpaper. This box is a viewport of opaque
            white spanning the whole document, so it is the surface a gap
            actually exposes when Safari moves the viewport — the backdrop and
            the wallpaper behind it already paint everything that should show.
            Without a wallpaper it still needs the theme colour. */}
        <div
          className={
            // Under the iOS native header the document itself scrolls (see
            // parob/homecast-cloud#120), so the shell must be in flow: a fixed
            // box pins the document at viewport height and UIKit never sees
            // a scroll.
            shellScrolls
              ? `fixed inset-0${hasBackground || isInMobileApp || isInMacApp ? '' : ' bg-background'}`
              : hasBackground ? 'relative' : 'relative bg-background'
          }
          // A phone browser's page starts 10px down, as a MARGIN. iOS 26
          // Safari decides what its status bar band shows by hit-testing a
          // point 8px inside the top of the viewport (WebKit's
          // LocalFrameView::fixedContainerEdges — a 4px inset, then 4px in)
          // and walking up to the first fixed or sticky ancestor; the gap
          // keeps this container's tree clear of that point at rest. Hacker
          // News has the gap by accident, from body's default 8px margin;
          // Tailwind's preflight zeroes ours. The sticky wallpaper sticks at
          // the same 10px (`--band-gap`) so the first scroll does not move
          // it, and its box reaches up past the gap regardless. Measured on
          // the iPhone 17 Pro simulator, 2026-09-18.
          style={isInMobileApp || isInMacApp || shellScrolls
            ? undefined
            : phoneBrowser
              ? { minHeight: '100dvh', marginTop: 'var(--band-gap)', '--band-gap': '10px' } as React.CSSProperties
              : { minHeight: '100dvh' }}
        >
          {/* The backdrop colour paints past the safe areas — a plain inset-0
              stops at them, leaving bars in landscape — while the container
              itself stays put so content clears the notch. Rendered in the
              browser too: Safari's app banner and its dynamic toolbars move the
              viewport just as much as a notch does, and a missing backdrop
              there is what showed as white above and below the wallpaper.
              Matches MainLayout: over a dark wallpaper the backdrop has to be
              black, not the theme's white. */}
          {/* Keep the native wallpaper's size and crop. Safari uses a sticky
              wrapper so scrolling stays compositor-driven; the separate edge
              scrims blend into the canvas where its own bars obscure the page.
              Extra wallpaper height cannot paint into those bars and only
              changes the cover crop. No negative z-index: content follows the
              wallpaper in document order and overlays have their own layers. */}
          {phoneBrowser ? (
            <div
              aria-hidden
              className="sticky-wallpaper"
              style={{
                '--band-reach-top': '160px',
                '--band-reach-bottom': '120px',
                // Both fades belong to the wallpaper, behind scrolling cards.
                '--top-scrim-run': '70px',
              } as React.CSSProperties}
            >
              {/* The backdrop under the image, in the canvas colour rather
                  than black: it is what shows until the image has decoded,
                  and what an overlay's flat bands read (see EdgeSampleSlivers
                  — black here gave a black bar under the URL bar whenever a
                  menu was open). */}
              <div
                className="sticky-full-screen pointer-events-none"
                style={{ background: 'var(--canvas-tint, #000)' }}
              />
              <BackgroundImage
                placement="sticky"
                settings={activeBackground}
                entityId={selectedCollectionGroupId || selectedCollectionId || selectedRoomId || selectedHomeId || undefined}
                autoBackgroundsEnabled={autoBackgrounds}
                onVisibleImageChange={setWallpaperImage}
                onLuminanceChange={setBgImageLuminance}
                onHeaderLuminanceChange={setBgHeaderLuminance}
                onTopColorChange={setBgImageTopColor}
              />
              {/* The wallpaper meets the canvas colour at both of its edges —
                  see index.css. What iOS 26 Safari shows through its bars is
                  the document behind this layer (the tiles over the canvas),
                  and the canvas past the page's ends, so every band is this
                  one colour: the scrims are what let the wallpaper arrive at
                  it softly rather than being cut by it. */}
              {hasBackground && <>
                <div className="sticky-top-scrim" />
                <div className="sticky-bottom-scrim" />
              </>}
            </div>
          ) : (
            <>
              <div
                aria-hidden
                className={cn(
                  "fixed-full-screen pointer-events-none -z-10",
                  hasBackground && isDarkBackground ? "bg-black" : "bg-background",
                )}
              />
              <BackgroundImage
                settings={activeBackground}
                entityId={selectedCollectionGroupId || selectedCollectionId || selectedRoomId || selectedHomeId || undefined}
                autoBackgroundsEnabled={autoBackgrounds}
                onVisibleImageChange={setWallpaperImage}
                onLuminanceChange={setBgImageLuminance}
                onHeaderLuminanceChange={setBgHeaderLuminance}
                onTopColorChange={setBgImageTopColor}
              />
            </>
          )}

          {/* Tiles used to be sliced flat at both physical screen edges, with
              the floating header buttons landing on top of whatever tile text
              happened to be under them. These two strips blur the band the
              chrome floats over, so content goes out of focus on its way off
              screen instead.

              Native mobile shell only. That is the one place the page runs
              edge-to-edge under the status bar and the home indicator — in a
              browser Safari's own chrome occupies those bands, and on a desktop
              there is no bottom chrome at all, so a bottom strip would be
              blurring content for no reason. The Mac app is arguably the same
              argument as the top strip here; it is left out because nobody has
              asked for it, not because it would be wrong.

              Heights are `scrimTopHeight` / `scrimBottomHeight`, which are
              deliberately no longer the scroller's padding expressions — see
              the note where they are declared for what each one trades. */}
          {/* The iOS native header draws its own scroll-edge effect, so the
              page's top scrim would double it (parob/homecast-cloud#120).

              App shells only — never a phone browser. iOS 26 Safari keeps its
              bars OUTSIDE the viewport and paints the document into the bands
              behind their glass, the way it does for any page, but stops the
              moment a fixed element sits in its top few pixels: the bands
              turn into one flat sampled colour and the content is cut off at
              the viewport edge. These strips (and the sampling slivers they
              needed) were exactly that, so the page read as clipped between
              two flat bars. Without them the tiles and the title run under
              the status bar and the URL bar like every other site. The header
              is the other fixed thing at the top; see AppHeader for its
              10px offset. Measured on the iPhone 17 Pro simulator, 2026-09-17. */}
          {isInMobileApp && !nativeHeaderActive && (() => {
            // The bottom strip is for the app's tab bar and home indicator.
            // The status bar and home indicator are the page's own to fade
            // under, so nothing is painted solid (`--scroll-scrim-solid` 0).
            const topStyle = { '--scroll-scrim-size': `calc(${scrimTopHeight}px + var(--safe-area-top, 0px))`, '--scroll-scrim-solid': '0px' } as React.CSSProperties;
            const bottomStyle = { '--scroll-scrim-size': `calc(${scrimBottomHeight}px + var(--safe-area-bottom, 0px))`, '--scroll-scrim-solid': '0px' } as React.CSSProperties;
            return (
              <>
                <div aria-hidden className="scroll-scrim scroll-scrim-top z-[10000]" style={topStyle} />
                <div aria-hidden className="scroll-scrim scroll-scrim-bottom z-[10000]" style={bottomStyle} />
                {/* The tint wash, on its own plain layer — see .scroll-scrim-wash
                    for why it is not part of the blur strip. */}
                <div aria-hidden className="scroll-scrim-wash scroll-scrim-wash-top z-[10000]" style={topStyle} />
                <div aria-hidden className="scroll-scrim-wash scroll-scrim-wash-bottom z-[10000]" style={bottomStyle} />
              </>
            );
          })()}


      {/* One status bubble, in leftBadge.
          Local Mode used to live in rightMenu, immediately left of the search
          icon, because the "Guest" pill sits between the two slots and only
          that position was adjacent to search in every auth state. That was
          right for a lone badge and is moot for a merged one: this is now the
          single place the app speaks about reaching your home, so it belongs
          with the other status pills rather than beside an unrelated control.
          The constraint that rationale was really protecting still holds —
          Local Mode has to survive the states where search does not, and
          leftBadge is passed unconditionally, outside the hasContentAccess
          guard that gates the search button. */}
      <AppHeader nativeTitle={statusHomeName ?? undefined} nativeHeading={nativeHeading} nativeLargeTitle={isMobile} nativeShowMenu={isMobile && hasContentAccess} nativeShowAgent={agentAvailable && hasContentAccess} nativeHomes={nativeHomes} nativeCurrentHomeId={statusHomeId} onNativeSelectHome={handleSelectHome} nativeMenu={nativeMenu} onNativeMenuAction={handleNativeMenuAction} nativeAppearance={nativeAppearance} nativeNavigation={nativeNavigation} onNativeNavigate={handleNativeNavigate} onNativeRefresh={handleNativeRefresh} centerTitle={compactTitle} isInMacApp={isInMacApp} isInMobileApp={isInMobileApp} fullWidth={fullWidth} rightInset={agentColumnOpen && !agentAttached ? agentColumn : 0} rightMenu={headerRightMenu} leftBadge={<><StagingSyncLabel isDarkBackground={headerInkLight} /></>} isDarkBackground={isDarkBackground}>
          <div className="flex items-center gap-[max(0.75rem,12px)]">
            {headerBackButton}
            {/* Desktop, with the left menu hidden: the way back. A plain
                toggle, not a drawer — it puts the column back where it was. */}
            {leftMenuHidden && (
              <Button
                data-testid="left-menu-show"
                variant="ghost"
                size="icon"
                aria-label="Show menu"
                title="Show menu"
                onClick={() => setLeftMenuHidden(false)}
                className={`h-[max(2.5rem,40px)] w-[max(2.5rem,40px)] transition-colors duration-300 ${headerGlassClass(headerInkLight)} ${headerGlassControlClass(headerInkLight)}`}
              >
                <Menu className="h-5 w-5" />
              </Button>
            )}
            {/* Mobile menu button - hidden during onboarding (no content) */}
            {isMobile && hasContentAccess && (
              <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
                {/* No ☰ once the home name carries the menu; the drawer is
                    still there behind the edge swipe for what a menu cannot
                    do (reorder, hide, create). */}
                {!showWebHomeMenu && <SheetTrigger asChild>
                  {/* `data-native-header` is what a tap on the iOS native bar
                      clicks — see `native/native-header.ts`. Keeping the route
                      through the real trigger is what lets that preview exist
                      without lifting this Sheet into controlled state. */}
                  <Button data-native-header="menu" data-tour="sidebar-menu" variant="ghost" size="icon" className={`h-[max(2.5rem,40px)] w-[max(2.5rem,40px)] transition-colors duration-300 ${headerGlassClass(headerInkLight)} ${headerGlassControlClass(headerInkLight)}`}>
                    <Menu className="h-5 w-5" />
                  </Button>
                </SheetTrigger>}
                {/* The Mac app hides its title bar but the traffic lights still
                    sit there, so the drawer's contents have to clear the same
                    33px the header reserves. Inset the padding rather than the
                    panel — starting the panel itself at 33 leaves a lighter
                    band above it and the drawer reads as chopped off. */}
                <SheetContent
                  side="left"
                  className={`p-0 overflow-x-hidden border-none safe-area-top safe-area-bottom safe-area-left ${isDarkBackground ? 'material-regular-dark' : 'bg-background'}`}
                  style={{
                    width: mobileSidebarWidth,
                    ...(isInMacApp ? { paddingTop: 33 } : {}),
                  }}
                  aria-describedby={undefined}
                >
                  <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
                  <div
                    className="h-full flex flex-col overflow-hidden"
                    onClick={(e) => {
                      // Clicking empty space (not a home/room/link/button/interactive control) closes the menu
                      if (!(e.target as HTMLElement).closest('button, a, input, textarea, select, [role="button"], [role="menuitem"]')) {
                        setSidebarOpen(false);
                      }
                    }}
                  >
                    <div className="px-3 py-3 mt-3">
                      <div className="flex items-center gap-2">
                        <div className="flex items-center justify-center rounded-lg bg-primary" style={{ height: 32, width: 32 }}>
                          <HomecastMark className="text-primary-foreground" style={{ height: 16, width: 16 }} />
                        </div>
                        <div className="flex flex-col">
                          <span className={`font-semibold ${isDarkBackground ? 'text-white' : ''}`} style={{ fontSize: 16, lineHeight: 1.2 }}>Homecast</span>
                          {isCommunity && (
                            <span className={`text-[10px] font-medium ${isDarkBackground ? 'text-white/50' : 'text-muted-foreground'}`}>Community Edition</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div
                      className={`p-3 overflow-y-auto scrollbar-hidden scroll-clip-inner flex-1 ${isDarkBackground ? 'text-white' : ''}`}
                      style={{ '--scroll-clip-pad': '0.75rem' } as React.CSSProperties}
                    >
                    {/* Homes Section */}
                    <div className="mb-6" data-tour="sidebar-homes">
                      {homesLoading ? (
                        <SidebarRowsSkeleton rows={getCachedListLength('homes') ?? 2} tone="dark" />
                      ) : visibleHomes.length === 0 && pendingEnrollments.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-white/40">No homes yet</p>
                      ) : (
                        <DndContext
                          sensors={activeSensors}
                          collisionDetection={closestCenter}
                          onDragStart={handleHomeDragStart}
                          onDragEnd={handleHomeDragEnd}
                          onDragCancel={handleHomeDragCancel}
                        >
                          <SortableContext
                            items={visibleHomes.map(h => h.id)}
                            strategy={verticalListSortingStrategy}
                          >
                            <div className="space-y-1">
                              {visibleHomes.map((home, homeIdx) => (
                                  <SortableHomeItem
                                    touchMode={isTouchDevice}
                                    key={home.id}
                                    home={home}
                                    tourId={homeIdx === 0 ? 'sidebar-home-item' : undefined}
                                    isSelected={pendingHomeId === home.id}
                                    hasSelectedChild={(selectedRoomId !== null || selectedRoomGroupId !== null || automationsView) && pendingHomeId === home.id}
                                    hideAccessoryCounts={hideAccessoryCounts}
                                    onSelect={() => {
                                      // handleSelectHome already does all three cases: a
                                      // different home selects and expands, the current home
                                      // at its top level toggles the room list, and the
                                      // current home from inside a room falls through to the
                                      // select path — which is what the old mobile-only
                                      // branch here was hand-rolling.
                                      handleSelectHome(home.id);
                                      // A home with rooms is somewhere you tap on the way to
                                      // one of them, so the drawer stays put. Nothing to drill
                                      // into means this was the destination.
                                      if (home.roomCount === 0) setSidebarOpen(false);
                                    }}
                                    isHiddenUi={isHomeActuallyHidden(home.id)}
                                    onToggleVisibility={() => toggleVisibility('home', 'ui', home.id)}
                                    isLoading={isHomeSwitching && pendingHomeId === home.id}

                                    onShare={home.role === 'owner' || home.role === 'admin' || !home.role ? () => { setSidebarShareHome(home); setSidebarOpen(false); } : undefined}
                                    onBackgroundSettings={() => { setBackgroundSettingsTarget({ type: 'home', id: home.id, name: home.name }); setBackgroundSettingsOpen(true); setSidebarOpen(false); }}
                                    onCloudRelay={!isInMacApp && !isInMobileApp ? () => { setCloudRelayPrefilledHome(home.name); openSettingsTo('homes'); setSidebarOpen(false); } : undefined}
                                    onDismiss={home.role === 'owner' && !isHomeServed(home.id) ? async () => {
                                      try {
                                        await dismissHomeMutation({ variables: { homeId: home.id } });
                                        invalidateHomeKitCache('all');
                                        toast.success('Home removed');
                                      } catch { toast.error('Failed to remove home'); }
                                    } : undefined}
                                    pinTab={{ type: 'home', id: home.id, name: home.name }}
                                    isDarkBackground={isDarkBackground}
                                    dragDisabled={!!sidebarActiveId}
                                    disableContextMenu={isTouchDevice}
                                    editMode={isTouchDevice && editMode}
                                  >
                                  <AnimatedCollapse open={pendingHomeId === home.id && selectedHomeId === home.id && sidebarRoomsExpanded}>
                                    <div className="ml-2 pt-1 scroll-clip">
                                      {automationsOffered && (
                                      <SidebarPageRow
                                        icon={Zap}
                                        label="Automations"
                                        testId="sidebar-automations"
                                        isSelected={automationsView}
                                        onSelect={() => { openAutomations(); setSidebarOpen(false); }}
                                        isDarkBackground={isDarkBackground}
                                      />
                                      )}
                                      {roomsLoading ? (
                                        <SidebarRowsSkeleton rows={getCachedListLength(`rooms:${home.id}`) ?? 3} tone="dark" compact />
                                      ) : sidebarTree.length === 0 ? (
                                        <p className="px-3 py-1.5 text-xs text-white/40">No rooms in this home.</p>
                                      ) : (
                                        <DndContext
                                          sensors={activeSensors}
                                          collisionDetection={closestCenter}
                                          onDragStart={handleSidebarDragStart}
                                          onDragEnd={handleSidebarDragEnd}
                                          onDragCancel={handleSidebarDragCancel}
                                        >
                                          <div className="max-h-[300px] overflow-y-auto scrollbar-hidden scroll-clip-inner">
                                          <SortableContext
                                            items={sidebarSortableIds}
                                            strategy={verticalListSortingStrategy}
                                          >
                                            {sidebarTree.map((item) => {
                                              if (item.type === 'roomGroup') {
                                                const group = item.data as { id: string; entityId: string; name: string; roomIds: string[]; roomCount: number };
                                                const isExpanded = expandedRoomGroups.has(group.entityId);

                                                return (
                                                  <div key={item.id} className="mt-1 first:mt-0">
                                                    <SortableRoomGroupItem
                                                      id={item.id}
                                                      disableContextMenu={isTouchDevice}
                                                      group={group}
                                                      isExpanded={isExpanded}
                                                      isSelected={selectedRoomGroupId === group.entityId && selectedRoomId === null}
                                                      hasSelectedChild={selectedRoomId !== null && group.roomIds.includes(selectedRoomId)}
                                                      onSelect={() => {
                                                        // handleSelectRoomGroup collapses the group when it is
                                                        // already selected. Closing on that too made the one
                                                        // gesture meaning "show me less of this" end the browse,
                                                        // and hid the rooms on the way out. Only a group with no
                                                        // rooms is somewhere you were actually heading.
                                                        handleSelectRoomGroup(group.entityId);
                                                        if (group.roomIds.length === 0) setSidebarOpen(false);
                                                      }}
                                                      onEdit={() => {
                                                        setEditingRoomGroup({
                                                          groupId: group.entityId,
                                                          groupName: group.name,
                                                          roomIds: group.roomIds,
                                                          homeId: selectedHomeId!,
                                                        });
                                                        setSidebarOpen(false);
                                                      }}
                                                      onShare={canShare ? () => {
                                                        setSidebarShareRoomGroup({
                                                          groupId: group.entityId,
                                                          groupName: group.name,
                                                          homeId: selectedHomeId!,
                                                        });
                                                        setSidebarOpen(false);
                                                      } : undefined}
                                                      onDelete={() => {
                                                        setSidebarDeletingRoomGroup({
                                                          groupId: group.entityId,
                                                          groupName: group.name,
                                                        });
                                                        setSidebarOpen(false);
                                                      }}
                                                      onBackgroundSettings={() => { setBackgroundSettingsTarget({ type: 'roomGroup', id: group.entityId, name: group.name }); setBackgroundSettingsOpen(true); setSidebarOpen(false); }}
                                                      hideAccessoryCounts={hideAccessoryCounts}
                                                      isDarkBackground={isDarkBackground}
                                                      editMode={isTouchDevice && editMode}
                                                    >
                                                      {/* Rooms inside the group */}
                                                      <AnimatedCollapse open={isExpanded} disableTransition={!!sidebarActiveId}>
                                                        <div className="ml-4 pt-1 space-y-1">
                                                          {item.children.map((child) => {
                                                            const room = child.data as HomeKitRoom;
                                                            return (
                                                              <SortableGroupRoomItem
                                                                disableContextMenu={isTouchDevice}
                                                                key={child.id}
                                                                id={child.id}
                                                                room={room}
                                                                isSelected={selectedRoomId === room.id}
                                                                hideAccessoryCounts={hideAccessoryCounts}
                                                                editMode={isTouchDevice && editMode}
                                                                onSelect={() => {
                                                                  handleSelectRoom(room.id);
                                                                  setSidebarOpen(false);
                                                                }}
                                                                onBackgroundSettings={() => { setBackgroundSettingsTarget({ type: 'room', id: room.id, name: room.name }); setBackgroundSettingsOpen(true); setSidebarOpen(false); }}
                                                              />
                                                            );
                                                          })}
                                                        </div>
                                                      </AnimatedCollapse>
                                                    </SortableRoomGroupItem>
                                                  </div>
                                                );
                                              } else {
                                                // Root-level room
                                                const room = item.data as HomeKitRoom;
                                                // Disable pointer events if we're dragging inside a group
                                                const disablePointer = sidebarActiveId !== null && sidebarDragGroupContext !== null;
                                                return (
                                                  <div
                                                    key={item.id}
                                                    className="mt-1 first:mt-0"
                                                    style={{ pointerEvents: disablePointer ? 'none' : undefined }}
                                                  >
                                                    <SortableRoomItem
                                                      touchMode={isTouchDevice}
                                                      room={room}
                                                      homeId={home.id}
                                                      isSelected={selectedRoomId === room.id}
                                                      hideAccessoryCounts={hideAccessoryCounts}
                                                      onSelect={() => {
                                                        handleSelectRoom(room.id);
                                                        setSidebarOpen(false);
                                                      }}
                                                      isHiddenUi={selectedHomeId ? isRoomHiddenState(selectedHomeId, room.id, 'menu') : false}
                                                      onToggleVisibility={() => selectedHomeId && toggleRoomVisibility(selectedHomeId, room.id, ['menu'])}

                                                      onShare={selectedHomeId && canShare ? () => { setSidebarShareRoom({ room, homeId: selectedHomeId }); setSidebarOpen(false); } : undefined}
                                                      onBackgroundSettings={() => { setBackgroundSettingsTarget({ type: 'room', id: room.id, name: room.name }); setBackgroundSettingsOpen(true); setSidebarOpen(false); }}
                                                      pinTab={selectedHomeId ? { type: 'room', id: room.id, name: room.name, homeId: selectedHomeId } : undefined}
                                                      isDarkBackground={isDarkBackground}
                                                      disableContextMenu={isTouchDevice}
                                                      editMode={isTouchDevice && editMode}
                                                    />
                                                  </div>
                                                );
                                              }
                                            })}
                                          </SortableContext>
                                          </div>
                                        </DndContext>
                                      )}
                                    </div>
                                  </AnimatedCollapse>
                                  </SortableHomeItem>
                              ))}
                              {/* Pending cloud enrollments */}
                              {pendingEnrollments.map((enrollment) => (
                                <button
                                  key={enrollment.id}
                                  className={`flex items-center gap-2 w-full rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                                    selectedEnrollmentId === enrollment.id
                                      ? 'bg-primary text-primary-foreground'
                                      : isDarkBackground ? 'text-white hover:bg-white/10' : 'hover:bg-muted'
                                  }`}
                                  onClick={() => { setSelectedEnrollmentId(enrollment.id); setSelectedHomeId(null); setSelectedCollection(null); setSelectedCollectionId(null); updateUrlParams({ collection: null, home: null, room: null, roomGroup: null, enrollment: enrollment.id }); setSidebarOpen(false); }}
                                >
                                  <House className="h-4 w-4" />
                                  <span className="flex-1 truncate">{enrollment.homeName}</span>
                                  <Cloud className={`h-3 w-3 ${selectedEnrollmentId === enrollment.id ? 'text-primary-foreground/60' : isDarkBackground ? 'text-white/50' : 'text-muted-foreground'}`} />
                                  <Badge variant="secondary" className={`text-[9px] px-1 py-0 shrink-0 ${selectedEnrollmentId === enrollment.id ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-yellow-500/20 text-yellow-700 dark:text-yellow-400'}`}>
                                    {enrollment.status === 'pending' ? 'Setting up' : enrollment.status === 'invite_sent' ? 'Invite sent' : enrollment.status === 'needs_home_id' ? 'Action needed' : enrollment.status === 'awaiting_relay' ? 'Awaiting relay' : enrollment.status}
                                  </Badge>
                                </button>
                              ))}
                            </div>
                          </SortableContext>
                        </DndContext>
                      )}
                    </div>

                    {/* Collections Section */}
                    <div data-tour="sidebar-collections">
                    <CollectionList
                      showWhenEmpty={tutorialDemoActive}
                      selectedId={selectedCollectionId}
                      onSelect={(collection) => {
                        // The id guard here existed to keep handleSelectCollection off
                        // its toggle branch, because toggling and closing together just
                        // hid the groups. Now that a collection with groups does not
                        // close, re-tapping can collapse it like everything else.
                        handleSelectCollection(collection);
                        const groups = collection ? parseCollectionPayload(collection.payload).groups : [];
                        if (groups.length === 0) setSidebarOpen(false);
                      }}
                      onLoadFromUrl={(collection) => setSelectedCollection(collection)}


                      onRefetchReady={(refetch) => { refetchCollectionsRef.current = refetch; }}
                      onLoadingChange={setCollectionsLoading}
                      groups={collectionPayload.groups}
                      selectedGroupId={selectedCollectionGroupId}
                      onGroupSelect={(groupId) => { handleSelectCollectionGroup(groupId); setSidebarOpen(false); }}
                      groupItemCounts={collectionGroupItemCounts}
                      hideAccessoryCounts={hideAccessoryCounts}
                      groupsExpanded={sidebarGroupsExpanded}
                      onShare={(collection) => { setSidebarShareCollection(collection); setSidebarOpen(false); }}
                      onSelectAccessories={() => { setCollectionAddItemsOpen(true); setSidebarOpen(false); }}
                      onCreateGroup={() => { setCollectionAddingGroup(true); setSidebarOpen(false); }}
                      onRename={(collection) => { setSidebarRenamingCollection(collection); setSidebarOpen(false); }}
                      onDelete={(collection) => { setSidebarDeletingCollection(collection); setSidebarOpen(false); }}
                      onBackgroundSettings={(collection) => {
                        setBackgroundSettingsTarget({ type: 'collection', id: collection.id, name: collection.name });
                        setBackgroundSettingsOpen(true);
                        setSidebarOpen(false);
                      }}
                      pinTabFor={(collection) => ({ type: 'collection', id: collection.id, name: collection.name })}
                      isDarkBackground={isDarkBackground}
                      touchMode={isTouchDevice}
                      disableContextMenu={isTouchDevice}
                      editMode={isTouchDevice && editMode}
                      groupsContent={collectionPayload.groups.length > 0 ? (
                        <DndContext
                          sensors={activeSensors}
                          collisionDetection={closestCenter}
                          onDragStart={beginLift}
                          onDragEnd={handleCollectionGroupDragEnd}
                          onDragCancel={endLift}
                        >
                          <SortableContext
                            items={collectionPayload.groups.map(g => g.id)}
                            strategy={verticalListSortingStrategy}
                          >
                            {collectionPayload.groups.map((group) => (
                              <SortableGroupItem
                                key={group.id}
                                group={group}
                                isSelected={selectedCollectionGroupId === group.id}
                                onSelect={() => { handleSelectCollectionGroup(group.id); setSidebarOpen(false); }}
                                accessoryCount={collectionGroupItemCounts[group.id] || 0}
                                hideAccessoryCounts={hideAccessoryCounts}
                                onShare={selectedCollection ? () => { setSidebarShareGroup({ collectionId: selectedCollection.id, groupId: group.id, groupName: group.name }); setSidebarOpen(false); } : undefined}
                                onSelectAccessories={() => { handleSelectCollectionGroup(group.id); setCollectionAddItemsOpen(true); setSidebarOpen(false); }}
                                onRename={() => { setSidebarRenamingGroup({ id: group.id, name: group.name }); setSidebarOpen(false); }}
                                onDelete={() => { setSidebarDeletingGroupId(group.id); setSidebarOpen(false); }}
                                onBackgroundSettings={() => {
                                  setBackgroundSettingsTarget({ type: 'collectionGroup', id: group.id, name: group.name, parentId: selectedCollection?.id });
                                  setBackgroundSettingsOpen(true);
                                  setSidebarOpen(false);
                                }}
                                pinTab={selectedCollection ? { type: 'collectionGroup', id: group.id, name: group.name, collectionId: selectedCollection.id } : undefined}
                                isDarkBackground={isDarkBackground}
                                disableContextMenu={isTouchDevice}
                                editMode={isTouchDevice && editMode}
                              />
                            ))}
                          </SortableContext>
                        </DndContext>
                      ) : undefined}
                    />
                    </div>
                    </div>
                  </div>
                </SheetContent>
              </Sheet>
            )}
            <div className={`flex items-center justify-center rounded-lg md:hidden transition-colors duration-300 bg-primary ${isTouchDevice && editMode || (isMobile && hasContentAccess) ? 'hidden' : ''}`} style={{ height: 40, width: 40 }}>
              <HomecastMark className="transition-colors duration-300 text-primary-foreground" style={{ height: 20, width: 20 }} />
            </div>
            <span className={`font-semibold hidden sm:inline md:hidden transition-colors duration-300 ${isDarkBackground ? 'text-white' : ''} ${isTouchDevice && editMode || (isMobile && hasContentAccess) ? '!hidden' : ''}`} style={{ fontSize: 18 }}>Homecast</span>
          </div>
          {/* Center spacer */}
          <div className={`flex-1 ${isInMacApp ? 'window-no-drag' : ''}`} />
          <div className={`flex items-center gap-1 md:gap-1.5 ${isInMacApp ? 'window-no-drag' : ''}`}>
            {/* Settings Dialog.
                settingsInitialTab is cleared on close, not just the URL param: it
                seeds both the desktop tab and the mobile section, so a stale value
                reopens Settings on whatever the last deep link asked for when the
                header menu meant to open the index. */}
            <SettingsDialog
              agentAvailable={agentAvailable}
              open={settingsOpen}
              onOpenChange={(open) => { setSettingsOpen(open); if (!open) { setCloudCheckoutJustCompleted(false); setSettingsInitialTab(undefined); setSettingsInitialHome(null); updateUrlParams({ settings: null }); } }}
              initialTab={settingsInitialTab}
              initialHomeId={settingsInitialHome?.homeId ?? null}
              accountType={accountType}
              usedAccessorySlots={usedAccessorySlots}
              accessoryLimit={accessoryLimit}
              userEmail={user?.email}
              isInMacApp={isInMacApp}
              isInMobileApp={isInMobileApp}
              pricing={pricing}
              handleUpgrade={handleUpgrade}
              handleUpgradeForCloudRelay={handleUpgradeForCloudRelay}
              handleManageSubscription={handleManageSubscription}
              billingBusy={billingBusy}
              subscriptionSource={accountData?.account?.subscriptionSource ?? null}
              hasSubscription={hasSubscription}
              cloudSignupsAvailable={cloudSignupsAvailable}
              isRelayCapable={isRelayCapable}
              setAccessorySelectionOpen={setAccessorySelectionOpen}
              showSmartDeals={showSmartDeals}
              settingsData={settingsData}
              saveSettings={saveSettings}
              hideInfoDevices={hideInfoDevices}
              toggleHideInfoDevices={toggleHideInfoDevices}
              hideAccessoryCounts={hideAccessoryCounts}
              toggleHideAccessoryCounts={toggleHideAccessoryCounts}
              groupByRoom={groupByRoom}
              toggleGroupByRoom={toggleGroupByRoom}
              showHomeStatus={showHomeStatus}
              toggleShowHomeStatus={toggleShowHomeStatus}
              layoutMode={layoutMode}
              changeLayoutMode={changeLayoutMode}
              fullWidth={fullWidth}
              toggleFullWidth={toggleFullWidth}
              compactMode={compactMode}
              toggleCompactMode={toggleCompactMode}
              tabBarMode={tabBarMode}
              changeTabBarMode={changeTabBarMode}
              fontSize={fontSize}
              changeFontSize={changeFontSize}
              iconStyle={iconStyle}
              changeIconStyle={changeIconStyle}
              autoBackgrounds={autoBackgrounds}
              toggleAutoBackgrounds={toggleAutoBackgrounds}
              settingSaveError={settingSaveError}
              developerMode={developerMode}
              toggleDeveloperMode={toggleDeveloperMode}
              sendActivityLogs={sendActivityLogs}
              toggleSendActivityLogs={toggleSendActivityLogs}
              logout={logout}
              resetAndUninstall={resetAndUninstall}
              serverVersion={serverVersion}
              homes={homes}
              copyToClipboard={copyToClipboard}
              cloudRelayPrefilledHome={cloudRelayPrefilledHome}
              autoOpenEnroll={cloudCheckoutJustCompleted}
              launchAtLogin={launchAtLogin}
              setLaunchAtLogin={setLaunchAtLogin}
              launchAtLoginSupported={launchAtLoginSupported}
              onReplaySetup={() => {
                setSettingsOpen(false);
                setTimeout(() => setShowOnboarding(true), 300);
              }}
              onReplayTutorial={() => {
                setSettingsOpen(false);
                tutorialDismissedRef.current = false;
                setTimeout(() => setShowTutorial(true), 300);
              }}
            />
          </div>
      </AppHeader>

      {/* Edit Layout's toolbar. A solid full-width bar that covers the app header
          rather than floating over it: while editing, none of the header's normal
          controls apply, and leaving them visible but inert invited taps that did
          nothing. There is no burger either: homes and rooms are in the home
          name's own menu now, and the drawer is still an edge swipe away.

          There is no Show hidden control: editing always reveals hidden things,
          sorted to the end of the grid. You cannot bring back what you cannot
          see, and a toggle for it was one more thing to misread. Nor is there a
          legend — the buttons say "Hide" and "Pin" in words, so there is nothing
          left to explain. */}
      {/* Mounted whenever this device can enter the mode, and slid out of view
          when it is not in it — rather than mounted and unmounted, which is what
          made it appear and vanish in a single frame. It can only animate out if
          it is still there to animate.
          Costs no layout either way: the page's `paddingTop` reserves the bar's
          height unconditionally, so nothing reflows as it comes and goes. */}
      {isTouchDevice && (
        <div
          // The same glass the tab bar and the header bubbles use, rather than a
          // flat panel — it sits directly over the widgets and looked like a
          // different kind of surface pasted on top of them.
          // A phone browser's bar sits where its header does — 10px down, a
          // 40px row — so Done stays on the header's centre-line, where the
          // toasts are centred. It is a cover while it is up, so the bands go
          // flat regardless; this is about the geometry matching. PARKED, it
          // has to clear Safari's top ~8px too: translated up by its own
          // height alone it sat at -30..+10 and the bands were flat on every
          // page (see AppHeader for the rule), so it parks 12px further up.
          className={`fixed ${phoneBrowser ? 'top-[10px]' : 'top-0'} left-0 right-0 z-[10002] safe-area-top safe-area-x transition-[transform,opacity] duration-base ease-standard ${
            editMode ? 'translate-y-0 opacity-100' : `${phoneBrowser ? 'translate-y-[calc(-100%-12px)]' : '-translate-y-full'} opacity-0 pointer-events-none`
          } ${isDarkBackground ? 'material-regular-dark text-white' : 'material-regular'}`}
          // Out of the tree for anyone not looking at it, and unreachable by
          // pointer or keyboard — it is off-screen but still rendered, and an
          // off-screen Done button is still a tab stop without `inert`.
          //
          // Spread rather than written as a prop: React 18's typings have no
          // `inert`, and it is an attribute rather than a boolean DOM property.
          aria-hidden={!editMode}
          {...(editMode ? {} : INERT)}
          data-testid="edit-layout-bar"
          // Under the iOS native bar this toolbar is drawn beneath it, so the
          // native ⋯ menu and title selector would sit over Done and stay
          // live. Declaring the toolbar a cover hides the bar for the duration,
          // the way an open sheet does — see `NATIVE_HEADER_COVER_SELECTOR`.
          {...{ [NATIVE_HEADER_COVER_ATTR]: editMode ? 'true' : 'false' }}
        >
          <div className={`mx-auto w-full px-4 ${fullWidth ? '' : 'max-w-7xl'}`}>
            <div className={`flex items-center justify-between gap-2 ${phoneBrowser ? 'h-10' : 'h-[80px]'}`}>
              {/* No burger. The sidebar used to be half of what you came here
                  to arrange, but the home name's own menu now covers homes
                  and rooms and the drawer is still an edge swipe away — and
                  on a phone the ☰ was the one control drawn in both this bar
                  and the header. An invisible twin of Done keeps the title
                  centred between the two edges. */}
              <span className="px-3 py-1.5 text-sm font-semibold invisible" aria-hidden>Done</span>
              {/* The gesture is not discoverable on its own — nothing on screen
                  says a hold does anything — so the bar that appears when you
                  find it explains what you can do next. `min-w-0` and wrapping
                  rather than truncating: an instruction cut off mid-sentence is
                  worse than one on a second line.

                  Keep both instructions short enough for the column between
                  Done and its invisible twin. The browser test checks that
                  each stays on one line at narrow phone widths. */}
              <div className="flex min-w-0 flex-1 flex-col items-center">
                <span className="text-sm font-semibold leading-tight">Editing Layout</span>
                <span className={`text-[11px] leading-tight text-center ${isDarkBackground ? 'text-white/60' : 'text-muted-foreground'}`}>
                  Press and hold to rearrange
                </span>
                {/* Says where the things you cannot see went. Editing reveals
                    hidden items, and they are sorted to the end rather than
                    back into place — without saying so, a tile appearing at the
                    bottom reads as the mode having moved it. */}
                <span className={`text-[11px] leading-tight text-center ${isDarkBackground ? 'text-white/45' : 'text-muted-foreground/70'}`}>
                  Hidden items appear last
                </span>
              </div>
              <button
                onClick={() => setEditModeAndTidy(false)}
                className="px-3 py-1.5 rounded-full bg-primary text-primary-foreground text-sm font-semibold active:bg-primary/80"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile tab bar - floating bottom bubble. */}
      {isPhone && pinnedTabs.length > 0 && (
        <MobileTabBar
          pinnedTabs={pinnedTabs}
          mode={tabBarMode}
          selectedHomeId={selectedHomeId}
          selectedRoomId={selectedRoomId}
          selectedCollectionId={selectedCollectionId}
          selectedCollectionGroupId={selectedCollectionGroupId}
          onSelectHome={(homeId) => handleSelectHome(homeId)}
          onSelectRoom={(homeId, roomId) => {
            if (homeId !== selectedHomeId) {
              handleSelectHome(homeId);
            }
            handleSelectRoom(roomId);
          }}
          onSelectCollection={(collectionId) => {
            const coll = allCollections.find(c => c.id === collectionId);
            if (coll) handleSelectCollection(coll);
          }}
          onSelectCollectionGroup={(collectionId, groupId) => {
            const coll = allCollections.find(c => c.id === collectionId);
            if (coll) {
              handleSelectCollection(coll);
              handleSelectCollectionGroup(groupId);
            }
          }}
          onActivate={activatePinnedTab}
          renderControl={renderPinnedControl}
          resolveStatus={resolvePinnedTabStatus}
          resolveAccessory={resolvePinnedAccessory}
          isDarkBackground={isDarkBackground}
          editMode={isTouchDevice && editMode}
          touchMode={isTouchDevice}
          beginLift={beginLift}
          endLift={endLift}
          onReorder={handleReorderTabs}
          onRename={handleUpdateTabOverrides}
          onUnpin={handleUnpinTab}
        />
      )}

      {/* Raised by a pinned action that carries a confirm, so the tab bar is
          gated exactly as the Actions grid is. */}
      <ActionConfirmDialog
        action={pinnedActionConfirm?.action ?? null}
        onCancel={() => setPinnedActionConfirm(null)}
        onConfirm={(action) => {
          const homeId = pinnedActionConfirm?.homeId;
          setPinnedActionConfirm(null);
          if (homeId) void runPinnedAction(action, homeId);
        }}
      />

      <AccessorySearch
        open={searchOpen}
        onOpenChange={setSearchOpen}
        accessories={allAccessoriesData || []}
        homes={homes}
        serviceGroups={allServiceGroupsData || serviceGroups}
        onToggle={handleToggle}
        onSlider={handleSlider}
                  onSetValue={writeCharacteristic}
        getEffectiveValue={getEffectiveValue}
        onGroupToggle={handleGroupToggle}
        onGroupSlider={handleGroupSlider}
        onNavigate={handleSearchNavigate}
        iconStyle={activeIconStyle}
        disabled={isViewOnly}
        initialKey={searchInitialKeyRef.current}
        selectedHomeId={selectedHomeId}
        selectedRoomName={selectedRoomName}
        collectionItemIds={searchCollectionItemIds}
      />

      <div className={`${shellScrolls ? 'absolute inset-0' : isInMobileApp || isInMacApp ? 'relative' : 'relative min-h-[100dvh]'} flex justify-center`}>
        <div ref={layoutRowRef} className={`flex w-full ${isInMacApp || fullWidth ? '' : 'max-w-7xl'}`}>
        {/* Sidebar - hidden on mobile, shown via Sheet. Hidden entirely during onboarding (no content). */}
        <aside
          ref={leftMenuRef}
          // Nudged 5px in and down from the window edge — the panel reads as
          // floating rather than tucked into the corner. Written as calc so the
          // rem stays the rem the rest of the padding uses.
          // In the Mac app the top is 2rem with no nudge: everything at the
          // top of that window came up 5px together (see MAC_TITLE_BAR_INSET
          // in AppHeader), and Agent's column on the other side mirrors this.
          // A flex column, so the panel inside can be no taller than this
          // aside and scrolls instead. As a block the panel's scroller capped
          // itself with `max-height: 100%` of a wrapper that had no height of
          // its own; the percentage resolved to nothing and a window too short
          // for the menu simply cut it off, with nothing to scroll.
          className={`hidden ${hasContentAccess && !leftMenuHidden && !shareIsOnePlace ? 'md:flex' : ''} flex-col min-h-0 ${isInMacApp ? 'pt-[2rem]' : isInMobileApp ? '' : 'pt-[calc(0.75rem+5px)]'} pl-[calc(0.75rem+5px)] pr-1 pb-3 ${!(isInMobileApp || isInMacApp) ? 'sticky top-0 self-start h-screen' : ''}`}
          style={{
            width: sidebarWidth,
            ...(isInMobileApp ? {
              // The same gap above as beside: the panel's left inset is
              // 0.75rem + 5px, and the top used to be a flat 17px.
              paddingTop: nativeHeaderActive
                ? 'calc(0.75rem + 5px + var(--native-header-inset, 0px))'
                : 'calc(0.75rem + 5px + var(--safe-area-top, 0px))',
            } : undefined),
          }}
        >
          <div className={`rounded-2xl scroll-clip flex flex-col min-h-0 transition-all duration-300 ${!isDarkBackground ? 'shadow-[0_4px_20px_rgba(0,0,0,0.04)]' : ''}`}>
            <div
              className={`rounded-2xl p-3 min-h-0 overflow-y-auto scrollbar-hidden scroll-clip-inner transition-all duration-300 ${isDarkBackground ? 'material-menu-dark text-white' : 'material-menu-light'}`}
              style={{ '--scroll-clip-pad': '0.75rem' } as React.CSSProperties}
            >
              {/* Header in sidebar */}
              <div className="flex items-center gap-2 mb-4">
                <div className="flex items-center justify-center rounded-md transition-colors duration-300 bg-primary" style={{ height: 32, width: 32 }}>
                  <HomecastMark className="transition-colors duration-300 text-primary-foreground" style={{ height: 16, width: 16 }} />
                </div>
                <div className="flex flex-col">
                  <span className="font-semibold" style={{ fontSize: 16, lineHeight: 1.2 }}>Homecast</span>
                  {isCommunity && (
                    <span className={`text-[10px] font-medium ${isDarkBackground ? 'text-white/50' : 'text-muted-foreground'}`}>Community Edition</span>
                  )}
                </div>
                {/* Hide the menu. The same ☰ the header shows to bring it
                    back, so it reads as one control in two places. Not offered
                    where there would be no way back — see `leftMenuIsHidden` —
                    or while rows are being rearranged. */}
                {!nativeHeaderActive && !tutorialDemoActive && !editMode && (
                  <button
                    type="button"
                    data-testid="left-menu-hide"
                    aria-label="Hide menu"
                    title="Hide menu"
                    onClick={() => setLeftMenuHidden(true)}
                    className={`ml-auto flex h-[30px] w-[30px] items-center justify-center rounded-md transition-colors ${isDarkBackground ? 'text-white/60 hover:bg-white/10 hover:text-white' : 'text-muted-foreground hover:bg-black/5 hover:text-foreground'}`}
                  >
                    <Menu className="h-4 w-4" />
                  </button>
                )}
              </div>
              {/* Homes Section */}
              <div className="mb-6" data-tour="sidebar-homes">
                {homesLoading ? (
                  <SidebarRowsSkeleton rows={getCachedListLength('homes') ?? 2} tone={isDarkBackground ? 'dark' : 'light'} />
                ) : visibleHomes.length === 0 && pendingEnrollments.length === 0 ? (
                  <p className={`px-3 py-2 text-xs ${isDarkBackground ? 'text-white/40' : 'text-muted-foreground/50'}`}>
                    No homes yet
                  </p>
                ) : (
                  <DndContext
                    sensors={activeSensors}
                    collisionDetection={closestCenter}
                    onDragStart={handleHomeDragStart}
                    onDragEnd={handleHomeDragEnd}
                    onDragCancel={handleHomeDragCancel}
                  >
                    <SortableContext
                      items={visibleHomes.map(h => h.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      <div className="space-y-1">
                        {visibleHomes.map((home, homeIdx) => (
                            <SortableHomeItem
                              touchMode={isTouchDevice}
                              key={home.id}
                              home={home}
                              tourId={homeIdx === 0 ? 'sidebar-home-item' : undefined}
                              isSelected={pendingHomeId === home.id}
                              hasSelectedChild={(selectedRoomId !== null || selectedRoomGroupId !== null || automationsView) && pendingHomeId === home.id}
                              hideAccessoryCounts={hideAccessoryCounts}
                              onSelect={() => {
                                handleSelectHome(home.id);
                              }}
                              isHiddenUi={isHomeActuallyHidden(home.id)}
                              onToggleVisibility={() => toggleVisibility('home', 'ui', home.id)}
                              isLoading={isHomeSwitching && pendingHomeId === home.id}

                              onShare={home.role === 'owner' || home.role === 'admin' || !home.role ? () => setSidebarShareHome(home) : undefined}
                              onBackgroundSettings={() => { setBackgroundSettingsTarget({ type: 'home', id: home.id, name: home.name }); setBackgroundSettingsOpen(true); }}
                              onCloudRelay={!isInMacApp && !isInMobileApp ? () => { setCloudRelayPrefilledHome(home.name); openSettingsTo('homes'); } : undefined}
                              onDismiss={home.role === 'owner' && !isHomeServed(home.id) ? async () => {
                                try {
                                  await dismissHomeMutation({ variables: { homeId: home.id } });
                                  invalidateHomeKitCache('all');
                                  toast.success('Home removed');
                                } catch { toast.error('Failed to remove home'); }
                              } : undefined}
                              pinTab={{ type: 'home', id: home.id, name: home.name }}
                              dragDisabled={!!sidebarActiveId}
                              disableContextMenu={isTouchDevice}
                              editMode={isTouchDevice && editMode}
                              isDarkBackground={isDarkBackground}
                            >
                            {/* Rooms nested under selected home */}
                            <AnimatedCollapse open={pendingHomeId === home.id && selectedHomeId === home.id && sidebarRoomsExpanded}>
                              <div className="ml-2 pt-1 scroll-clip">
                                {automationsOffered && (
                                <SidebarPageRow
                                  icon={Zap}
                                  label="Automations"
                                  testId="sidebar-automations"
                                  isSelected={automationsView}
                                  onSelect={openAutomations}
                                  isDarkBackground={isDarkBackground}
                                />
                                )}
                                {roomsLoading ? (
                                  <SidebarRowsSkeleton rows={getCachedListLength(`rooms:${home.id}`) ?? 3} tone={isDarkBackground ? 'dark' : 'light'} compact />
                                ) : sidebarTree.length === 0 ? (
                                  <p className={`px-3 py-1.5 text-xs ${isDarkBackground ? 'text-white/40' : 'text-muted-foreground/50'}`}>
                                    No rooms in this home.
                                  </p>
                                ) : (
                                  <DndContext
                                    sensors={activeSensors}
                                    collisionDetection={closestCenter}
                                    onDragStart={handleSidebarDragStart}
                                    onDragEnd={handleSidebarDragEnd}
                                    onDragCancel={handleSidebarDragCancel}
                                  >
                                    <div className="max-h-[300px] overflow-y-auto scrollbar-hidden scroll-clip-inner">
                                    <SortableContext
                                      items={sidebarSortableIds}
                                      strategy={verticalListSortingStrategy}
                                    >
                                      {sidebarTree.map((item) => {
                                        if (item.type === 'roomGroup') {
                                          const group = item.data as { id: string; entityId: string; name: string; roomIds: string[]; roomCount: number };
                                          const isExpanded = expandedRoomGroups.has(group.entityId);

                                          return (
                                            <div key={item.id} className="mt-1 first:mt-0">
                                              <SortableRoomGroupItem
                                                id={item.id}
                                                disableContextMenu={isTouchDevice}
                                                group={group}
                                                isExpanded={isExpanded}
                                                isSelected={selectedRoomGroupId === group.entityId && selectedRoomId === null}
                                                hasSelectedChild={selectedRoomId !== null && group.roomIds.includes(selectedRoomId)}
                                                onSelect={() => handleSelectRoomGroup(group.entityId)}
                                                onEdit={() => {
                                                  setEditingRoomGroup({
                                                    groupId: group.entityId,
                                                    groupName: group.name,
                                                    roomIds: group.roomIds,
                                                    homeId: selectedHomeId!,
                                                  });
                                                }}
                                                onShare={canShare ? () => {
                                                  setSidebarShareRoomGroup({
                                                    groupId: group.entityId,
                                                    groupName: group.name,
                                                    homeId: selectedHomeId!,
                                                  });
                                                } : undefined}
                                                onDelete={() => {
                                                  setSidebarDeletingRoomGroup({
                                                    groupId: group.entityId,
                                                    groupName: group.name,
                                                  });
                                                }}
                                                onBackgroundSettings={() => { setBackgroundSettingsTarget({ type: 'roomGroup', id: group.entityId, name: group.name }); setBackgroundSettingsOpen(true); }}
                                                hideAccessoryCounts={hideAccessoryCounts}
                                                isDarkBackground={isDarkBackground}
                                                editMode={isTouchDevice && editMode}
                                              >
                                                {/* Rooms inside the group */}
                                                <AnimatedCollapse open={isExpanded} disableTransition={!!sidebarActiveId}>
                                                  <div className="ml-4 pt-1 space-y-1">
                                                    {item.children.map((child) => {
                                                      const room = child.data as HomeKitRoom;
                                                      return (
                                                        <SortableGroupRoomItem
                                                          disableContextMenu={isTouchDevice}
                                                          key={child.id}
                                                          editMode={isTouchDevice && editMode}
                                                          id={child.id}
                                                          room={room}
                                                          isSelected={selectedRoomId === room.id}
                                                          hideAccessoryCounts={hideAccessoryCounts}
                                                          onSelect={() => handleSelectRoom(room.id)}
                                                          onBackgroundSettings={() => { setBackgroundSettingsTarget({ type: 'room', id: room.id, name: room.name }); setBackgroundSettingsOpen(true); }}
                                                        />
                                                      );
                                                    })}
                                                  </div>
                                                </AnimatedCollapse>
                                              </SortableRoomGroupItem>
                                            </div>
                                          );
                                        } else {
                                          // Root-level room
                                          const room = item.data as HomeKitRoom;
                                          const disablePointer = sidebarActiveId !== null && sidebarDragGroupContext !== null;
                                          return (
                                            <div
                                              key={item.id}
                                              className="mt-1 first:mt-0"
                                              style={{ pointerEvents: disablePointer ? 'none' : undefined }}
                                            >
                                              <SortableRoomItem
                                                touchMode={isTouchDevice}
                                                room={room}
                                                homeId={home.id}
                                                isSelected={selectedRoomId === room.id}
                                                hideAccessoryCounts={hideAccessoryCounts}
                                                onSelect={() => handleSelectRoom(room.id)}
                                                isHiddenUi={selectedHomeId ? isRoomHiddenState(selectedHomeId, room.id, 'menu') : false}
                                                onToggleVisibility={() => selectedHomeId && toggleRoomVisibility(selectedHomeId, room.id, ['menu'])}

                                                onShare={selectedHomeId && canShare ? () => setSidebarShareRoom({ room, homeId: selectedHomeId }) : undefined}
                                                onBackgroundSettings={() => { setBackgroundSettingsTarget({ type: 'room', id: room.id, name: room.name }); setBackgroundSettingsOpen(true); }}
                                                pinTab={selectedHomeId ? { type: 'room', id: room.id, name: room.name, homeId: selectedHomeId } : undefined}
                                                isDarkBackground={isDarkBackground}
                                                disableContextMenu={isTouchDevice}
                                                editMode={isTouchDevice && editMode}
                                              />
                                            </div>
                                          );
                                        }
                                      })}
                                    </SortableContext>
                                    </div>
                                  </DndContext>
                                )}
                              </div>
                            </AnimatedCollapse>
                            </SortableHomeItem>
                        ))}
                        {/* Pending cloud enrollments */}
                        {pendingEnrollments.map((enrollment) => (
                          <button
                            key={enrollment.id}
                            className={`flex items-center gap-2 w-full rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                              selectedEnrollmentId === enrollment.id
                                ? 'bg-primary text-primary-foreground'
                                : isDarkBackground ? 'text-white hover:bg-white/10' : 'hover:bg-muted'
                            }`}
                            onClick={() => { setSelectedEnrollmentId(enrollment.id); setSelectedHomeId(null); setSelectedCollection(null); setSelectedCollectionId(null); updateUrlParams({ collection: null, home: null, room: null, roomGroup: null, enrollment: enrollment.id }); }}
                          >
                            <House className="h-4 w-4" />
                            <span className="flex-1 truncate">{enrollment.homeName}</span>
                            <Cloud className={`h-3 w-3 ${selectedEnrollmentId === enrollment.id ? 'text-primary-foreground/60' : isDarkBackground ? 'text-white/50' : 'text-muted-foreground'}`} />
                            <Badge variant="secondary" className={`text-[9px] px-1 py-0 shrink-0 ${selectedEnrollmentId === enrollment.id ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-yellow-500/20 text-yellow-700 dark:text-yellow-400'}`}>
                              {enrollment.status === 'pending' ? 'Setting up' : enrollment.status === 'invite_sent' ? 'Invite sent' : enrollment.status === 'needs_home_id' ? 'Action needed' : enrollment.status === 'awaiting_relay' ? 'Awaiting relay' : enrollment.status}
                            </Badge>
                          </button>
                        ))}
                      </div>
                    </SortableContext>
                  </DndContext>
                )}
              </div>

              {/* Collections Section - after Homes */}
              <div data-tour="sidebar-collections">
              <CollectionList
                showWhenEmpty={tutorialDemoActive}
                selectedId={selectedCollectionId}
                onSelect={handleSelectCollection}
                onLoadFromUrl={(collection) => setSelectedCollection(collection)}
                onRefetchReady={(refetch) => { refetchCollectionsRef.current = refetch; }}
                onLoadingChange={setCollectionsLoading}
                groups={collectionPayload.groups}
                selectedGroupId={selectedCollectionGroupId}
                onGroupSelect={handleSelectCollectionGroup}
                groupItemCounts={collectionGroupItemCounts}
                hideAccessoryCounts={hideAccessoryCounts}
                groupsExpanded={sidebarGroupsExpanded}
                onShare={(collection) => setSidebarShareCollection(collection)}
                onSelectAccessories={() => setCollectionAddItemsOpen(true)}
                onCreateGroup={() => setCollectionAddingGroup(true)}
                onRename={(collection) => setSidebarRenamingCollection(collection)}
                onDelete={(collection) => setSidebarDeletingCollection(collection)}
                onBackgroundSettings={(collection) => {
                  setBackgroundSettingsTarget({ type: 'collection', id: collection.id, name: collection.name });
                  setBackgroundSettingsOpen(true);
                }}
                pinTabFor={(collection) => ({ type: 'collection', id: collection.id, name: collection.name })}
                isDarkBackground={isDarkBackground}
                touchMode={isTouchDevice}
                disableContextMenu={isTouchDevice}
                editMode={isTouchDevice && editMode}
                groupsContent={collectionPayload.groups.length > 0 ? (
                  <DndContext
                    sensors={activeSensors}
                    collisionDetection={closestCenter}
                    onDragStart={beginLift}
                    onDragEnd={handleCollectionGroupDragEnd}
                    onDragCancel={endLift}
                  >
                    <SortableContext
                      items={collectionPayload.groups.map(g => g.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      {collectionPayload.groups.map((group) => (
                        <SortableGroupItem
                          key={group.id}
                          group={group}
                          isSelected={selectedCollectionGroupId === group.id}
                          onSelect={() => handleSelectCollectionGroup(group.id)}
                          accessoryCount={collectionGroupItemCounts[group.id] || 0}
                          hideAccessoryCounts={hideAccessoryCounts}
                          onShare={selectedCollection ? () => setSidebarShareGroup({ collectionId: selectedCollection.id, groupId: group.id, groupName: group.name }) : undefined}
                          onSelectAccessories={() => { handleSelectCollectionGroup(group.id); setCollectionAddItemsOpen(true); }}
                          onRename={() => setSidebarRenamingGroup({ id: group.id, name: group.name })}
                          onDelete={() => setSidebarDeletingGroupId(group.id)}
                          onBackgroundSettings={() => {
                            setBackgroundSettingsTarget({ type: 'collectionGroup', id: group.id, name: group.name, parentId: selectedCollection?.id });
                            setBackgroundSettingsOpen(true);
                          }}
                          pinTab={selectedCollection ? { type: 'collectionGroup', id: group.id, name: group.name, collectionId: selectedCollection.id } : undefined}
                          isDarkBackground={isDarkBackground}
                          disableContextMenu={isTouchDevice}
                          editMode={isTouchDevice && editMode}
                        />
                      ))}
                    </SortableContext>
                  </DndContext>
                ) : undefined}
              />
              </div>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className={`relative flex-1 min-w-0 ${shellScrolls ? 'overflow-hidden' : ''}`}>
          {/* While the iOS native header is on, the DOCUMENT scrolls, not this
              container: UIKit collapses the large title and draws the
              scroll-edge effect from the web view's own scroll view, and an
              inner scroller is invisible to it. */}
          <div
            // When this container is the scroller, the document is not, and
            // `window.scrollTo` cannot reach it. `ScrollToTop` resets every
            // element carrying this attribute on a view change.
            data-app-scroller={shellScrolls ? '' : undefined}
            className={`${shellScrolls ? `absolute inset-0 ${(isTouchDevice && (activeDragId || sidebarActiveId)) || collectionDragActive ? 'overflow-hidden' : 'overflow-y-auto'} overscroll-contain scrollbar-hidden` : ''} overflow-x-hidden ${isInMacApp ? 'pt-[108px] pb-16' : isInMobileApp ? 'pb-4' : 'pb-16'}`}
            style={isInMobileApp ? {
              // Under the iOS native header the content runs beneath the bar
              // and starts below its large-title height instead. A little
              // above the band's bottom edge: the name sits centred in a
              // 52pt band, so its baseline is well clear, and the Home app
              // runs its first row about 12pt under the title.
              paddingTop: nativeHeaderActive
                ? 'calc(var(--native-header-inset, 0px) + 4px)'
                : `calc(${editBarHeight}px + var(--safe-area-top, 0px))`,
              paddingBottom: `calc(${bottomBandHeight}px + var(--safe-area-bottom, 0px))`,
              // A phone on its side: keep the grid clear of the Dynamic
              // Island and the rounded corner on the right, as the sidebar
              // now is on the left.
              paddingRight: 'var(--safe-area-right, 0px)'
            } : { paddingTop: isInMacApp ? undefined : phoneBrowser ? phoneBrowserPageTop : editBarHeight, ...(isPhone && pinnedTabs.length > 0 ? { paddingBottom: showAdsenseBanner ? '220px' : '120px' } : showAdsenseBanner ? { paddingBottom: '140px' } : {}) }}
          >
            <PullToRefresh
              isPullable={!(isTouchDevice && editMode) && !nativeHeaderActive}
              onRefresh={handlePullRefresh}
              pullDownThreshold={67}
              maxPullDownDistance={95}
              resistance={1}
              backgroundColor="transparent"
              refreshingContent={<Loader2 className={`h-5 w-5 animate-spin mx-auto mt-3 ${isDarkBackground ? 'text-white' : 'text-muted-foreground'}`} />}
              pullingContent={<ArrowDown className={`h-5 w-5 mx-auto mt-3 ${isDarkBackground ? 'text-white' : 'text-muted-foreground'}`} />}
            >
            {/* The hold-anywhere target. This wrapper already fills the
                viewport, so the empty space below the last tile is covered,
                and the sidebar and header are outside <main> entirely. */}
            <div ref={dashboardBodyRef} className="px-3 pt-2 md:px-6 md:pt-3 min-h-full">
              {/* Pending Invitations Modal */}
              <Dialog open={pendingInvitationsOpen} onOpenChange={setPendingInvitationsOpen}>
                <DialogContent className="sm:max-w-lg" style={{ zIndex: 10010 }}>
                  <DialogHeader>
                    <DialogTitle>Home Invitations</DialogTitle>
                    <DialogDescription className="sr-only">Pending home sharing invitations</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-3">
                    {pendingInvitations.map((invite) => (
                      <div key={invite.id} className="rounded-lg border p-3 space-y-3">
                        <div className="flex items-center gap-3">
                          <Home className="h-5 w-5 shrink-0 text-primary" />
                          <div className="min-w-0">
                            <p className="text-sm font-medium">
                              {invite.inviterName} invited you to <strong>{invite.homeName}</strong>
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Role: {invite.role.charAt(0).toUpperCase() + invite.role.slice(1)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 justify-end">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={async () => {
                              await rejectInvitationMutation({ variables: { homeId: invite.homeId } });
                              refetchPendingInvitations();
                            }}
                          >
                            Decline
                          </Button>
                          <Button
                            size="sm"
                            onClick={async () => {
                              await acceptInvitationMutation({ variables: { homeId: invite.homeId } });
                              refetchPendingInvitations();
                              invalidateHomeKitCache('all');
                            }}
                          >
                            Accept
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </DialogContent>
              </Dialog>
              {/* The header badge already explains the current home route.
                  Keep cached content visible without a second status headline. */}
              {/* Enrollment Setup View */}
              {selectedEnrollmentId && (() => {
                const enrollment = pendingEnrollments.find(e => e.id === selectedEnrollmentId)
                  || enrollmentsData?.myCloudManagedEnrollments?.find(e => e.id === selectedEnrollmentId);
                return enrollment || null;
              })() ? (
                <div className="flex justify-center py-8 px-4">
                  <div className="w-full max-w-md">
                    <EnrollmentTrackerCard
                      enrollment={(pendingEnrollments.find(e => e.id === selectedEnrollmentId)
                        || enrollmentsData?.myCloudManagedEnrollments?.find(e => e.id === selectedEnrollmentId))!}
                      isDarkBackground={isDarkBackground}
                    />
                  </div>
                </div>
              ) : selectedCollection && serverConnected ? (
                <CollectionDetail
                  collection={selectedCollection}
                  onBack={() => setSelectedCollection(null)}
                  onUpdate={(updatedCollection) => {
                    if (updatedCollection) {
                      setSelectedCollection(updatedCollection);
                    }
                  }}
                  compactMode={compactMode}
                  onCompactModeChange={toggleCompactMode}
                  layoutMode={layoutMode}
                  onRefresh={refreshAll}
                  onSettingsOpen={() => setSettingsOpen(true)}
                  collectionItemOrder={collectionItemOrder}
                  onSaveItemOrder={handleSaveCollectionItemOrder}
                  hideAccessoryCounts={hideAccessoryCounts}
                  addingGroup={collectionAddingGroup}
                  onAddingGroupChange={setCollectionAddingGroup}
                  addItemsOpen={collectionAddItemsOpen}
                  onAddItemsOpenChange={setCollectionAddItemsOpen}
                  selectedGroupId={selectedCollectionGroupId}
                  onToggle={handleToggle}
                  onSlider={handleSlider}
                  onSetValue={writeCharacteristic}
                  getEffectiveValue={getEffectiveValue}
                  includedAccessoryIds={accountType === 'free' ? includedAccessoryIds : null}
                  isDarkBackground={isDarkBackground}
                  iconStyle={activeIconStyle}
                  isTouchDevice={isTouchDevice}
                  editMode={editMode}
                  onDragActiveChange={setCollectionDragActive}
                  developerMode={developerMode}
                />
              ) : (selectedCollectionId && hasContentAccess) ? (
                /* Collection data in flight, or still waiting on the server */
                <AccessoryGridSkeleton
                  rooms={skeletonRooms}
                  progress={gridProgress}
                  tone={isDarkBackground ? 'dark' : 'light'}
                  compact={compactMode}
                  label={!serverConnected ? 'Connecting to server\u2026' : 'Loading collection\u2026'}
                />
              ) : (!tutorialDemoActive && !isCommunity && ((sessionsLoading && !sessionsData) || (!homesData && homesLoading) || (settingsLoading && !settingsData))) ? (
                <AccessoryGridSkeleton
                  rooms={skeletonRooms}
                  progress={gridProgress}
                  tone={isDarkBackground ? 'dark' : 'light'}
                  compact={compactMode}
                  label={!serverConnected ? 'Connecting to server…' : 'Loading…'}
                />
              ) : !hasContentAccess ? (
                <SetupState
                  setupPath={(() => {
                    try {
                      const parsed = settingsData?.settings?.data ? JSON.parse(settingsData.settings.data) : {};
                      return parsed.onboarding?.setupPath;
                    } catch { return undefined; }
                  })()}
                  pendingEnrollmentId={(() => {
                    try {
                      const parsed = settingsData?.settings?.data ? JSON.parse(settingsData.settings.data) : {};
                      return parsed.onboarding?.pendingEnrollmentId;
                    } catch { return undefined; }
                  })()}
                  hasPendingEnrollment={pendingEnrollments.length > 0}
                  homes={homes}
                  selectedHomeId={selectedHomeId}
                  isDarkBackground={isDarkBackground}
                  userEmail={user?.email}
                  isInMacApp={isInMacApp}
                  isInMobileApp={isInMobileApp}
                  onSetupCloud={() => openSettingsTo('homes')}
                  onSetupMac={handleSetupMac}
                  onSetupInvitation={handleSetupInvitation}
                  onSwitchToCloud={handleSwitchToCloud}
                  accountType={accountType}
                  cloudSignupsAvailable={cloudSignupsAvailable}
                />
              ) : (!tutorialDemoActive && relayOfflinePendingConfirm) ? (
                /* Relay reported offline but not yet past the initial grace —
                   probably a reconnect blip caught mid-fetch. Spin briefly
                   instead of flashing the offline banner. */
                <AccessoryGridSkeleton
                  rooms={skeletonRooms}
                  progress={gridProgress}
                  tone={isDarkBackground ? 'dark' : 'light'}
                  compact={compactMode}
                  label={unavailableHomePresentation(selectedHomeServing)?.label ?? `Connecting to ${homes.find(h => h.id === selectedHomeId)?.name || 'your home'}\u2026`}
                />
              ) : (!tutorialDemoActive && showRelayOfflineSetup) ? (
                <SetupState
                  setupPath={undefined}
                  hasPendingEnrollment={pendingEnrollments.length > 0}
                  homes={homes}
                  selectedHomeId={selectedHomeId}
                  isDarkBackground={isDarkBackground}
                  userEmail={user?.email}
                  isInMacApp={isInMacApp}
                  isInMobileApp={isInMobileApp}
                  onSetupCloud={() => openSettingsTo('homes')}
                  onSetupMac={handleSetupMac}
                  onSetupInvitation={handleSetupInvitation}
                  onSwitchToCloud={handleSwitchToCloud}
                  accountType={accountType}
                  cloudSignupsAvailable={cloudSignupsAvailable}
                />
              ) : (automationsView && selectedHomeId) ? (
                /* Automations, as a page of the home. Ahead of the accessory
                   loading states on purpose: the section fetches its own data
                   and needs none of the home's accessories to draw. */
                <div key={`${selectedHomeId}-automations`} data-testid="automations-page">
                  {nativeHeaderActive && isMobile && <div className="h-0">{headingStatusDot}</div>}
                  <h2 ref={headingRef} className={`font-bold ${largeHeading ? 'mt-[6px] mb-[5.5px] text-[34px] leading-[41px] tracking-tight pl-1' : 'mb-[12px] text-base truncate'} ${nativeHeaderActive && isMobile ? 'hidden' : ''} ${isDarkBackground ? 'text-white' : 'text-muted-foreground'}`}>
                    <span className={crumbsClass}>
                      {renderHomeTitle(homes.find(h => h.id === selectedHomeId)?.name || 'Home', BREADCRUMB_LINK_CLASS, () => handleSelectHome(selectedHomeId))}
                      {crumbSeparator(true)}
                    </span>
                    {largeHeading ? (
                      // On a phone the page's name is the switcher, as a room's is.
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild plain>
                          <button type="button" className="group/title inline-flex items-center gap-2.5 max-w-full rounded-full px-3 -mx-3 py-1 -my-1">
                            <span className="truncate">Automations</span>
                            {discChevron}
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent data-tour="home-navigation-menu" native cover="text" className="[--mn-cover-inset:0.25rem]" align="start" alignOffset={15}>
                          {renderSwitcherItems()}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : (
                      <span className={crumbNameClass}>Automations</span>
                    )}
                  </h2>
                  <AutomationsSection
                    homeId={selectedHomeId} open isDarkBackground={isDarkBackground}
                    demoAutomations={tutorialDemoActive ? DEMO_AUTOMATIONS : undefined}
                    homeLayout={homeLayout}
                    // A share link looks: the arrangement and the hidden list are the owner's.
                    readOnly={!!share}
                    onReorderCards={!isViewOnly && !share ? handleReorderAutomationCards : undefined}
                    onToggleAutomationHidden={!isViewOnly && !share ? handleToggleAutomationHidden : undefined}
                    showHidden={showHiddenItems}
                    startCreating={automationCreatePending}
                    onCreateStarted={() => setAutomationCreatePending(false)}
                    entityNames={automationEntityNames}
                  />
                </div>
              ) : (!tutorialDemoActive && accessoriesLoading && !accessoriesData) ? (
                <AccessoryGridSkeleton
                  rooms={skeletonRooms}
                  progress={gridProgress}
                  tone={isDarkBackground ? 'dark' : 'light'}
                  compact={compactMode}
                  label={!serverConnected ? 'Connecting to server\u2026' : 'Loading accessories\u2026'}
                />
              ) : (!tutorialDemoActive && accessoriesError && !accessoriesData) ? (
                <ErrorWithTrace
                  title="Unable to load accessories"
                  message={
                    (accessoriesError as HomecastError)?.code === 'NO_DEVICE'
                    ? 'The Homecast Relay is offline. Make sure the Relay is running and connected.'
                    : (accessoriesError as HomecastError)?.code === 'AUTH_REQUIRED'
                    ? 'Authentication is required. Please sign in.'
                    : accessoriesError.message.includes('timed out')
                    ? 'The request timed out. The relay may be slow to respond.'
                    : 'Something went wrong while fetching your accessories.'
                  }
                  errorCode={(accessoriesError as HomecastError)?.code}
                  trace={(accessoriesError as HomecastError)?.trace}
                  className={isDarkBackground ? "bg-black/30 border-white/20" : ""}
                  isDarkBackground={isDarkBackground}
                  actions={
                    <Button variant="outline" size="sm" className={isDarkBackground ? "bg-white/10 border-white/30 text-white hover:bg-white/20" : ""} onClick={() => refetchAccessories()}>
                      <RefreshCw className="h-4 w-4 mr-2" />
                      Try again
                    </Button>
                  }
                />
              ) : filteredRooms.length === 0 && homes.length === 0 && (homesLoading || !homesData) ? (
                <AccessoryGridSkeleton
                  rooms={skeletonRooms}
                  progress={gridProgress}
                  tone={isDarkBackground ? 'dark' : 'light'}
                  compact={compactMode}
                  label={'Loading homes…'}
                />
              ) : filteredRooms.length === 0 && (accessoriesLoading || roomsLoading) ? (
                <AccessoryGridSkeleton
                  rooms={skeletonRooms}
                  progress={gridProgress}
                  tone={isDarkBackground ? 'dark' : 'light'}
                  compact={compactMode}
                  label={'Loading accessories…'}
                />
              ) : homes.length === 0 && !!homesData && !homesLoading && pendingEnrollments.length === 0 && !tutorialDemoActive ? (
                /* A relay is there and Apple Home has given it nothing. The
                   left menu said "No homes found." and this page was blank: a
                   heading reading "Home", a green dot, and nothing else. The
                   card further down that was written for this ("No HomeKit
                   homes found") tests `filteredRooms.length === 0`, which has
                   not been true on a whole-home page since the home-level
                   section became a permanent entry in that list. So this asks
                   about homes directly. Which Mac to go and look at depends on
                   whether this is it. */
                <Card className={isDarkBackground ? "bg-black/30 border-white/20" : ""} data-testid="no-homes">
                  <CardContent className={`flex flex-col items-center py-12 ${isDarkBackground ? "text-white" : ""}`}>
                    <House className={`mb-4 h-12 w-12 ${isDarkBackground ? "text-white/60" : "text-muted-foreground"}`} />
                    <h3 className="mb-2 text-center text-lg font-semibold">
                      {isRelayCapable() ? 'This Mac has no Apple Home homes yet' : 'Your relay has no homes yet'}
                    </h3>
                    <p className={`max-w-md text-center ${isDarkBackground ? "text-white/70" : "text-muted-foreground"}`}>
                      {isRelayCapable()
                        ? 'Homecast shows the homes in the Apple Home app on this Mac. Open Home and check that it is signed in and can see your home.'
                        : "Homecast shows the homes that Apple Home gives your relay. On the relay's Mac, open the Home app and check that it is signed in and can see your home."}
                    </p>
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                      <Button size="sm" onClick={() => { void refetchHomes(); }}>
                        <RefreshCw className="h-4 w-4 mr-2" />
                        Check again
                      </Button>
                      {!isCommunity && (
                        <Button
                          variant="outline"
                          size="sm"
                          className={isDarkBackground ? "bg-white/10 border-white/30 text-white hover:bg-white/20" : ""}
                          onClick={() => { setOnboardingInitialStep('intent'); setShowOnboarding(true); }}
                        >
                          Set up a different way
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ) : filteredRooms.length === 0 && !tutorialDemoActive ? (
                <Card className={isDarkBackground ? "bg-black/30 border-white/20" : ""}>
                  <CardContent className={`flex flex-col items-center py-12 ${isDarkBackground ? "text-white" : ""}`}>
                    <Lightbulb className={`mb-4 h-12 w-12 ${isDarkBackground ? "text-white/60" : "text-muted-foreground"}`} />
                    <h3 className="mb-2 text-lg font-semibold">No accessories found</h3>
                    <p className={`text-center ${isDarkBackground ? "text-white/70" : "text-muted-foreground"}`}>
                      {selectedRoomId
                        ? 'No accessories in this room.'
                        : selectedRoomGroup
                          ? 'No accessories in this room group.'
                          : 'Select a home to view accessories.'}
                    </p>
                  </CardContent>
                </Card>
              ) : (
                /* Accessories by Room (grid or masonry) */
                /* No entrance animation here. fade-slide-in animated opacity and
                   transform, and either one on an ancestor of a backdrop-filter
                   element establishes a new backdrop root — so for the 0.35s it
                   ran, every widget's backdrop-blur sampled nothing and the tiles
                   rendered as a flat tint over an unfiltered wallpaper, then
                   snapped to glass the instant the animation finished. The key
                   stays: remounting on home/group/room change is what resets
                   widget state. */
                <div key={`${selectedHomeId}-${selectedRoomGroup?.entityId || 'all'}-${selectedRoomId || 'all'}`}>
                {/* Header with title. Under the iOS native header the bar's
                    large title IS this heading, so it is not drawn twice — but
                    the connection badge inside it is still what the native dot
                    clicks and what its popover anchors to, and an anchor inside
                    a display:none heading measures 0×0 and drops the popover at
                    the screen's origin (measured). So it is mounted out here
                    instead, parked by its own fixed position. */}
                {/* Under the native bar the dot's anchor is parked `fixed` (see
                    StatusBadge), but the inline wrapper still opened a 30px line
                    box above the pills — a block of no height holds it without
                    one. */}
                {nativeHeaderActive && isMobile && <div className="h-0">{headingStatusDot}</div>}
                {/* On a phone the heading is the iOS bar's large title, 34pt
                    bold — the same size the native bar draws, so the two
                    builds read alike. A room or group page keeps its path,
                    small, on a line above the big name.

                    `pl-1` puts it on the HEADER ROW's leading margin rather
                    than the page's. Native draws the back button and the large
                    title from one margin (`NativeHeaderBar.swift`:
                    `max(view.layoutMargins.left, 16)`); the web has two — the
                    header row's `px-4` and this container's `px-3` — so the
                    name sat 0.25rem left of the chevron above it
                    (parob/homecast-cloud#163). 1rem − 0.75rem is exactly that
                    gap, at any root font size.

                    Only the title moves. The content below keeps the page's
                    `px-3`, which is what native does and what keeps the tile
                    grid where the reporter's two screenshots agree. */}
                <h2 ref={headingRef} className={`font-bold ${largeHeading ? 'mt-[6px] mb-[5.5px] text-[34px] leading-[41px] tracking-tight pl-1' : 'mb-[4px] text-base truncate'} ${nativeHeaderActive && isMobile ? 'hidden' : ''} ${isDarkBackground ? 'text-white' : 'text-muted-foreground'}`}>
                  {selectedRoomId ? (
                    (() => {
                      const parentGroup = roomGroups.find(g => g.roomIds.some(rid => rid.toLowerCase().replace(/-/g, '') === selectedRoomId.toLowerCase().replace(/-/g, '')));
                      const currentRoom = rooms.find(r => r.id === selectedRoomId);
                      const roomName = currentRoom?.name || 'Room';
                      return (
                        <>
                          <span className={crumbsClass}>
                          {selectedHomeId ? (
                            renderHomeTitle(homes.find(h => h.id === selectedHomeId)?.name || 'Home', BREADCRUMB_LINK_CLASS, () => handleSelectHome(selectedHomeId))
                          ) : (
                            <span className="opacity-60">Home</span>
                          )}
                          {crumbSeparator(!parentGroup)}
                          {parentGroup && (
                            <>
                              <button
                                type="button"
                                className={BREADCRUMB_LINK_CLASS}
                                onClick={() => handleSelectRoomGroup(parentGroup.entityId)}
                              >
                                {parentGroup.name}
                              </button>
                              {crumbSeparator(true)}
                            </>
                          )}
                          </span>
                          {isShare ? sharePageTitle(roomName) : (
<DropdownMenu>
                            <DropdownMenuTrigger asChild plain>
                              {largeHeading ? (
                                <button type="button" className="group/title inline-flex items-center gap-2.5 max-w-full rounded-full px-3 -mx-3 py-1 -my-1">
                                  <span className="truncate">{roomName}</span>
                                  {discChevron}
                                </button>
                              ) : (
                                <span className={`cursor-pointer ${crumbNameClass}`}>{roomName}</span>
                              )}
                            </DropdownMenuTrigger>
                            <DropdownMenuContent native={largeHeading} cover="text" className="[--mn-cover-inset:0.25rem]" align="start" alignOffset={largeHeading ? 15 : 0}>
                              {/* On a phone the room's name is the switcher, like the
                                  home's; the room's own actions follow under its name. */}
                              {largeHeading && (
                                <>
                                  {renderSwitcherItems()}
                                  <DropdownMenuSeparator />
                                  <DropdownMenuLabel className="text-xs text-muted-foreground">{roomName}</DropdownMenuLabel>
                                </>
                              )}
                              {selectedHomeId && canShare && (
                                <DropdownMenuItem onClick={() => {
                                  if (currentRoom) setSidebarShareRoom({ room: currentRoom, homeId: selectedHomeId });
                                }}>
                                  <Share2 className="h-4 w-4 mr-2" />
                                  Share Room
                                </DropdownMenuItem>
                              )}
                              {/* Visibility is an edit-mode job on touch, where the
                                  sidebar row carries the badge. Desktop has no edit
                                  mode, so it keeps both items here. */}
                              {selectedHomeId && !isViewOnly && !isTouchDevice && (
                                <DropdownMenuItem onClick={() => toggleRoomVisibility(selectedHomeId, selectedRoomId, ROOM_SURFACES)}>
                                  {isRoomHiddenSomewhere(selectedHomeId, selectedRoomId) ? (
                                    <>
                                      <Eye className="h-4 w-4 mr-2" />
                                      Unhide Room
                                    </>
                                  ) : (
                                    <>
                                      <EyeOff className="h-4 w-4 mr-2" />
                                      Hide Room
                                    </>
                                  )}
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem onClick={() => {
                                setBackgroundSettingsTarget({ type: 'room', id: selectedRoomId, name: roomName });
                                setBackgroundSettingsOpen(true);
                              }}>
                                <ImageIcon className="h-4 w-4 mr-2" />
                                Set Room Background
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
)}
                        </>
                      );
                    })()
                  ) : selectedRoomGroup ? (
                    <>
                      <span className={crumbsClass}>
                      {selectedHomeId ? (
                        renderHomeTitle(homes.find(h => h.id === selectedHomeId)?.name || 'Home', BREADCRUMB_LINK_CLASS, () => handleSelectHome(selectedHomeId))
                      ) : (
                        <span className="opacity-60">Home</span>
                      )}
                      {crumbSeparator(true)}
                      </span>
                      {isShare ? sharePageTitle(selectedRoomGroup.name) : (
<DropdownMenu>
                        <DropdownMenuTrigger asChild plain>
                          {largeHeading ? (
                            <button type="button" className="group/title inline-flex items-center gap-2.5 max-w-full rounded-full px-3 -mx-3 py-1 -my-1">
                              <span className="truncate">{selectedRoomGroup.name}</span>
                              {discChevron}
                            </button>
                          ) : (
                            <span className={`cursor-pointer ${crumbNameClass}`}>{selectedRoomGroup.name}</span>
                          )}
                        </DropdownMenuTrigger>
                        <DropdownMenuContent native={largeHeading} cover="text" className="[--mn-cover-inset:0.25rem]" align="start" alignOffset={largeHeading ? 15 : 0}>
                          {largeHeading && (
                            <>
                              {renderSwitcherItems()}
                              <DropdownMenuSeparator />
                              <DropdownMenuLabel className="text-xs text-muted-foreground">{selectedRoomGroup.name}</DropdownMenuLabel>
                            </>
                          )}
                          <DropdownMenuItem onClick={() => {
                            setEditingRoomGroup({
                              groupId: selectedRoomGroup.entityId,
                              groupName: selectedRoomGroup.name,
                              roomIds: selectedRoomGroup.roomIds,
                              homeId: selectedHomeId!,
                            });
                          }}>
                            <Pencil className="h-4 w-4 mr-2" />
                            Edit Room Group
                          </DropdownMenuItem>
                          {canShare && (
                            <DropdownMenuItem onClick={() => {
                              setSidebarShareRoomGroup({
                                groupId: selectedRoomGroup.entityId,
                                groupName: selectedRoomGroup.name,
                                homeId: selectedHomeId!,
                              });
                            }}>
                              <Share2 className="h-4 w-4 mr-2" />
                              Share Room Group
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => {
                            setBackgroundSettingsTarget({ type: 'roomGroup', id: selectedRoomGroup.entityId, name: selectedRoomGroup.name });
                            setBackgroundSettingsOpen(true);
                          }}>
                            <ImageIcon className="h-4 w-4 mr-2" />
                            Set Room Group Background
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
)}
                    </>
                  ) : (
                    renderHomeTitle(homes.find(h => h.id === selectedHomeId)?.name || 'Home')
                  )}
                </h2>
                {(!isWholeHomeView || showStatus) && <AreaSummary
                  accessories={summaryAccessories}
                  isDarkBackground={isDarkBackground}
                  analyticsScope={statusAnalyticsScope}
                  areaName={statusAreaName}
                  appearance="inline"
                  className="mb-[8px]"
                />}
                <SceneGridSizing>
                <DndContext
                  sensors={activeSensors}
                  collisionDetection={closestCenter}
                  onDragStart={(e) => { setActiveDragId(String(e.active.id)); beginLift(); }}
                  onDragOver={handleSharedDragOver}
                  onDragEnd={(e) => { handleSharedDragEnd(e); setActiveDragId(null); endLift(); }}
                  onDragCancel={() => { setActiveDragId(null); setDragCrossRoomBlocked(false); endLift(); }}
                  >
                  <RemeasureDuringLift active={isTouchDevice && editMode} />
                <div className={compactMode ? "space-y-3" : "space-y-8"}>
                  {(() => { let visibleRoomIdx = 0; return (
                  (groupByRoom ? filteredRooms : [['All Accessories', filteredRooms.flatMap(([_, accs]) => accs).sort((a, b) => {
                    const aCat = getAccessoryCategory(a);
                    const bCat = getAccessoryCategory(b);
                    const aIdx = CATEGORY_ORDER.indexOf(aCat);
                    const bIdx = CATEGORY_ORDER.indexOf(bCat);
                    if (aIdx !== bIdx) return aIdx - bIdx;
                    return a.name.localeCompare(b.name);
                  })] as [string, HomeKitAccessory[]]]).map(([roomName, roomAccessories]) => {
                    // Pre-compute visible items to skip empty rooms
                    const room = rooms.find(r => r.name === roomName);
                    const contextId = selectedRoomId || room?.id
                      || (roomName === HOME_LEVEL_ROOM ? HOME_LEVEL_CONTEXT_ID : 'all');
                    const roomGroups = getGroupsForRoom(roomAccessories)
                      .filter(group => !selectedHomeId || !isGroupHidden(selectedHomeId, group.id, contextId));
                    const ungrouped = roomAccessories.filter(accessory => !groupedAccessoryIds.has(accessory.id));
                    const displayAccessories = filterAccessories(ungrouped, contextId);
                    const roomSceneCards = dashboardScenes.cards.filter(card => {
                      if (!groupByRoom) return filteredRooms.some(([name]) => card.roomId
                        ? rooms.find(r => r.id === card.roomId)?.name === name : name === HOME_LEVEL_ROOM);
                      return card.roomId ? card.roomId === room?.id : roomName === HOME_LEVEL_ROOM;
                    });

                    // Hide room if it has no visible items (unless showHiddenItems is on)
                    // Helper accessories hide exactly like real ones: the id goes in
                    // the room layout's hidden list for the surface being rendered,
                    // so Show Hidden reveals them and the same toggle puts them back.
                    // ...but a revealed hidden room stays, even with nothing in
                    // it: its heading is the only place to unhide it from, and a
                    // room whose tiles are all hidden would otherwise vanish
                    // again the moment you went looking for it.
                    const roomRevealed = revealHiddenRooms && !!room && !!selectedHomeId
                      && isRoomHiddenState(selectedHomeId, room.id, 'home');
                    const isEmpty = roomGroups.length === 0 && displayAccessories.length === 0 && roomSceneCards.length === 0;
                    // The home's own shelf has no room to unhide from its
                    // heading, so Show Hidden has nothing to keep it open for.
                    //
                    // ...but on the whole-home view it does not vanish either.
                    // With no scenes at all the shelf used to disappear, heading
                    // and all, and with it the only place on the page a scene
                    // could be started from. It stays as one quiet tile.
                    // Rendered while editing too, inert: taking a block away
                    // from the top of the page on the press that starts a lift
                    // would move every drop target under the finger.
                    if (isEmpty && roomName === HOME_LEVEL_ROOM) {
                      if (!(isWholeHomeView && groupByRoom && canManageScenes)) return null;
                      return (
                        <div key={roomName} data-room-container {...roomContainerAttributes(roomName, HOME_LEVEL_ROOM)}>
                          <div className={`flex items-center gap-2 ${compactMode ? 'mb-1.5 mt-1' : 'mb-3 mt-2'}`}>
                            <span className={`text-sm font-semibold ${isDarkBackground ? 'text-white/70' : 'text-muted-foreground/70'}`}>Scenes</span>
                          </div>
                          <div className={compactMode
                            ? 'grid items-start gap-2 grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]'
                            : 'grid items-start gap-4 grid-cols-[repeat(auto-fill,minmax(320px,1fr))]'}>
                            <AddSceneTile
                              isDarkBackground={isDarkBackground}
                              onPress={() => { if (!editMode) dashboardScenes.openAddScene(); }}
                            />
                          </div>
                        </div>
                      );
                    }
                    if (isEmpty && !showHiddenItems && !roomRevealed) return null;

                    const isFirstVisibleRoom = visibleRoomIdx === 0;
                    visibleRoomIdx++;

                    return (
                    /* A revealed hidden room leaves as one thing — heading and
                       tiles together. Marked here rather than tile by tile
                       because its tiles need not be hidden themselves: hiding
                       the ROOM takes the whole section, and half of it fading
                       while the other half blinked out would be worse than
                       either. See `[data-hidden-exiting]` in index.css. */
                    <div key={roomName} data-room-container {...roomContainerAttributes(roomName, HOME_LEVEL_ROOM)} {...(roomRevealed ? { 'data-hidden-item': 'true' } : {})} {...(isFirstVisibleRoom ? { 'data-tour': 'widget-area' } : {})}>
                      {/* Only show room name header when viewing all rooms (not a specific room) */}
                      {/* The home's shelf is called Scenes, but roomless helper
                          accessories live on it too. With no scene card on it
                          the word names something that is not there
                          (homecast-cloud#259), so the helpers go unheaded. */}
                      {/* Nor a heading that only repeats the page's name, as a link to one
                          room would otherwise carry. */}
                      {groupByRoom && !selectedRoomId && !(roomName === HOME_LEVEL_ROOM && roomSceneCards.length === 0) && !(shareIsOnePlace && roomName === share?.name) && (() => {
                        // A hidden room only reaches here while hidden things are
                        // being shown, and it comes last — see filteredRooms.
                        const roomHidden = !!(room && selectedHomeId && isRoomHiddenState(selectedHomeId, room.id, 'home'));
                        // Same rule the tiles use: while arranging, every room
                        // offers to hide; outside that, only a revealed one
                        // offers to come back. A room with nothing to act on
                        // would otherwise be a one-way door.
                        const canToggleRoom = !!room && !!selectedHomeId && !isViewOnly && (editMode || roomHidden);
                        /*
                         * The same toggle, reachable without entering Edit
                         * Layout first — which on a mouse was the only route to
                         * it. The sidebar row's Hide Room writes `menu` and the
                         * room view's writes both, so neither one answered
                         * "hide this room from the home view".
                         *
                         * Not on touch, and not merely because a mouse has no
                         * long press: Radix opens a context menu on its own
                         * 700ms hold as well as on `contextmenu`, and an open
                         * menu puts `pointer-events: none` on the body. The
                         * heading is a <button>, so it sits in LIFT_OPT_OUT and
                         * a hold on it does nothing today; touch keeps the
                         * Edit Layout button it already has.
                         */
                        const canContextToggleRoom = !!room && !!selectedHomeId && !isViewOnly && !isTouchDevice;
                        const headingRow = (
                          <div className={`flex items-center gap-2 ${compactMode ? 'mb-1.5 mt-1' : 'mb-3 mt-2'}`}>
                            <button
                              onClick={() => room && handleSelectRoom(room.id)}
                              // min-w-0 as well as truncate: a flex item's default
                              // `min-width: auto` refuses to shrink below its text's
                              // intrinsic width, so a long room name would push the
                              // Hidden pill and the button off the row rather than
                              // truncating before them. AnimatedCollapse documents
                              // the same trap for grid items.
                              className={`min-w-0 truncate text-sm font-semibold selectable text-left transition-opacity hover:opacity-100 ${roomHidden ? 'opacity-40' : ''} ${isDarkBackground ? 'text-white/70 hover:text-white' : 'text-muted-foreground/70 hover:text-muted-foreground'}`}
                            >
                              {roomName === HOME_LEVEL_ROOM ? 'Scenes' : roomName}
                              {/* Helper accessories are tiles in this room too, so a
                                  count that excluded them read as wrong beside them. */}
                              {!hideAccessoryCounts && ` (${roomAccessories.length + roomSceneCards.length})`}
                            </button>
                            {/* Says it in a word rather than by the dimming alone,
                                which on a photographic wallpaper is not a reliable
                                signal on its own. */}
                            {roomHidden && (
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium leading-4 ${isDarkBackground ? 'bg-white/15 text-white/70' : 'bg-muted text-muted-foreground'}`}>
                                Hidden
                              </span>
                            )}
                            {/* Where a scene comes from, beside the scenes: both
                                kinds, and the way back for a hidden one. It used
                                to be three taps away, in the menu at the top of
                                the page, in a list shared with four other things.
                                Out of sight while arranging, but still in its
                                place: it is taller than the heading's line, so
                                taking it out of the row on the press that
                                starts a lift would move everything below. */}
                            {roomName === HOME_LEVEL_ROOM && canManageScenes && (
                              <button
                                type="button"
                                onClick={dashboardScenes.openAddScene}
                                aria-label="Add a scene"
                                title="Add a scene"
                                data-testid="scenes-add"
                                disabled={editMode}
                                aria-hidden={editMode || undefined}
                                className={`relative ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-[color,background-color,opacity] before:absolute before:-inset-2 before:content-[''] ${editMode ? 'pointer-events-none opacity-0' : ''} ${isDarkBackground ? 'bg-white/15 text-white hover:bg-white/25' : 'bg-muted text-muted-foreground hover:bg-muted/70 hover:text-foreground'}`}
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canToggleRoom && (
                              // The badge is taller than the heading's line box.
                              // Let it overhang without growing every room when
                              // editing starts (or shrinking them all on Done).
                              <span className="-my-0.5 shrink-0">
                                <EditActionButton
                                  size="tile"
                                  label={roomHidden ? 'Unhide' : 'Hide'}
                                  ariaLabel={`${roomHidden ? 'Unhide' : 'Hide'} ${roomName}`}
                                  onClick={() => toggleRoomVisibility(selectedHomeId!, room!.id, ['home'])}
                                />
                              </span>
                            )}
                          </div>
                        );
                        if (!canContextToggleRoom) return headingRow;
                        return (
                          <ContextMenu>
                            <ContextMenuTrigger asChild>{headingRow}</ContextMenuTrigger>
                            <ContextMenuContent>
                              {/* Names the surface, like the tiles' Hide from
                                  Home does: a room can be hidden from the menu
                                  independently, and this item speaks for one of
                                  the two. */}
                              <ContextMenuItem onClick={() => toggleRoomVisibility(selectedHomeId!, room!.id, ['home'])}>
                                {roomHidden ? (
                                  <>
                                    <Eye className="h-4 w-4 mr-2" />
                                    Show Room on Home
                                  </>
                                ) : (
                                  <>
                                    <EyeOff className="h-4 w-4 mr-2" />
                                    Hide Room from Home
                                  </>
                                )}
                              </ContextMenuItem>
                            </ContextMenuContent>
                          </ContextMenu>
                        );
                      })()}
                      {/* The one-time introduction to Homecast scenes, on the
                          shelf it introduces. Not on the public demo, where
                          there is no one whose home it is to dismiss it for. */}
                      {roomName === HOME_LEVEL_ROOM && isWholeHomeView && groupByRoom && !isDemo && canManageScenes && dashboardScenes.intro}
                      {/* Compute context and ordered items for this room */}
                      {(() => {

                        // Get unified ordered items (groups and accessories interleaved)
                        const orderedItems = selectedHomeId
                          ? getOrderedItems(selectedHomeId, contextId, roomGroups, displayAccessories, null, roomSceneCards)
                          : [
                              ...roomGroups.map(g => ({ type: 'group' as const, data: g })),
                              ...displayAccessories.map(a => ({ type: 'accessory' as const, data: a })),
                              ...roomSceneCards.map(card => ({ type: 'scene' as const, data: card })),
                            ];

                        // IDs for SortableContext (unified list)
                        const allItemIds = orderedItems.map(item =>
                          item.type === 'group' ? `group-${item.data.id}` : item.type === 'scene' ? cardKey(item.data) : item.data.id
                        );

                        const useLazyWidgets = orderedItems.length > 30;

                        const gridContent = (
                      <MasonryGrid
                        enabled={layoutMode === 'masonry' && !compactMode && !isMobile}
                        compact={compactMode}
                        minColumnWidth={290}
                        gridRef={deviceGridRef}
                        // An explicit row track, and only when this grid holds a
                        // resized tile. Without it a spanning tile has nothing
                        // to stretch into; with it, two rows is exactly twice an
                        // ordinary tile plus the gap, at any column width. A
                        // grid with nothing resized gets `undefined` and is
                        // laid out exactly as it was before this existed.
                        style={gridRowUnitStyle(
                          gridHasSizedWidget(homeLayout?.widgetSizes, allItemIds),
                          deviceGridRowUnit,
                        )}
                        // One set of column widths for every text size: the
                        // narrower set existed for the 14px setting, and the
                        // smallest is now 16px — which always took these.
                        className={
                          layoutMode === 'masonry' && !compactMode && !isMobile
                            ? ''
                            : compactMode
                              ? 'grid items-start gap-2 grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]'
                              : 'grid items-start gap-4 grid-cols-[repeat(auto-fill,minmax(320px,1fr))]'
                        }
                      >
                        {/* Unified rendering of groups and accessories - interleaved based on order */}
                        {orderedItems.map((item) => {
                          if (item.type === 'scene') return (
                            <SortableItem key={cardKey(item.data)} id={cardKey(item.data)} disabled={isViewOnly}>
                              <DragHandleArea>{dashboardScenes.renderCard(item.data)}</DragHandleArea>
                            </SortableItem>
                          );
                          if (item.type === 'group') {
                            const group = item.data;
                            const groupAccessories = getAccessoriesInGroup(group);
                            // Use isGroupActuallyHidden for badge display and drag disabling (ignores showHiddenItems)
                            const groupHidden = selectedHomeId ? isGroupActuallyHidden(selectedHomeId, group.id, contextId) : false;
                            const groupHomeName = getHomeName(groupAccessories[0]?.homeId);

                            return (
                              <SortableItem key={`group-${group.id}`} id={`group-${group.id}`} disabled={groupHidden}>
                                <LazyWidget enabled={useLazyWidgets} height={compactMode ? 80 : 140} tone={isDarkBackground ? 'dark' : 'light'}>
                                <ServiceGroupWidget
                                  group={group}
                                  accessories={groupAccessories}
                                  compact={compactMode}
                                  homeName={groupHomeName}
                                  roomName={roomName}
                                  onToggle={(checked) => handleGroupToggle(group.id, checked)}
                                  onSlider={(charType, value) => handleGroupSlider(group.id, charType, value)}
                                  onAccessoryToggle={handleToggle}
                                  onAccessorySlider={handleSlider}
                                  getEffectiveValue={getEffectiveValue}
                                  isHidden={groupHidden}
                                  onHide={() => selectedHomeId && toggleVisibility('group', 'ui', selectedHomeId, group.id, contextId)}
                                  hideLabel={groupHidden ? 'Unhide Group' : 'Hide Group'}
                                  showHiddenItems={showHiddenItems}
                                  iconStyle={activeIconStyle}
                                  onShare={canShare ? () => selectedHomeId && setSidebarShareServiceGroup({ group, accessories: groupAccessories, homeId: groupAccessories[0]?.homeId || selectedHomeId }) : undefined}
                                  disableTooltip={isTouchDevice && editMode}
                                  editMode={isTouchDevice && editMode}
                                />
                                </LazyWidget>
                              </SortableItem>
                            );
                          } else {
                            // Accessory item
                            const accessory = item.data;
                          const isExpanded = compactMode && expandedWidgetId === accessory.id;
                          const isHidden = selectedHomeId ? isDeviceActuallyHidden(selectedHomeId, contextId, accessory.id, accessorySurface) : false;
                          
                          const isCurrentlyHidden = isHidden;
                          // Size, and the control for it. `undefined` unless
                          // this widget has actually said it can grow.
                          const sizeProps = widgetSizeProps(accessory.id);
                          const sizeCapabilityProps = {
                            onSizeCapability: (capability: WidgetSizeCapability) =>
                              reportWidgetCapability(accessory.id, capability),
                          };

                          /*
                           * The label names the surface, because the same
                           * gesture on the same tile now means two different
                           * things depending on where you are looking at it.
                           * "Hide Accessory" was unambiguous while there was
                           * one list; with two it would be the only thing on
                           * screen that did not say which one it wrote to.
                           */
                          const hideAccessoryLabel = accessorySurface === 'room'
                            ? (isHidden ? 'Show in Room' : 'Hide from Room')
                            : (isHidden ? 'Show on Home' : 'Hide from Home');

                          const accessoryContent = compactMode ? (
                            // Compact mode: show compact widget with click-to-expand
                            <div
                              data-expandable-widget
                              className={`relative ${isTouchDevice && editMode ? '' : 'cursor-pointer'}`}
                              style={undefined}
                              onClick={() => handleWidgetClick(accessory.id)}
                              onMouseLeave={isExpanded ? handleWidgetMouseLeave : undefined}
                            >
                              {/* Compact widget (always visible as layout anchor) */}
                              <AccessoryWidget
                                // Enter in a text field means finished; collapse whatever is open.
                                onFinishEditing={collapseExpandedWidget}
                                              homeName={getHomeName(accessory.homeId)}
                                accessory={accessory}
                                onToggle={handleToggle}
                                onSlider={handleSlider}
                  onSetValue={writeCharacteristic}
                                getEffectiveValue={getEffectiveValue}
                                compact={true}

                                onDebug={isAdmin ? () => setDebugAccessory(accessory) : undefined}
                                iconStyle={activeIconStyle}
                                isHidden={isHidden}

                                onHide={() => toggleAccessoryVisibility(accessory.id, contextId, [accessorySurface])}
                                hideLabel={hideAccessoryLabel}
                                showHiddenItems={showHiddenItems}
                                onShare={canShare ? () => selectedHomeId && setSidebarShareAccessory({ accessory, homeId: accessory.homeId || selectedHomeId }) : undefined}
                                editMode={isTouchDevice && editMode}
                                {...sizeProps}
                                {...sizeCapabilityProps}
                              />
                              {getDealBadge(accessory)}

                              {/* Expanded widget (floating overlay) */}
                              <ExpandedOverlay isExpanded={isExpanded} onClose={collapseExpandedWidget} onMouseEnter={cancelCollapseTimeout}>
                                <AccessoryWidget
                                              homeName={getHomeName(accessory.homeId)}
                                  accessory={accessory}
                                  onToggle={handleToggle}
                                  onSlider={handleSlider}
                  onSetValue={writeCharacteristic}
                                  onFinishEditing={collapseExpandedWidget}
                                  getEffectiveValue={getEffectiveValue}
                                  compact={false}
                                  expanded

                                  onDebug={isAdmin ? () => setDebugAccessory(accessory) : undefined}
                                  iconStyle={activeIconStyle}
                                  isHidden={isHidden}
                                  onHide={() => toggleAccessoryVisibility(accessory.id, contextId, [accessorySurface])}
                                  hideLabel={hideAccessoryLabel}
                                showHiddenItems={showHiddenItems}
                                onShare={canShare ? () => selectedHomeId && setSidebarShareAccessory({ accessory, homeId: accessory.homeId || selectedHomeId }) : undefined}
                                editMode={isTouchDevice && editMode}
                                {...sizeProps}
                                {...sizeCapabilityProps}
                                />
                              </ExpandedOverlay>
                            </div>
                          ) : (
                            // Normal mode: show full widget directly
                            <div className="relative" style={undefined}>
                              <AccessoryWidget
                                // Enter in a text field means finished; collapse whatever is open.
                                onFinishEditing={collapseExpandedWidget}
                                              homeName={getHomeName(accessory.homeId)}
                                accessory={accessory}
                                onToggle={handleToggle}
                                onSlider={handleSlider}
                  onSetValue={writeCharacteristic}
                                getEffectiveValue={getEffectiveValue}
                                compact={false}

                                onDebug={isAdmin ? () => setDebugAccessory(accessory) : undefined}
                                iconStyle={activeIconStyle}
                                isHidden={isHidden}

                                onHide={() => toggleAccessoryVisibility(accessory.id, contextId, [accessorySurface])}
                                hideLabel={hideAccessoryLabel}
                                showHiddenItems={showHiddenItems}
                                onShare={canShare ? () => selectedHomeId && setSidebarShareAccessory({ accessory, homeId: accessory.homeId || selectedHomeId }) : undefined}
                                editMode={isTouchDevice && editMode}
                                {...sizeProps}
                                {...sizeCapabilityProps}
                              />
                              {getDealBadge(accessory)}
                            </div>
                          );

                          return (
                            <SortableItem
                              key={accessory.id}
                              id={accessory.id}
                              disabled={isHidden}
                              // The span goes on the grid child, which is this.
                              // `undefined` for a regular tile, so a grid with
                              // nothing resized in it is untouched.
                              style={widgetSizeStyle(sizeProps?.size ?? 'regular')}
                            >
                              <LazyWidget enabled={useLazyWidgets} height={compactMode ? 80 : 140} tone={isDarkBackground ? 'dark' : 'light'}>
                                {accessoryContent}
                              </LazyWidget>
                            </SortableItem>
                          );
                          }
                        })}
                      </MasonryGrid>
                      );

                        // Render drag overlay content
                        const renderOverlay = (activeId: string) => {
                          // Find active accessory or group
                          const activeAccessory = !activeId.startsWith('group-')
                            ? roomAccessories.find(a => a.id === activeId)
                            : null;
                          const activeGroup = activeId.startsWith('group-')
                            ? roomGroups.find(g => `group-${g.id}` === activeId)
                            : null;

                          if (activeAccessory) {
                            return (
                              <div className="relative cursor-grabbing">
                                <AccessoryWidget
                                  homeName={getHomeName(activeAccessory.homeId)}
                                  accessory={activeAccessory}
                                  onHide={() => {}}
                                  onToggle={() => {}}
                                  onSlider={() => {}}
                                  getEffectiveValue={getEffectiveValue}
                                  compact={compactMode}
                                  iconStyle={activeIconStyle}
                                  editMode={isTouchDevice && editMode}
                                />
                                {groupByRoom && !dragOverValid && (
                                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-[100]">
                                    <div className="bg-amber-500 text-white text-xs px-2 py-1 rounded-full whitespace-nowrap shadow-md">
                                      {crossRoomAdvice(activeId)}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          }

                          if (activeGroup) {
                            const groupAccessories = getAccessoriesInGroup(activeGroup);
                            const groupHomeName = getHomeName(groupAccessories[0]?.homeId);
                            return (
                              <div className="relative cursor-grabbing">
                                <ServiceGroupWidget
                                  group={activeGroup}
                                  accessories={groupAccessories}
                                  compact={compactMode}
                                  homeName={groupHomeName}
                                  roomName={roomName}
                                  onHide={() => {}}
                                  onToggle={() => {}}
                                  onSlider={() => {}}
                                  disableTooltip
                                  iconStyle={activeIconStyle}
                                  editMode={isTouchDevice && editMode}
                                />
                                {groupByRoom && !dragOverValid && (
                                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-[100]">
                                    <div className="bg-amber-500 text-white text-xs px-2 py-1 rounded-full whitespace-nowrap shadow-md">
                                      Use the Apple Home app to move accessories between rooms
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          }

                          return null;
                        };

                        // Handle reorder with save - uses entity layout system
                        const handleReorder = (newOrder: string[]) => {
                          if (!selectedHomeId) return;
                          // contextId is the roomId - save to room entity layout
                          const roomId = contextId;
                          if (!roomId) return;
                          if (roomId === HOME_LEVEL_CONTEXT_ID || roomId === 'all') {
                            void updateHomeLayout(prev => ({
                              ...prev,
                              dashboardItemOrder: {
                                ...prev?.dashboardItemOrder,
                                [roomId]: mergeVisibleOrder(prev?.dashboardItemOrder?.[roomId]
                                  ?? readRoomLayout(roomId)?.itemOrder, newOrder),
                              },
                            })).catch(() => toast.error('Failed to save order'));
                            // Re-render in this turn, as a room does below: the
                            // cache already holds the new order, and the drop
                            // animation measures before the query catches up.
                            setItemOrderVersion(v => v + 1);
                            return;
                          }

                          // Read current room layout from cache
                          let currentLayout: RoomLayoutData = {};
                          try {
                            const cached = apolloClient.readQuery<GetStoredEntityLayoutResponse>({
                              query: GET_STORED_ENTITY_LAYOUT,
                              variables: { entityType: 'room', entityId: roomId },
                            });
                            if (cached?.storedEntityLayout?.layoutJson) {
                              currentLayout = JSON.parse(cached.storedEntityLayout.layoutJson);
                            }
                          } catch {
                            // No cached layout, start fresh
                          }

                          const newLayout: RoomLayoutData = {
                            ...currentLayout,
                            itemOrder: mergeVisibleOrder(currentLayout?.itemOrder, newOrder),
                          };

                          // Save to room entity layout (updates cache immediately, then persists)
                          if (import.meta.env.DEV) console.log('[Dashboard] Saving room item order:', { roomId, newLayout });
                          saveRoomLayoutForEntity(roomId, newLayout).catch(err => {
                            console.error('[Dashboard] Failed to save room item order:', err);
                            toast.error('Failed to save order');
                          });
                          // Trigger re-render to pick up new order from cache
                          setItemOrderVersion(v => v + 1);
                        };

                        // Registered on every render so the shared drag-end can
                        // resolve which grid an id belongs to.
                        dragContainersRef.current.set(contextId, {
                          itemIds: allItemIds,
                          onReorder: handleReorder,
                          roomId: room?.id ?? null,
                        });

                        return selectedHomeId ? (
                          <DraggableGrid
                            sharedContext
                            containerId={contextId}
                            enabled
                            touchMode={isTouchDevice}
                            itemIds={allItemIds}
                            onReorder={handleReorder}
                            renderDragOverlay={renderOverlay}
                            onDragStart={(id) => {
                              setActiveDragId(id);
                              setActiveDragRoomName(roomName);
                              if (groupByRoom) {
                                const roomContainer = document.querySelector(roomContainerSelector(roomName, HOME_LEVEL_ROOM));
                                if (roomContainer) {
                                  dragRoomBoundsRef.current = roomContainer.getBoundingClientRect();
                                }
                              }
                            }}
                            onDragEnd={() => {
                              setActiveDragId(null);
                              setActiveDragRoomName(null);
                              setDragOverValid(true);
                              lastDragOverValidRef.current = true;
                              dragRoomBoundsRef.current = null;
                            }}
                          >
                            {gridContent}
                          </DraggableGrid>
                        ) : gridContent;
                      })()}

                    </div>
                    );
                  }))
                  ; })()}
                </div>
                {createPortal(
                  <DragOverlay>
                    {activeDragId && renderSharedDragOverlay(activeDragId)}
                  </DragOverlay>,
                  document.body,
                )}
                </DndContext>
                </SceneGridSizing>
                </div>
              )}
            </div>
            </PullToRefresh>
          </div>
        </main>
        {/* Agent. Where the window has the room it is a column of the page,
            mirroring the sidebar, so the home stays in view while you talk;
            otherwise the host draws it as a sheet and this wrapper is not a
            box at all. The host stays mounted either way: it is what asks the
            server whether Agent exists for this person. */}
        {AgentHost && !isCommunity && !isShare && hasContentAccess && (!isDemo || demoAgent) && (
          <div
            ref={agentColumnRef}
            // Attached, the window starts where the header row ends, so it
            // sits under the buttons and the Agent one can reach down to it.
            // Unattached (the iOS native bar) it starts at the top, as before.
            data-agent-attached={agentAttached || undefined}
            className={agentColumnOpen
              // z-[10000] while attached: level with the page's top scrim and
              // after it in the document, so over it. Under that scrim the
              // top of the window was blurred and washed a second time and the
              // tab, which reaches up through it, could never match.
              ? `agent-column flex flex-col flex-none min-h-0 ${agentAttached ? 'z-[10000]' : isInMacApp ? 'pt-[2rem]' : 'pt-[calc(0.75rem+5px)]'} pr-[calc(0.75rem+5px)] pl-1 pb-3 ${!(isInMobileApp || isInMacApp) ? 'sticky top-0 self-start h-screen' : agentAttached ? 'relative' : ''}`
              : 'contents'}
            style={agentColumnOpen ? {
              width: agentColumn,
              ...(agentAttached ? {
                paddingTop: isInMacApp
                  ? `calc(${MAC_TITLE_BAR_INSET}px + max(3.5rem, 56px))`
                  : isInMobileApp ? 'calc(80px + var(--safe-area-top, 0px))' : '80px',
              } : {}),
            } : undefined}
          >
            <AgentHost
              open={agentOpen}
              onOpenChange={setAgentOpen}
              onAvailableChange={setAgentAvailable}
              launch={agentLaunch}
              onUpgrade={() => { setAgentOpen(false); openSettingsTo('plan'); }}
              docked={agentDocked}
              view={agentView}
              onPoint={pointAt}
              captureScreen={captureForAgent}
              localServing={localServingForAgent}
              onOpenChart={openAgentChart}
              dark={isDarkBackground}
              demo={demoAgent ?? undefined}
              glass={!agentJoined}
            />
            {/* The window's glass, and the tab that joins it to the Agent
                button, as ONE element: from the top of the button (seen
                through the slot cut in the capsule) to the bottom of the
                window, clipped to the outline of the two together. One
                element has one blurred backdrop, so there is no join to
                match. It was a tab, two corners and the window, four pieces
                of the same material, and over a photo they met in different
                colours: see `agentGlassPath`. Behind the window's contents
                (z-index -1 in the column's own stacking context). */}
            {agentJoined && agentTabBox && (() => {
              const { left, top, width, height, paneLeft, paneWidth, paneHeight, paneRadius } = agentTabBox;
              const outline = agentGlassPath({
                width: paneWidth, height: height + paneHeight,
                tabLeft: left - paneLeft, tabWidth: width, tabHeight: height, radius: paneRadius,
              });
              return (
                <span
                  aria-hidden
                  data-agent-glass
                  data-agent-tab={JSON.stringify({ left, top, width, height })}
                  className={`agent-glass ${isDarkBackground ? 'material-agent-dark' : 'material-agent-light'}`}
                  style={{ left: paneLeft, top, width: paneWidth, height: height + paneHeight, clipPath: `path('${outline}')` }}
                />
              );
            })()}
          </div>
        )}
        {showAdsenseBanner && <AdBanner onUpgrade={handleUpgrade} />}
        </div>
      </div>

      {dashboardScenes.dialogs}
      <CreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        contextName={(selectedRoomId ? rooms.find(r => r.id === selectedRoomId)?.name : undefined) ?? homes.find(home => home.id === selectedHomeId)?.name}
        options={createOptions}
        onChoose={handleCreateChoice}
      />
      {/* Create → Collection. The left menu's list owns a copy of this dialog
          behind its "+", but that list is not mounted on a phone until the
          menu is opened, and has no heading to hold a "+" until a first
          collection exists. */}
      <CreateCollectionDialog
        open={createCollectionOpen}
        onOpenChange={setCreateCollectionOpen}
        onCreated={(collection) => {
          void refetchAllCollections();
          void refetchCollectionsRef.current?.();
          handleSelectCollection(collection);
        }}
      />

      {/* Price & Deals — reachable from the widget context menu and the
          deal popover, whether or not the product is currently on offer */}
      <PriceHistoryDialog
        target={priceHistoryTarget}
        onClose={() => setPriceHistoryTarget(null)}
      />

      {/* Characteristic History — reachable from the widget context menu on
          any accessory with recordable characteristics, once the home has
          opted in (Settings → Homes → the home) */}
      <HistoryDialog
        target={historyTarget}
        onClose={() => setHistoryTarget(null)}
      />

      {/* Home Analytics — categories, room filters, custom views — as a
          dialog over the dashboard so it reuses the already-loaded homes
          and accessories (no cold relay round-trips). The title IS the
          location: current level's name with an embedded back button, the
          SettingsDialog drill-down convention. */}
      <Dialog open={analyticsOpen} onOpenChange={(open) => { setAnalyticsOpen(open); if (!open) { analyticsGoTo({ level: 'home' }); setAnalyticsHomeId(null); } }}>
        {/* The automation editor's frame, to the pixel: full-bleed on a phone,
            inset 48px on the desktop web and 88px in the Mac app, where the
            titlebar needs the extra clearance. Two full-screen editors that
            sit differently read as two different apps. */}
        <DialogContent
          hideCloseButton
          ownsThemeColor
          className={`!max-w-[100vw] !w-[100vw] !rounded-none p-0 gap-0 flex flex-col overflow-hidden !h-[100dvh] !max-h-[100dvh] ${
            isMacApp
              ? 'sm:!max-w-[calc(100vw-88px)] sm:!w-[calc(100vw-88px)] sm:!rounded-2xl sm:!h-[calc(100dvh-88px)] sm:!max-h-[calc(100dvh-88px)]'
              : 'sm:!max-w-[calc(100vw-48px)] sm:!w-[calc(100vw-48px)] sm:!rounded-2xl sm:!h-[calc(100dvh-48px)] sm:!max-h-[calc(100dvh-48px)]'
          }`}
        >
          {/* No bar of its own: the title leads the breadcrumb row inside,
              so the screen opens on content rather than on two rules and a
              gap. No back arrow either — the breadcrumb walks up, the tree
              jumps anywhere, and the ✕ closes. */}
          <DialogHeader className="sr-only">
            <DialogTitle>Analytics</DialogTitle>
          </DialogHeader>
          {/* Full-bleed on a phone, so the notch and the home indicator are
              the app's problem: the automation editor pads for them and this
              did not, which put the breadcrumb row under the status bar.
              calc rather than the .safe-area-* classes because those set
              padding outright and would fight the 4px the ✕ is aligned to. */}
          <div
            className="flex-1 min-h-0 overflow-hidden"
            style={{
              paddingTop: 'calc(var(--safe-area-top, 0px) + 0.25rem)',
              paddingBottom: 'calc(var(--safe-area-bottom, 0px) + 1rem)',
              paddingLeft: 'calc(var(--safe-area-left, 0px) + 1rem)',
              paddingRight: 'calc(var(--safe-area-right, 0px) + 1rem)',
            }}
          >
            {analyticsOpen && (() => {
              const effectiveAnalyticsHome = analyticsHomeId ?? selectedHomeId;
              const homeMatches = (id: string | undefined) =>
                !effectiveAnalyticsHome || !id || id.toUpperCase() === effectiveAnalyticsHome.toUpperCase();
              // Scope everything to the analytics home — allAccessoriesData
              // spans every home, and an unfiltered pass fed other homes'
              // temperatures into this home's averages.
              // null, not [], while they are still arriving: an empty array is
              // indistinguishable from a home with nothing in it, and the
              // analytics screen answers those two very differently.
              const scopedAccessories = allAccessoriesData
                ? allAccessoriesData.filter(a => homeMatches(a.homeId))
                : null;
              const scopedGroups = (allServiceGroupsData ?? relayServiceGroupsData ?? [])
                .filter(g => homeMatches(g.homeId));
              return (
                <React.Suspense fallback={<div className="h-[300px]" />}>
                  <AnalyticsContent
                    title="Analytics"
                    onClose={() => setAnalyticsOpen(false)}
                    homeId={effectiveAnalyticsHome}
                    homeName={homes.find(h => h.id === effectiveAnalyticsHome)?.name ?? 'Home'}
                    // Only homes that record: an entry that opens on "nothing
                    // recorded yet" is not a place to switch to.
                    // sortedHomes/sortedRooms, not the raw lists: the tree
                    // must read in the order the sidebar reads.
                    homes={sortedHomes
                      .filter(h => recordingHomeIds.some(id => id.toUpperCase() === h.id.toUpperCase()))
                      .map(h => ({ id: h.id, name: h.name }))}
                    roomOrder={effectiveAnalyticsHome === selectedHomeId
                      ? sortedRooms.map(r => r.name)
                      : undefined}
                    // Room groups address rooms by id; the analytics tree
                    // keys them by name, because a series only knows which
                    // room it was in. Resolve here, where both are to hand.
                    roomGroups={effectiveAnalyticsHome === selectedHomeId
                      ? roomGroups.map(g => ({
                        id: g.id,
                        name: g.name,
                        roomNames: g.roomIds
                          .map(id => sortedRooms.find(r => r.id === id)?.name)
                          .filter((n): n is string => !!n),
                      }))
                      : undefined}
                    onSelectHome={(id) => { setAnalyticsHomeId(id); analyticsGoTo({ level: 'home' }); }}
                    accessories={scopedAccessories}
                    serviceGroups={scopedGroups}
                    recordingEnabled={!!effectiveAnalyticsHome && recordingHomeIds.some(
                      id => id.toUpperCase() === effectiveAnalyticsHome.toUpperCase())}
                    nav={analyticsNav}
                  />
                </React.Suspense>
              );
            })()}
          </div>
        </DialogContent>
      </Dialog>

      {/* Debug Dialog for grouped accessories */}
      <Dialog open={!!debugAccessory} onOpenChange={(open) => !open && setDebugAccessory(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>Debug: {debugAccessory?.name}</DialogTitle>
            <DialogDescription className="sr-only">Debug information for accessory</DialogDescription>
          </DialogHeader>
          {debugAccessory && (
            <div className="space-y-4 text-xs font-mono">
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 text-xs"
                onClick={() => {
                  const el = document.getElementById('debug-accessory-content');
                  if (el) {
                    copyToClipboard(el.innerText);
                    setDebugCopied(true);
                    setTimeout(() => setDebugCopied(false), 2000);
                  }
                }}
              >
                {debugCopied ? <><Check className="h-3.5 w-3.5 text-green-500" /> Copied</> : <><Copy className="h-3.5 w-3.5" /> Copy All</>}
              </Button>
              <div id="debug-accessory-content" className="space-y-4">
              <div>
                <p className="font-semibold text-sm mb-1">Derived Widget Config</p>
                <pre className="bg-muted p-2 rounded overflow-auto">
{JSON.stringify((() => {
  const parseValue = (v: any) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return v; } };
  const getChar = (type: string) => {
    for (const s of debugAccessory.services) {
      for (const c of s.characteristics) {
        if (c.characteristicType === type) return { value: parseValue(c.value), isWritable: c.isWritable };
      }
    }
    return null;
  };

  const activeChar = getChar('active');
  const targetTempChar = getChar('target_temperature');
  const heatingThresholdChar = getChar('heating_threshold');
  const coolingThresholdChar = getChar('cooling_threshold');
  const targetHCStateChar = getChar('target_heater_cooler_state');

  const activeValue = activeChar?.value;
  const isActive = activeValue === true || activeValue === 1 || activeValue === 'true' || activeValue === '1' || activeChar === null;

  // Pick the target the way ThermostatWidget actually picks it — BY MODE. This
  // chain used to try target_temperature then heating_threshold on writability
  // alone, never once considering cooling_threshold, so every heater-cooler
  // was reported as aiming at its heating threshold no matter what mode it was
  // in. On a unit whose two thresholds happen to match, the VALUE looked
  // right and only the type was wrong, which is the worst way to be wrong: the
  // panel exists to say what the widget will do, and it sent a real
  // investigation down the wrong path.
  const targetHCMode = Number(targetHCStateChar?.value);
  const effectiveTargetType =
    targetTempChar ? 'target_temperature'
      : targetHCMode === 1 ? 'heating_threshold'
        : (targetHCMode === 2 || targetHCMode === 0) && coolingThresholdChar ? 'cooling_threshold'
          : 'heating_threshold';
  const effectiveTargetChar =
    effectiveTargetType === 'target_temperature' ? targetTempChar
      : effectiveTargetType === 'cooling_threshold' ? coolingThresholdChar
        : heatingThresholdChar;

  const sliderShouldShow = effectiveTargetChar && isActive;
  const sliderDisabled = !debugAccessory.isReachable || !effectiveTargetChar?.isWritable;

  // Capability detection (mirrors ThermostatWidget logic)
  const isHeaterCooler = debugAccessory.services.some((s: any) =>
    s.serviceType === 'heater_cooler' || s.serviceType === '000000BC-0000-1000-8000-0026BB765291'
  );
  const heatingHasValue = heatingThresholdChar?.value !== null && heatingThresholdChar?.value !== undefined;
  const coolingHasValue = coolingThresholdChar?.value !== null && coolingThresholdChar?.value !== undefined;
  const hasHeatingCapability = heatingHasValue;
  const hasCoolingCapability = coolingHasValue;

  // Active service type determination (mirrors ThermostatWidget.getActiveServiceType)
  let activeServiceType: string | null = null;
  if (isHeaterCooler) {
    if (hasHeatingCapability && !hasCoolingCapability) {
      activeServiceType = 'thermostat'; // Heat-only → orange
    } else if (hasCoolingCapability && !hasHeatingCapability) {
      activeServiceType = 'heater_cooler'; // Cool-only → blue
    } else {
      // Both capabilities
      const targetMode = targetHCStateChar?.value;
      activeServiceType = !isActive ? 'climate_balanced' :
        targetMode === 1 ? 'thermostat' :
        targetMode === 2 ? 'heater_cooler' : 'climate_balanced';
    }
  }

  const expectedColor = activeServiceType === 'thermostat' ? 'orange' :
                        activeServiceType === 'heater_cooler' ? 'blue' :
                        activeServiceType === 'climate_balanced' ? 'green' : 'N/A';

  return {
    compactMode,
    compactModeHidesSlider: compactMode,
    activeChar: activeChar ? { value: activeChar.value, type: typeof activeChar.value } : null,
    isActive,
    targetTempChar: targetTempChar ? { value: targetTempChar.value, isWritable: targetTempChar.isWritable } : null,
    heatingThresholdChar: heatingThresholdChar ? { value: heatingThresholdChar.value, isWritable: heatingThresholdChar.isWritable } : null,
    coolingThresholdChar: coolingThresholdChar ? { value: coolingThresholdChar.value, isWritable: coolingThresholdChar.isWritable } : null,
    targetHCStateChar: targetHCStateChar ? { value: targetHCStateChar.value, isWritable: targetHCStateChar.isWritable, validValues: (() => {
      // Find validValues from raw characteristic
      for (const s of debugAccessory.services) {
        for (const c of s.characteristics) {
          if (c.characteristicType === 'target_heater_cooler_state') return c.validValues;
        }
      }
      return null;
    })() } : null,
    effectiveTargetType,
    effectiveTargetValue: effectiveTargetChar?.value,
    effectiveTargetIsWritable: effectiveTargetChar?.isWritable,
    sliderShouldShow,
    sliderDisabled,
    finalVerdict: compactMode ? 'HIDDEN (compact mode)' : !sliderShouldShow ? 'HIDDEN (condition not met)' : sliderDisabled ? 'SHOWN BUT DISABLED' : 'SHOWN AND ENABLED',
    // Capability & Color Detection
    isHeaterCooler,
    hasHeatingCapability,
    hasCoolingCapability,
    activeServiceType,
    expectedColor,
  };
})(), null, 2)}
                </pre>
              </div>
              <div>
                <p className="font-semibold text-sm mb-1">Accessory Info</p>
                <pre className="bg-muted p-2 rounded overflow-auto">
{JSON.stringify({ id: debugAccessory.id, name: debugAccessory.name, category: debugAccessory.category, isReachable: debugAccessory.isReachable, roomId: debugAccessory.roomId, roomName: debugAccessory.roomName }, null, 2)}
                </pre>
              </div>
              <div>
                <p className="font-semibold text-sm mb-1">Background State</p>
                <pre className="bg-muted p-2 rounded overflow-auto">
{JSON.stringify({
  hasPageBackground: !!effectiveBackground,
  isDarkBackground,
  effectiveBackgroundType: effectiveBackground?.type || 'none',
}, null, 2)}
                </pre>
              </div>
              <div>
                <p className="font-semibold text-sm mb-1">Widget Selection</p>
                <pre className="bg-muted p-2 rounded overflow-auto">
{JSON.stringify({
  detectedPrimaryServiceType: getPrimaryServiceType(debugAccessory),
  allServiceTypes: debugAccessory.services.map(s => ({
    serviceType: s.serviceType,
    normalized: normalizeServiceType(s.serviceType),
    name: s.name,
  })),
  categoryFromAccessory: debugAccessory.category,
}, null, 2)}
                </pre>
              </div>
              <div>
                <p className="font-semibold text-sm mb-1">Services & Characteristics (Raw)</p>
                {debugAccessory.services.map((service, si) => (
                  <div key={si} className="mb-3">
                    <p className="text-muted-foreground mb-1">Service: {service.serviceType} ({service.name})</p>
                    <pre className="bg-muted p-2 rounded overflow-auto">
{JSON.stringify(service.characteristics.map(c => ({
  type: c.characteristicType,
  value: c.value,
  isWritable: c.isWritable,
  isReadable: c.isReadable,
})), null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Debug Dialog for homes/rooms/collections */}
      <Dialog open={!!debugHome} onOpenChange={(open) => !open && setDebugHome(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>Debug: {debugHome?.data?.name} ({debugHome?.type})</DialogTitle>
            <DialogDescription className="sr-only">Debug information for {debugHome?.type}</DialogDescription>
          </DialogHeader>
          {debugHome && (
            <div className="space-y-4 text-xs font-mono">
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 text-xs"
                onClick={() => {
                  const el = document.getElementById('debug-home-content');
                  if (el) {
                    copyToClipboard(el.innerText);
                    setDebugCopied(true);
                    setTimeout(() => setDebugCopied(false), 2000);
                  }
                }}
              >
                {debugCopied ? <><Check className="h-3.5 w-3.5 text-green-500" /> Copied</> : <><Copy className="h-3.5 w-3.5" /> Copy All</>}
              </Button>
              <div id="debug-home-content" className="space-y-4">
              <div>
                <p className="font-semibold text-sm mb-1">{debugHome.type === 'home' ? 'Home' : debugHome.type === 'room' ? 'Room' : 'Collection'} Info</p>
                <pre className="bg-muted p-2 rounded overflow-auto">
{JSON.stringify(debugHome.data, null, 2)}
                </pre>
              </div>
              {debugHome.type === 'home' && (
                <>
                  <div>
                    <p className="font-semibold text-sm mb-1">Visibility Settings</p>
                    <pre className="bg-muted p-2 rounded overflow-auto">
{JSON.stringify({
  homeHidden: visibility?.ui?.hiddenHomes?.includes(debugHome.data.id) ?? false,
  hiddenRooms: visibility?.ui?.hiddenRooms?.[debugHome.data.id] || [],
  hiddenGroups: visibility?.ui?.hiddenGroups?.[debugHome.data.id] || [],
  hiddenDevices: visibility?.ui?.hiddenDevices?.[debugHome.data.id] || {},
}, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <p className="font-semibold text-sm mb-1">Item Order</p>
                    <pre className="bg-muted p-2 rounded overflow-auto max-h-48">
{JSON.stringify(itemOrder[debugHome.data.id] || {}, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <p className="font-semibold text-sm mb-1">Room Order</p>
                    <pre className="bg-muted p-2 rounded overflow-auto">
{JSON.stringify(roomOrderByHome[debugHome.data.id] || [], null, 2)}
                    </pre>
                  </div>
                </>
              )}
              {debugHome.type === 'room' && selectedHomeId && (
                <>
                  <div>
                    <p className="font-semibold text-sm mb-1">Visibility Settings</p>
                    <pre className="bg-muted p-2 rounded overflow-auto">
{JSON.stringify({
  roomHidden: visibility?.ui?.hiddenRooms?.[selectedHomeId]?.includes(debugHome.data.id) ?? false,
  hiddenDevicesInRoom: visibility?.ui?.hiddenDevices?.[selectedHomeId]?.[debugHome.data.id] || [],
}, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <p className="font-semibold text-sm mb-1">Item Order</p>
                    <pre className="bg-muted p-2 rounded overflow-auto">
{JSON.stringify(itemOrder[selectedHomeId]?.[debugHome.data.id] || [], null, 2)}
                    </pre>
                  </div>
                </>
              )}
              {debugHome.type === 'collection' && (
                <>
                  <div>
                    <p className="font-semibold text-sm mb-1">Payload (Parsed)</p>
                    <pre className="bg-muted p-2 rounded overflow-auto max-h-64">
{JSON.stringify((() => {
  try {
    return typeof debugHome.data.payload === 'string'
      ? JSON.parse(debugHome.data.payload)
      : debugHome.data.payload;
  } catch {
    return debugHome.data.payload;
  }
})(), null, 2)}
                    </pre>
                  </div>
                </>
              )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Sidebar Group Rename Dialog */}
      <Dialog open={!!sidebarRenamingGroup} onOpenChange={(open) => !open && setSidebarRenamingGroup(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename Group</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            handleSidebarGroupRename(formData.get('name') as string);
          }}>
            <input
              name="name"
              type="text"
              defaultValue={sidebarRenamingGroup?.name || ''}
              className="w-full px-3 py-2 border rounded-md bg-background"
              autoFocus
            />
            <div className="flex justify-end gap-2 mt-4">
              <Button type="button" variant="outline" onClick={() => setSidebarRenamingGroup(null)}>Cancel</Button>
              <Button type="submit">Rename</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Sidebar Group Delete Dialog */}
      <AlertDialog open={!!sidebarDeletingGroupId} onOpenChange={(open) => !open && setSidebarDeletingGroupId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete group?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete the group. Accessories in this group will be moved to ungrouped.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleSidebarGroupDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Sidebar Collection Rename Dialog */}
      <Dialog open={!!sidebarRenamingCollection} onOpenChange={(open) => !open && setSidebarRenamingCollection(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename Collection</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            handleSidebarCollectionRename(formData.get('name') as string);
          }}>
            <input
              name="name"
              type="text"
              defaultValue={sidebarRenamingCollection?.name || ''}
              className="w-full px-3 py-2 border rounded-md bg-background"
              autoFocus
            />
            <div className="flex justify-end gap-2 mt-4">
              <Button type="button" variant="outline" onClick={() => setSidebarRenamingCollection(null)}>Cancel</Button>
              <Button type="submit">Rename</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Sidebar Collection Delete Dialog */}
      <AlertDialog open={!!sidebarDeletingCollection} onOpenChange={(open) => !open && setSidebarDeletingCollection(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete collection?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete "{sidebarDeletingCollection?.name}" and all its groups.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleSidebarCollectionDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Sidebar Collection Share Dialog */}
      {sidebarShareCollection && (
        <ShareDialog
          entityType="collection"
          entityId={sidebarShareCollection.id}
          entityName={sidebarShareCollection.name}
          open={!!sidebarShareCollection}
          onOpenChange={(open) => !open && setSidebarShareCollection(null)}
          onUpdated={() => {
            // Refresh collections if needed
          }}
          onViewAllSharedItems={() => openSettingsTo('sharing')}
          allAccessories={allAccessoriesData && sidebarShareCollection.payload ? (() => {
            const p = parseCollectionPayload(sidebarShareCollection.payload);
            const itemIds = new Set(p.items.map(i => i.accessory_id).filter(Boolean));
            return allAccessoriesData.filter(a => itemIds.has(a.id));
          })() : undefined}
          developerMode={developerMode}
        />
      )}

      {/* Sidebar Collection Group Share Dialog */}
      {sidebarShareGroup && (
        <ShareDialog
          entityType="collection_group"
          entityId={sidebarShareGroup.groupId}
          entityName={sidebarShareGroup.groupName}
          homeId={sidebarShareGroup.collectionId}
          open={!!sidebarShareGroup}
          onOpenChange={(open) => !open && setSidebarShareGroup(null)}
          onViewAllSharedItems={() => openSettingsTo('sharing')}
          allAccessories={allAccessoriesData ? (() => {
            const col = allCollections.find(c => c.id === sidebarShareGroup.collectionId);
            if (!col) return undefined;
            const p = parseCollectionPayload(col.payload);
            const itemIds = new Set(
              p.items.filter(i => i.group_id === sidebarShareGroup.groupId).map(i => i.accessory_id).filter(Boolean)
            );
            return allAccessoriesData.filter(a => itemIds.has(a.id));
          })() : undefined}
          developerMode={developerMode}
        />
      )}

      {/* Sidebar Room Share Dialog */}
      {sidebarShareRoom && (
        <ShareDialog
          entityType="room"
          entityId={sidebarShareRoom.room.id}
          entityName={sidebarShareRoom.room.name}
          homeId={sidebarShareRoom.homeId}
          open={!!sidebarShareRoom}
          onOpenChange={(open) => !open && setSidebarShareRoom(null)}
          onViewAllSharedItems={() => openSettingsTo('sharing')}
          accessoryCount={sidebarShareRoom.room.accessoryCount}
          developerMode={developerMode}
        />
      )}

      {/* Sidebar Home Share Dialog */}
      {sidebarShareHome && (
        <ShareDialog
          entityType="home"
          entityId={sidebarShareHome.id}
          entityName={sidebarShareHome.name}
          open={!!sidebarShareHome}
          onOpenChange={(open) => !open && setSidebarShareHome(null)}
          onViewAllSharedItems={() => openSettingsTo('sharing')}
          roomCount={sidebarShareHome.roomCount}
          accessoryCount={sidebarShareHome.accessoryCount}
          callerRole={(sidebarShareHome.role as any) || 'owner'}
          ownerEmail={sidebarShareHome.ownerEmail || user?.email}
          developerMode={developerMode}
        />
      )}

      {/* Sidebar Accessory Share Dialog */}
      {sidebarShareAccessory && (
        <ShareDialog
          entityType="accessory"
          entityId={sidebarShareAccessory.accessory.id}
          entityName={sidebarShareAccessory.accessory.name}
          homeId={sidebarShareAccessory.homeId}
          open={!!sidebarShareAccessory}
          onOpenChange={(open) => !open && setSidebarShareAccessory(null)}
          onViewAllSharedItems={() => openSettingsTo('sharing')}
          availableCharacteristics={sidebarShareAccessory.accessory.services?.flatMap(s => s.characteristics?.map(c => c.characteristicType) || []) || []}
          developerMode={developerMode}
        />
      )}
      {sidebarShareServiceGroup && (
        <ShareDialog
          entityType="accessory_group"
          entityId={sidebarShareServiceGroup.group.id}
          entityName={sidebarShareServiceGroup.group.name}
          homeId={sidebarShareServiceGroup.homeId}
          open={!!sidebarShareServiceGroup}
          onOpenChange={(open) => !open && setSidebarShareServiceGroup(null)}
          onViewAllSharedItems={() => openSettingsTo('sharing')}
          availableCharacteristics={sidebarShareServiceGroup.accessories.flatMap(a => a.services?.flatMap(s => s.characteristics?.map(c => c.characteristicType) || []) || [])}
          developerMode={developerMode}
        />
      )}

      {/* Helper accessory editor — hoisted here because four different menus
          and every tile open it, and each owning a copy would mean four
          different ideas of the same helper. */}
      {selectedHomeId && (
        <VirtualAccessoryEditorDialog
          open={helperEditorOpen}
          onOpenChange={setHelperEditorOpen}
          homeId={selectedHomeId}
          homeName={homes.find(h => h.id === selectedHomeId)?.name}
          rooms={rooms.map(r => ({ id: r.id, name: r.name }))}
          defaultRoomId={helperDefaultRoomId}
          siblings={helperAccessories.helpers}
          existing={editingHelper}
          onSave={helperAccessories.save}
          onDelete={helperAccessories.remove}
        />
      )}

      {/* Delete straight from a tile's context menu, without opening the editor
          first — the editor has its own copy of this prompt for the case where
          you are already in there. */}
      <AlertDialog
        open={!!deletingHelper}
        onOpenChange={open => { if (!open) setDeletingHelper(undefined); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deletingHelper?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Automations referring to this virtual accessory will stop working.
              This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                const target = deletingHelper;
                setDeletingHelper(undefined);
                if (target) await helperAccessories.remove(target.id);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Create Room Group Dialog */}
      {createRoomGroupHome && (
        <CreateRoomGroupDialog
          open={createRoomGroupDialogOpen}
          onOpenChange={setCreateRoomGroupDialogOpen}
          homeId={createRoomGroupHome.id}
          homeName={createRoomGroupHome.name}
          allowedRoomIds={allowedRoomIds}
          onCreated={() => {
            // Room group created successfully
            setCreateRoomGroupDialogOpen(false);
            setCreateRoomGroupHome(null);
            refetchRoomGroups();
          }}
        />
      )}

      {/* Edit Room Group Dialog */}
      {editingRoomGroup && (
        <EditRoomGroupDialog
          open={!!editingRoomGroup}
          onOpenChange={(open) => !open && setEditingRoomGroup(null)}
          homeId={editingRoomGroup.homeId}
          groupId={editingRoomGroup.groupId}
          groupName={editingRoomGroup.groupName}
          roomIds={editingRoomGroup.roomIds}
          allowedRoomIds={allowedRoomIds}
          onUpdated={() => {
            setEditingRoomGroup(null);
            refetchRoomGroups();
          }}
        />
      )}

      {/* Sidebar Room Group Share Dialog */}
      {sidebarShareRoomGroup && (
        <ShareDialog
          entityType="room_group"
          entityId={sidebarShareRoomGroup.groupId}
          entityName={sidebarShareRoomGroup.groupName}
          homeId={sidebarShareRoomGroup.homeId}
          open={!!sidebarShareRoomGroup}
          onOpenChange={(open) => !open && setSidebarShareRoomGroup(null)}
          onViewAllSharedItems={() => openSettingsTo('sharing')}
          developerMode={developerMode}
        />
      )}

      {/* Sidebar Room Group Delete Dialog */}
      <AlertDialog open={!!sidebarDeletingRoomGroup} onOpenChange={(open) => !open && setSidebarDeletingRoomGroup(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete room group?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete "{sidebarDeletingRoomGroup?.groupName}". This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteRoomGroup} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Admin Panel Dialog - Nearly Full Screen */}
      <Dialog open={isAdminRoute && !!_cloud} onOpenChange={(open) => !open && navigate('/portal')}>
        <DialogContent
          ref={adminDialogRef}
          className="!max-w-[calc(100vw-48px)] !w-[calc(100vw-48px)] p-0 flex flex-col overflow-hidden"
          style={{
            zIndex: 10010,
            height: 'calc(100vh - 48px - var(--safe-area-top, 0px) - var(--safe-area-bottom, 0px))',
            maxHeight: 'calc(100vh - 48px - var(--safe-area-top, 0px) - var(--safe-area-bottom, 0px))',
          }}
          hideCloseButton
        >
          <DialogTitle className="sr-only">Admin Panel</DialogTitle>
          <div className="flex h-full selectable">
            {/* Admin Sidebar - desktop only */}
            {!isMobile && <AdminSidebar />}
            {/* Admin Content */}
            <div className="flex flex-1 flex-col overflow-hidden min-h-0">
              {isMobile && (
                <>
                  <Sheet open={adminSidebarOpen} onOpenChange={setAdminSidebarOpen}>
                    <SheetContent side="left" className="w-64 p-0 safe-area-top safe-area-bottom safe-area-left selectable" style={{ zIndex: 10020 }}>
                      <SheetTitle className="sr-only">Admin Navigation</SheetTitle>
                      <AdminSidebar onNavigate={() => setAdminSidebarOpen(false)} />
                    </SheetContent>
                  </Sheet>
                  <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                    <Button variant="ghost" size="icon" onClick={() => setAdminSidebarOpen(true)}>
                      <Menu className="h-5 w-5" />
                    </Button>
                    <span className="text-sm font-semibold flex-1">Admin</span>
                    <Button variant="ghost" size="icon" onClick={() => navigate('/portal')}>
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </>
              )}
              {/* Mobile padding matches the header's px-4 above it — at p-1 the
                  content sat flush against the dialog edge while the header was
                  inset 16px, which read as a rendering fault. The dense admin
                  tables scroll in their own overflow-x-auto wrappers, so they
                  don't depend on this pane being edge-to-edge. */}
              <main className={cn("flex-1 min-h-0 overflow-auto", isMobile ? "p-4" : "p-6")}>
                {adminSubPath === '/' && <AdminDashboard />}
                {adminSubPath.startsWith('/analytics') && <AdminAnalytics />}
                {adminSubPath === '/users' && <AdminUsers />}
                {adminSubPath.startsWith('/users/') && (
                  <UserDetail userId={adminSubPath.replace('/users/', '')} />
                )}
                {adminSubPath === '/homes' && AdminHomes && <AdminHomes />}
                {adminSubPath.startsWith('/homes/') && AdminHomeDetail && (
                  <AdminHomeDetail homeId={adminSubPath.replace('/homes/', '')} />
                )}
                {adminSubPath === '/sessions' && <AdminSessions />}
                {adminSubPath === '/relays' && AdminRelays && <AdminRelays />}
                {adminSubPath.startsWith('/relays/') && AdminRelayDetail && (
                  <AdminRelayDetail userId={adminSubPath.replace('/relays/', '')} />
                )}
                {/* "Cloud Relays" became the general Relays page. Redirect the
                    old path — it's in bookmarks and older emails. */}
                {adminSubPath === '/enrollments' && (
                  <Navigate to="/portal/admin/relays?kind=cloud" replace />
                )}
                {/* Webhooks are scoped per home, so they now live on each home's
                    detail page rather than in a category of their own. Redirect
                    the old path — same reason as /enrollments above. */}
                {adminSubPath === '/webhooks' && (
                  <Navigate to="/portal/admin/homes" replace />
                )}

                {adminSubPath === '/deals' && <AdminDeals />}
                {adminSubPath === '/deals/homekit' && <AdminHomeKit />}
                {adminSubPath === '/deals/devices' && <AdminDevices />}
                {adminSubPath === '/deals/listings' && <AdminListings />}
                {adminSubPath === '/deals/active' && <AdminActiveDeals />}
                {adminSubPath === '/tasks' && <AdminTasks />}
                {adminSubPath === '/approvals' && <AdminApprovals />}
                {/* Traces merged into the log explorer — a trace is logs grouped by
                    trace_id. These paths stay routable so existing bookmarks and the
                    Reliability drill-ins keep working; AdminLogs opens on its Traces
                    view and rewrites the URL to /logs?view=traces. */}
                {(adminSubPath === '/traces' || adminSubPath === '/observability') && <AdminLogs />}
                {adminSubPath === '/reliability' && AdminReliability && <AdminReliability />}
                {/* Overview now also serves the old /infrastructure/pods path
                    (the standalone Pods page was merged into it). */}
                {(adminSubPath === '/infrastructure' || adminSubPath === '/infrastructure/pods') && AdminInfrastructure && <AdminInfrastructure />}
                {adminSubPath.startsWith('/infrastructure/pods/') && AdminInfrastructurePodDetail && (
                  <AdminInfrastructurePodDetail podName={adminSubPath.replace('/infrastructure/pods/', '')} />
                )}
                {adminSubPath === '/infrastructure/mqtt' && AdminInfrastructureMqtt && <AdminInfrastructureMqtt />}
                {adminSubPath === '/infrastructure/database' && AdminInfrastructureDatabase && <AdminInfrastructureDatabase />}
                {adminSubPath === '/logs' && <AdminLogs />}
                {/* Is something wrong right now, rather than what happened to
                    this request. A correlated incident is invisible in any
                    single-trace view, so it gets its own page. */}
                {adminSubPath === '/incidents' && AdminIncidents && <AdminIncidents />}
                {/* One trace, full width. The log explorer embeds the same
                    visualiser; this is for studying a journey without
                    losing room to the search around it. */}
                {(adminSubPath === '/trace' || adminSubPath.startsWith('/trace/'))
                  && <AdminTraceVisualiser />}
                {adminSubPath === '/debug' && (
                  <AdminDebugInfo
                    backgroundSettings={activeBackground}
                    isDarkBackground={isDarkBackground}
                  />
                )}
                {adminSubPath === '/debug/relay' && <AdminDebug tab="relay" />}
                {adminSubPath === '/debug/console' && <AdminDebug tab="console" />}
                {adminSubPath === '/debug/stats' && <AdminDebug tab="stats" />}
                {adminSubPath === '/debug/subscribers' && <AdminDebug tab="subscribers" />}
                {adminSubPath === '/debug/metrics' && <AdminMetrics />}
              </main>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Background Settings Dialog */}
      <BackgroundSettingsDialog
        open={backgroundSettingsOpen}
        onOpenChange={setBackgroundSettingsOpen}
        currentSettings={
          backgroundSettingsTarget?.type === 'room'
            ? bgTargetRoomLayout?.background
            : backgroundSettingsTarget?.type === 'home'
            ? bgTargetHomeLayout?.background
            : backgroundSettingsTarget?.type === 'collection'
            ? bgTargetCollectionLayout?.background
            : backgroundSettingsTarget?.type === 'collectionGroup'
            ? bgTargetGroupLayout?.background
            : backgroundSettingsTarget?.type === 'roomGroup'
            ? bgTargetRoomGroupLayout?.background
            : undefined
        }
        onSave={handleSaveBackgroundSettings}
        onSaveToAllHomes={homes.length > 1 ? handleSaveBackgroundToAllHomes : undefined}
        onSaveToAllRooms={rooms.length > 1 ? handleSaveBackgroundToAllRooms : undefined}
        onSaveToAllCollections={allCollections.length > 1 ? handleSaveBackgroundToAllCollections : undefined}
        onSaveToAllGroups={collectionPayload.groups?.length > 1 ? handleSaveBackgroundToAllGroups : undefined}
        entityName={backgroundSettingsTarget?.name}
        entityType={backgroundSettingsTarget?.type === 'collectionGroup' || backgroundSettingsTarget?.type === 'roomGroup' ? 'roomGroup' : backgroundSettingsTarget?.type}
        autoBackgroundsEnabled={autoBackgrounds}
        entityId={backgroundSettingsTarget?.id}
      />

      {/* Accessory Selection Dialog (free plan) */}
      <AccessorySelectionDialog
        open={accessorySelectionOpen}
        onSave={handleAccessorySelectionSave}
        limit={accessoryLimit || 10}
        allAccessories={allUnfilteredAccessories.length > 0 ? allUnfilteredAccessories : (allAccessoriesData || [])}
        homes={homes}
        initialSelection={includedAccessoryIds}
        initialServiceGroupSelection={includedServiceGroupIds}
        onCancel={handleCloseAccessorySelection}
        serviceGroups={allServiceGroupsData || []}
      />

      {/* Onboarding Overlay */}
      {showOnboarding && (
        <OnboardingOverlay
          isInMacApp={isInMacApp}
          isInMobileApp={isInMobileApp}
          onComplete={handleOnboardingComplete}
          onUpgradeStandard={handleUpgrade}
          userEmail={user?.email || ''}
          onInvalidateHomes={() => invalidateHomeKitCache('all')}
          cloudSignupsAvailable={cloudSignupsAvailable}
          accountType={accountType}
          initialStep={onboardingInitialStep}
          hasHomes={homes.length > 0}
          onAddHomeInSettings={handleAddHomeInSettings}
        />
      )}

      {/* Tutorial Walkthrough */}
      <TutorialDialog
        open={showTutorial}
        onOpenChange={(open) => { if (!open) handleTutorialComplete(); }}
        onComplete={handleTutorialComplete}
        onDemoActiveChange={setTutorialDemoActive}
      />
        </div>{/* close main container */}
    {/* Loading overlay */}
    <div
      role="status"
      aria-live="polite"
      // Always mounted so it can fade, so it must leave the a11y tree when
      // invisible — otherwise the live region announces the Refreshing/Connecting
      // swap to a screen reader with nothing on screen.
      aria-hidden={!isConnectingOverlay}
      className={cn(
        // touch-none + overscroll-contain stop a drag over the blur from chaining
        // to the scroller behind it. This div is a sibling of the app's scroll
        // container, not a child, so without them the page scrolls underneath.
        // Also `invisible` once faded, not just transparent: iOS 26 Safari
        // colours its bars by sampling the topmost paint at the page's edges,
        // and a transparent full-screen box at z 99999 is what it found —
        // read as black. `visibility` transitions discretely, so the fade
        // out still plays in full and the box only leaves at the end of it.
        "fixed inset-0 z-[99999] flex items-center justify-center backdrop-blur-sm bg-black/20 transition-[opacity,visibility] duration-300 touch-none overscroll-contain",
        isConnectingOverlay ? "opacity-100 visible" : "opacity-0 invisible pointer-events-none"
      )}>
      {/* Only while it is actually up: this box is always mounted so it can
          fade, and a dim registered for an invisible overlay would darken the
          canvas for the life of the page. See EdgeSampleSlivers. */}
      {isConnectingOverlay && <EdgeSampleSlivers dim={0.2} />}
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="h-8 w-8 animate-spin text-white" />
        <p className="text-white/80 text-sm">{isManualRefreshing ? 'Refreshing…' : 'Connecting…'}</p>
        {/* A determinate bar wherever we genuinely know the denominator. An
            indeterminate spinner over a refresh that can take many seconds
            gives no way to tell "working" from "wedged". */}
        {isManualRefreshing && refreshProgress.total > 0 && (
          <div className="flex flex-col items-center gap-1.5 w-44">
            <div className="h-1 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-white/70 transition-[width] duration-300 ease-out"
                style={{ width: `${Math.round((refreshProgress.done / refreshProgress.total) * 100)}%` }}
              />
            </div>
            <p className="text-white/50 text-[11px] tabular-nums">
              {refreshProgress.done} of {refreshProgress.total}
            </p>
          </div>
        )}
        <Button variant="ghost" size="sm" className="bg-white/10 text-white/60 hover:text-white hover:bg-white/20 mt-2" onClick={() => window.location.reload()}>
          <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
          Refresh page
        </Button>
      </div>
    </div>
    {/* Hard reload countdown */}
    {hardReloadCountdown !== null && (
      <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
        {/* Above this box's own backdrop, below the card — DOM order. */}
        <EdgeSampleSlivers dim={0.5} />
        <div className="bg-background border rounded-xl shadow-2xl p-6 mx-4 max-w-xs w-full text-center space-y-4">
          <RotateCcw className="h-8 w-8 text-primary mx-auto" />
          <div>
            <p className="font-semibold text-base">Hard Refresh</p>
            <p className="text-muted-foreground text-sm mt-1">Clearing cache and reloading in</p>
          </div>
          <p className="text-4xl font-bold tabular-nums text-primary">{hardReloadCountdown}</p>
          <Button variant="outline" className="w-full" onClick={cancelHardReload}>Cancel</Button>
        </div>
      </div>
    )}
    </BackgroundContext.Provider>
    </DashboardHistory>
    </DealsProvider>
    </VirtualAccessoryEditProvider>
    </PinnedTabsProvider>
    </DeveloperModeProvider>
    </LayoutEditProvider>
  );
};

export default Dashboard;
