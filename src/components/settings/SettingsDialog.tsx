import {
  useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode,
} from 'react';
import {
  Bell, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Cloud, CreditCard, Folder, Home as HomeIcon, Laptop, Link2,
  Palette, Plug, Plus, Router, User, X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { useNotificationMutes } from '@/hooks/useNotificationMutes';
import { useQuery } from '@apollo/client/react';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle,
} from '@/components/ui/dialog';
import { AgentIcon } from '@/components/icons/AgentIcon';
import { HomeStatusDot } from '@/components/layout/status/HomeConnectionSummary';
import { GET_MY_ENROLLMENTS } from '@/lib/graphql/queries';
import type {
  HomeKitHome, UserSettingsData, GetSettingsResponse, MyCloudManagedEnrollmentsResponse,
} from '@/lib/graphql/types';
import { ENROLLMENT_STEPS, enrollmentDisplayName, enrollmentStatusLine, enrollmentStep } from '@/lib/homes-list';
import { appVersionLabel } from '@/lib/app-version';
import { isCloudManagedHome } from '@/lib/camera-snapshot';
import { getCloud } from '@/lib/cloud';
import { config, isCommunity } from '@/lib/config';
import {
  HOME_PAGE_LABEL, canManageHome, resolveHomePage, visibleHomeSettingsSections, type HomePageId,
} from '@/lib/home-settings-sections';
import { isMQTTAvailable } from '@/lib/mqtt-bridge';
import { FREE_PLAN_NAME, PAID_PLAN_NAME, isPaidPlan } from '@/lib/plan';
import {
  DEFAULT_SETTINGS_TAB, SETTINGS_PAGE_META, SETTINGS_PAGE_TONE, resolveSettingsTab, settingsNav,
  PHONE_PLAN_PARENT, settingsPageLabel, settingsPhoneIndex, startupOnRelayPage, visibleSettingsTabs,
  type AnySettingsTab, type SettingsNavFlags, type SettingsSearchEntry, type SettingsTab as SettingsPage,
} from '@/lib/settings-nav';
import { accountInitials } from '@/lib/account-initials';
import { ACCOUNT_AVATAR_GRADIENT } from '@/lib/settings-tones';
import type { TabBarMode } from '@/lib/tab-bar-mode';
import { useAccountName } from '@/hooks/useAccountName';
import { invalidateHomeKitCache } from '@/hooks/useHomeKitData';
import { isLocalCapable } from '@/native/homekit-bridge';

import { AccountSection } from './AccountSection';
import { AppearanceSection } from './AppearanceSection';
import { CommunityRelaySection } from './CommunityRelaySection';
import { HelpSection, StartupGroup } from './HelpSection';
import { HomeDetailView } from './HomeDetailView';
import { useHomePages } from './home/useHomePages';
import { HomesSection } from './HomesSection';
import { IntegrationsSection } from './IntegrationsSection';
import { NotificationsSection } from './NotificationsSection';
import { SettingsSearch } from './SettingsSearch';
import { CrossHomeShareLinks, ShareLinkPage, useShareLinks } from './ShareLinks';
import { sharingLinkCount } from './sharing-list';
import {
  GROUPED_HEADING, SettingsCard, SettingsGroup, SettingsIconTile, SettingsLayoutProvider, SettingsNavRow, SettingsPageHeader,
  SettingsSwitchRow, type SettingsLayout,
} from './kit';

/**
 * A page Settings can be opened on. Includes the ids of pages that have since
 * been folded into others (`display`, `sharing`, `app`, `advanced`,
 * `api-access`, `webhooks`, `local-mode`), because links and older callers
 * still carry them — they resolve to where the thing now lives.
 */
export type SettingsTab = AnySettingsTab;

export interface SettingsDialogProps {
  /** Whether the server has said Homecast Agent is on for this account. */
  agentAvailable?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: SettingsTab;
  /**
   * With `initialTab: 'homes'`, open straight onto this home — the connection
   * popover's "Details" link lands on its Connection group this way. Read only
   * when the dialog opens.
   */
  initialHomeId?: string | null;
  // Account / billing
  accountType: string;
  usedAccessorySlots: number;
  accessoryLimit: number | null;
  userEmail: string | undefined;
  isInMacApp: boolean;
  isInMobileApp: boolean;
  pricing: { standard: { formatted: string } };
  handleUpgrade: () => Promise<void>;
  /** Subscribe in order to put a home on the cloud relay (Settings → Homes). */
  handleUpgradeForCloudRelay: () => Promise<void>;
  handleManageSubscription: () => Promise<void>;
  /** Which billing action (if any) is currently in flight — drives spinner + disable on Plan buttons. */
  billingBusy?: 'upgrade' | 'manage' | null;
  /** Where the user's active sub came from. Used by Plan to swap
   *  buttons + price labels for Apple-paid users in the web portal. */
  subscriptionSource?: 'stripe' | 'apple' | null;
  hasSubscription: boolean;
  cloudSignupsAvailable: boolean;
  isRelayCapable: () => boolean;
  setAccessorySelectionOpen: (open: boolean) => void;
  // Smart Deals — the account's master flag; the switch itself is on Plan
  showSmartDeals: boolean;
  settingsData: GetSettingsResponse | undefined;
  saveSettings: (updates: Partial<UserSettingsData>, settingName: string) => Promise<boolean>;
  // Display, offered on Appearance. The layout picker and the icon style
  // were retired before that page was: the dashboard still passes them, and
  // nothing offers them.
  hideInfoDevices: boolean;
  toggleHideInfoDevices: (value: boolean) => void;
  hideAccessoryCounts: boolean;
  toggleHideAccessoryCounts: (value: boolean) => void;
  groupByRoom: boolean;
  toggleGroupByRoom: (value: boolean) => void;
  showHomeStatus: boolean;
  toggleShowHomeStatus: (value: boolean) => void;
  // Style
  layoutMode: 'grid' | 'masonry';
  changeLayoutMode: (mode: 'grid' | 'masonry') => void;
  fullWidth: boolean;
  toggleFullWidth: (value: boolean) => void;
  compactMode: boolean;
  toggleCompactMode: (value: boolean) => void;
  tabBarMode: TabBarMode;
  changeTabBarMode: (mode: TabBarMode) => void;
  fontSize: 'small' | 'medium' | 'large';
  changeFontSize: (size: 'small' | 'medium' | 'large') => void;
  iconStyle: 'standard' | 'colourful';
  changeIconStyle: (style: 'standard' | 'colourful') => void;
  autoBackgrounds: boolean;
  toggleAutoBackgrounds: (value: boolean) => void;
  settingSaveError: string | null;
  // Developer
  developerMode: boolean;
  sendActivityLogs: boolean;
  toggleDeveloperMode: (value: boolean) => void;
  toggleSendActivityLogs: (value: boolean) => void;
  // Auth
  logout: () => void;
  resetAndUninstall?: () => Promise<void>;
  serverVersion: string | undefined;
  // Homes
  homes: HomeKitHome[];
  copyToClipboard: (text: string) => boolean;
  // Cloud relay
  cloudRelayPrefilledHome?: string;
  autoOpenEnroll?: boolean;
  // Mac app
  launchAtLogin: boolean;
  setLaunchAtLogin: (value: boolean) => void;
  launchAtLoginSupported: boolean;
  onReplayTutorial?: () => void;
  onReplaySetup?: () => void;
}

/**
 * A pane from the cloud package. Loosely typed on purpose: the host and the
 * package ship from two repos and are not always the same age, so a pane may
 * not take a prop this file passes yet — or may not carry `settingsKit`.
 */
type CloudPane = ComponentType<Record<string, unknown>> & {
  /** The pane is built from the settings kit: it draws its own page header,
   *  and (Plan) its own Smart Deals row. Absent on a package older than this. */
  settingsKit?: boolean;
};

type IconType = ComponentType<{ className?: string }>;

interface Selection {
  /** The page showing. */
  tab: SettingsPage;
  /** Within Homes: the home that is open. Null is the page for adding one. */
  homeId: string | null;
  /**
   * A home opens on its overview by default, including on a phone.
   */
  homePage: HomePageId | null;
  /**
   * Within Homes: a share link whose page is open — one of the home's, or,
   * with no home, a collection's from the list. Held here rather than by the
   * page so the phone's bar can name it and step back from it.
   */
  item: { key: string; title: string } | null;
  /** A group on the page to scroll to. */
  anchor?: string;
  /** Bumped on every navigation, so going to the same anchor twice scrolls twice. */
  nonce: number;
}

function planName(accountType: string): string | null {
  if (accountType === 'free') return FREE_PLAN_NAME;
  return isPaidPlan(accountType) ? PAID_PLAN_NAME : null;
}

/**
 * Settings.
 *
 * The homes, then every other page by name. One catalog (`lib/settings-nav`)
 * drives the desktop's menu, the phone's index and search, so the three
 * cannot disagree about what exists. Every page is built from the same kit
 * and draws its own header; this file only decides which page is showing and
 * hands it what it needs.
 *
 * A home is not one page but a few (`lib/home-settings-sections`): Overview,
 * Sharing, and one per feature. Nothing else in Settings opens from inside
 * another page.
 *
 * Two layouts. A desktop gets a menu beside the page, with every home listed
 * in it and the open home's pages under its name. A phone gets a full-screen
 * push stack: index → page, or index → a home's menu → one of its pages →
 * (a share link).
 */
export function SettingsDialog(props: SettingsDialogProps) {
  const {
    open, onOpenChange, initialTab, initialHomeId, developerMode, isInMacApp, isInMobileApp, isRelayCapable,
    showSmartDeals,
  } = props;

  // Cloud panes — resolved at render time (not module-load time) because
  // initCloud() is async and hasn't completed when static imports run.
  const cloud = getCloud();
  const PlanSection = (cloud?.PlanSection ?? null) as unknown as CloudPane | null;
  // The plan as the Account page states it. Absent on a cloud package older
  // than it, where Account keeps the row that leads to the Plan page.
  const PlanSummary = ((cloud as Record<string, unknown> | null)?.PlanSummary ?? null) as CloudPane | null;
  const SelfHostedRelaySection = (cloud?.SelfHostedRelaySection ?? null) as unknown as CloudPane | null;
  const AgentSection = (cloud?.AgentSection ?? null) as unknown as CloudPane | null;

  // Cloud only has a relay page on a Mac that can relay to Homecast. In
  // Community every device has one: the relay Mac's own details, or the relay
  // this device is connected to.
  const relayMac = isRelayCapable();
  const relayPage = isCommunity ? true : relayMac && !!SelfHostedRelaySection;
  const agentAvailable = !isCommunity && !!props.agentAvailable && !!AgentSection;
  const planPage = !!PlanSection;
  const [sel, setSel] = useState<Selection>({ tab: DEFAULT_SETTINGS_TAB, homeId: null, homePage: null, item: null, nonce: 0 });
  const shares = useShareLinks({ skip: !open });
  // Keep the editor and its way back in place if the last link is revoked.
  const collectionLinks = shares.collections.length > 0 || sel.tab === 'collection-links';
  const unmatchedLinks = shares.unmatched.length > 0 || sel.tab === 'unmatched-links';
  const flags = useMemo<SettingsNavFlags>(
    () => ({ isCommunity, developerMode, agentAvailable, relayPage, planPage, relayMac, collectionLinks, unmatchedLinks }),
    [developerMode, agentAvailable, relayPage, planPage, relayMac, collectionLinks, unmatchedLinks],
  );
  const flagsRef = useRef(flags);
  flagsRef.current = flags;
  const groups = useMemo(() => settingsNav(flags), [flags]);
  // On a phone, whoever is signed in heads the index and opens Account, so
  // Account is not also a row. Nobody to name: the index is the menu as it is.
  const accountName = useAccountName();
  const accountCard = !!(accountName || props.userEmail);
  const indexGroups = useMemo(() => settingsPhoneIndex(groups, accountCard), [groups, accountCard]);

  const isMobile = useIsMobile();
  const phone = !!isMobile;
  // Counts presses of "Add a home". Above zero the pop-ups are mounted, and
  // each change opens them again.
  const [addHome, setAddHome] = useState(0);
  // Phone only: whether the index is showing rather than a page.
  // A collapsed home still owns the overview on the right.
  const [collapsedHome, setCollapsedHome] = useState<string | null>(null);
  const [phoneIndex, setPhoneIndex] = useState(true);
  const [indexSearching, setIndexSearching] = useState(false);
  const searchActive = useRef(false);

  // Land where the opener asked, each time the dialog opens.
  //
  // Both layouts are seeded unconditionally rather than guarded on `isMobile`:
  // useIsMobile() starts undefined and resolves in an effect, so a guarded seed
  // loses the race on a phone and a deep link lands on the index. `phoneIndex`
  // is only ever read on the phone branch, so setting it on a desktop is inert.
  // A page asked for before it exists. Agent appears once the server has said
  // the account has it, and Plan once the cloud package has loaded — both can
  // land after Settings has opened. Until then the link falls back, and this
  // keeps what it asked for; it is dropped the moment you go anywhere yourself.
  const pendingTab = useRef<SettingsPage | null>(null);

  useEffect(() => {
    if (!open) return;
    const target = resolveSettingsTab(initialTab, flagsRef.current);
    const asked = initialTab && (Object.keys(SETTINGS_PAGE_META) as SettingsPage[]).includes(initialTab as SettingsPage)
      ? initialTab as SettingsPage
      : null;
    pendingTab.current = asked && asked !== target.tab ? asked : null;
    setSel(prev => ({
      tab: target.tab,
      homeId: target.tab === 'homes' && initialHomeId ? initialHomeId : null,
      homePage: target.tab === 'homes' && initialHomeId ? 'overview' : null,
      item: null,
      anchor: target.anchor,
      nonce: prev.nonce + 1,
    }));
    setCollapsedHome(null);
    setPhoneIndex(!initialTab);
    setIndexSearching(false);
    searchActive.current = false;
  }, [open, initialTab, initialHomeId]);

  // A page can stop existing under you — Agent switched off for the account,
  // Developer Mode turned off elsewhere. Fall back rather than show nothing.
  useEffect(() => {
    if (!visibleSettingsTabs(flags).includes(sel.tab)) {
      setSel(prev => ({ tab: DEFAULT_SETTINGS_TAB, homeId: null, homePage: null, item: null, nonce: prev.nonce + 1 }));
    }
  }, [flags, sel.tab]);

  // The page a link asked for has appeared: go there, as the link meant.
  useEffect(() => {
    const asked = pendingTab.current;
    if (!asked || !visibleSettingsTabs(flags).includes(asked)) return;
    pendingTab.current = null;
    setSel(prev => ({ tab: asked, homeId: null, homePage: null, item: null, nonce: prev.nonce + 1 }));
  }, [flags]);

  const navigate = useCallback<SettingsLayout['navigate']>((tab, target) => {
    // Adding a home is a pop-up over whatever is showing, not a page to go to.
    if (tab === 'homes' && target?.add) {
      setAddHome(count => count + 1);
      return;
    }
    pendingTab.current = null;
    setCollapsedHome(null);
    const resolved = resolveSettingsTab(tab, flagsRef.current);
    setSel(prev => ({
      tab: resolved.tab,
      homeId: resolved.tab === 'homes' ? target?.homeId ?? null : null,
      homePage: resolved.tab === 'homes' && tab === 'homes' ? target?.homePage ?? null : null,
      // Only for the page that was asked for: an item is that page's own.
      item: resolved.tab === tab ? target?.item ?? null : null,
      anchor: resolved.tab === tab ? target?.anchor : resolved.anchor,
      nonce: prev.nonce + 1,
    }));
    setPhoneIndex(false);
    setIndexSearching(false);
    searchActive.current = false;
  }, []);
  const layout = useMemo<SettingsLayout>(() => ({ phone, navigate }), [phone, navigate]);
  const pageLabel = (tab: SettingsPage) => settingsPageLabel(tab, flags);

  // Top of the page on arrival, or the group that was asked for. Pages mount
  // lazily and several fetch before they have groups to show, so the anchor is
  // looked for a few times rather than once.
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const scroller = contentRef.current;
    if (!scroller) return;
    if (!sel.anchor) {
      scroller.scrollTop = 0;
      return;
    }
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seek = () => {
      const target = Array.from(scroller.querySelectorAll<HTMLElement>('[data-settings-group]'))
        .find(el => el.dataset.settingsGroup === sel.anchor);
      if (target) {
        target.scrollIntoView?.({ block: 'start' });
        return;
      }
      if (++tries < 20) timer = setTimeout(seek, 100);
    };
    seek();
    return () => { if (timer) clearTimeout(timer); };
  }, [open, sel.tab, sel.homeId, sel.homePage, sel.item, sel.anchor, sel.nonce, phone, phoneIndex]);

  // Matched case-insensitively: home ids reach us from sources that disagree on
  // case (the relay and dashboard cache use uppercase, the cloud lowercase).
  // Resolving to nothing is a real state — a cloud-relay removal shrinks the
  // list under us — and falls back to the homes list rather than a blank pane.
  //
  // There is no page that lists the homes: the menu does that. So on a desktop,
  // Homes with nothing more specific asked for is the first home. The page
  // behind it still exists for what belongs to no one home: adding one, a
  // setup that is under way, and somewhere to be when there are none yet.
  const overviewAsked = !!sel.anchor || !!sel.item || !!props.autoOpenEnroll || !!props.cloudRelayPrefilledHome;
  // A phone's index lists the homes, so it only lands on one when one of a
  // home's pages was asked for without saying whose (a search result).
  const landingHome = (!phone || !!sel.homePage) && sel.tab === 'homes' && !sel.homeId && !overviewAsked
    ? props.homes[0] ?? null
    : null;
  const selectedHome = sel.tab === 'homes' && sel.homeId
    ? props.homes.find(h => h.id.toUpperCase() === sel.homeId!.toUpperCase()) ?? landingHome
    : landingHome;
  const selectedHomeRole = selectedHome?.role;
  const homeSections = useMemo(
    () => visibleHomeSettingsSections({
      isCommunity,
      developerMode,
      mqttBridgeAvailable: isMQTTAvailable(),
      canManageMembers: canManageHome(selectedHomeRole),
    }),
    [developerMode, selectedHomeRole],
  );
  const hasHomeLinks = !!selectedHome && sharingLinkCount(shares.groups, selectedHome.name) > 0;
  const homePages = useHomePages(selectedHome, homeSections, hasHomeLinks);
  const homePage: HomePageId | null = !selectedHome
    ? null
    : resolveHomePage(sel.homePage, homePages);

  // Smart Deals is one switch on Plan. The free plan carries deals, so there
  // it reads on and locked, with the way out beside it.
  const smartDeals = showSmartDeals && !isCommunity
    ? (() => {
        const locked = props.accountType === 'free';
        let enabled = true;
        if (!locked && props.settingsData?.settings?.data) {
          try {
            enabled = (JSON.parse(props.settingsData.settings.data) as UserSettingsData).smartDealsEnabled !== false;
          } catch { /* unreadable blob — the server's default is on */ }
        }
        return {
          enabled,
          locked,
          onChange: (checked: boolean) => { void props.saveSettings({ smartDealsEnabled: checked }, 'smartDealsEnabled'); },
          onUpgrade: () => { void props.handleUpgrade(); },
        };
      })()
    : null;

  const plan = isCommunity ? null : planName(props.accountType);
  const iconFor = (tab: SettingsPage): IconType => {
    switch (tab) {
      case 'homes': return HomeIcon;
      case 'collection-links': return Folder;
      case 'unmatched-links': return Link2;
      case 'appearance': return Palette;
      case 'notifications': return Bell;
      case 'account': return User;
      case 'help': return CircleHelp;
      case 'plan': return CreditCard;
      case 'integrations': return Plug;
      case 'agent': return AgentIcon as IconType;
      case 'self-hosted-relay': return relayMac ? Laptop : Router;
    }
  };

  // Open at Login is the Mac's own switch, so it is on the Mac's page where
  // there is one, and with the app's other switches where there is not.
  const showLaunchAtLogin = isInMacApp && props.launchAtLoginSupported;
  const startup = showLaunchAtLogin && startupOnRelayPage(flags)
    ? <StartupGroup launchAtLogin={props.launchAtLogin} setLaunchAtLogin={props.setLaunchAtLogin} />
    : null;

  const backFromLink = () => (selectedHome
    ? navigate('homes', { homeId: selectedHome.id, homePage: 'sharing' })
    : navigate(sel.tab));

  // What the Plan page and the Account page's summary of it are both given.
  const planProps = {
    developerMode,
    accountType: props.accountType,
    usedAccessorySlots: props.usedAccessorySlots,
    accessoryLimit: props.accessoryLimit,
    isInMacApp,
    isInMobileApp,
    pricing: props.pricing,
    handleUpgrade: props.handleUpgrade,
    handleManageSubscription: props.handleManageSubscription,
    billingBusy: props.billingBusy,
    subscriptionSource: props.subscriptionSource,
    hasSubscription: props.hasSubscription,
    isRelayCapable: props.isRelayCapable,
    setAccessorySelectionOpen: props.setAccessorySelectionOpen,
    smartDeals,
  };

  const renderPage = (): ReactNode => {
    switch (sel.tab) {
      case 'collection-links':
      case 'unmatched-links':
      case 'homes':
        if (sel.item) {
          return (
            <ShareLinkPage
              key={sel.item.key}
              parentTab={sel.tab}
              linkKey={sel.item.key}
              home={selectedHome ? { id: selectedHome.id, name: selectedHome.name } : null}
              developerMode={developerMode}
              onUnresolved={backFromLink}
            />
          );
        }
        if (sel.tab !== 'homes') {
          return (
            <CrossHomeShareLinks
              tab={sel.tab}
              items={sel.tab === 'collection-links' ? shares.collections : shares.unmatched}
              onOpen={(key, title) => navigate(sel.tab, { item: { key, title } })}
            />
          );
        }
        if (selectedHome) {
          return (
            <HomeDetailView
              // A different home is a different page: its own fetches, its own
              // open dialogs, nothing carried over from the last one.
              key={selectedHome.id}
              home={selectedHome}
              developerMode={developerMode}
              sections={homeSections}
              pages={homePages}
              page={homePage}
              onOpenPage={page => navigate('homes', { homeId: selectedHome.id, homePage: page })}
              cloudManaged={isCloudManagedHome(selectedHome, props.accountType)}
              onOpenShare={(key, title) => navigate('homes', { homeId: selectedHome.id, item: { key, title } })}
              onCloudRelayRemoved={() => {
                navigate('homes');
                // The homes list is served from the client-side HomeKit cache —
                // drop it so the removed home disappears immediately rather than
                // lingering until the TTL expires.
                invalidateHomeKitCache('homes');
              }}
            />
          );
        }
        return (
          <HomesSection
            homes={props.homes}
            prefilledHomeName={props.cloudRelayPrefilledHome}
            autoOpenEnroll={props.autoOpenEnroll}
            accountType={props.accountType}
            handleUpgradeForCloudRelay={props.handleUpgradeForCloudRelay}
            isInMacApp={isInMacApp}
            isInMobileApp={isInMobileApp}
            cloudSignupsAvailable={props.cloudSignupsAvailable}
            developerMode={developerMode}
            onSelectHome={homeId => navigate('homes', { homeId })}
          />
        );
      case 'appearance':
        return (
          <AppearanceSection
            fontSize={props.fontSize}
            changeFontSize={props.changeFontSize}
            compactMode={props.compactMode}
            toggleCompactMode={props.toggleCompactMode}
            tabBarMode={props.tabBarMode}
            changeTabBarMode={props.changeTabBarMode}
            groupByRoom={props.groupByRoom}
            toggleGroupByRoom={props.toggleGroupByRoom}
            hideAccessoryCounts={props.hideAccessoryCounts}
            toggleHideAccessoryCounts={props.toggleHideAccessoryCounts}
            showHomeStatus={props.showHomeStatus}
            toggleShowHomeStatus={props.toggleShowHomeStatus}
            hideInfoDevices={props.hideInfoDevices}
            toggleHideInfoDevices={props.toggleHideInfoDevices}
            autoBackgrounds={props.autoBackgrounds}
            toggleAutoBackgrounds={props.toggleAutoBackgrounds}
            fullWidth={props.fullWidth}
            toggleFullWidth={props.toggleFullWidth}
            settingSaveError={props.settingSaveError}
            isInMacApp={isInMacApp}
            isInMobileApp={isInMobileApp}
          />
        );
      case 'notifications':
        return <NotificationsSection homes={props.homes} />;
      case 'account':
        return (
          <AccountSection
            userEmail={props.userEmail}
            logout={props.logout}
            resetAndUninstall={props.resetAndUninstall}
            plan={planPage ? plan : null}
            planSummary={planPage && PlanSummary ? <PlanSummary {...planProps} /> : null}
          />
        );
      case 'help':
        return (
          <HelpSection
            developerMode={developerMode}
            toggleDeveloperMode={props.toggleDeveloperMode}
            sendActivityLogs={props.sendActivityLogs}
            toggleSendActivityLogs={props.toggleSendActivityLogs}
            settingSaveError={props.settingSaveError}
            serverVersion={props.serverVersion}
            onReplayTutorial={props.onReplayTutorial}
            onReplaySetup={props.onReplaySetup}
            showLaunchAtLogin={showLaunchAtLogin && !startupOnRelayPage(flags)}
            launchAtLogin={props.launchAtLogin}
            setLaunchAtLogin={props.setLaunchAtLogin}
            // Local Mode needs no configuring — it takes over when the relay
            // can't serve and steps back when it can. Its controls only exist
            // to override that, so they sit behind Developer Mode. Gated on
            // isLocalCapable() rather than isRelayCapable(): the device that
            // most needs this is an iPhone, which is deliberately not
            // relay-capable.
            showLocalMode={developerMode && isLocalCapable() && !isCommunity}
            resetAndUninstall={props.resetAndUninstall}
          />
        );
      case 'integrations':
        return (
          <IntegrationsSection
            homes={props.homes}
            copyToClipboard={props.copyToClipboard}
            accountType={props.accountType}
            developerMode={developerMode}
            // One app's own page is an item of this page, as a share link is
            // of a home's Sharing: the shell holds which, and steps back.
            openApp={sel.item}
            onOpenApp={(key, title) => navigate('integrations', { item: { key, title } })}
            onCloseApp={() => navigate('integrations')}
          />
        );
      case 'agent':
        return AgentSection ? (
          <AgentSection onUpgrade={props.accountType === 'free' ? () => navigate('plan') : undefined} />
        ) : null;
      case 'plan':
        if (!PlanSection) return null;
        return (
          <div className="space-y-6">
            {!PlanSection.settingsKit && (
              <SettingsPageHeader
                title={SETTINGS_PAGE_META.plan.label}
                description={SETTINGS_PAGE_META.plan.description}
              />
            )}
            <PlanSection {...planProps} summaryOnAccount={!!PlanSummary} />
            {/* A cloud package older than this page has no Smart Deals row of
                its own, and the switch has left Display — so until the package
                catches up, the switch is drawn here rather than nowhere. */}
            {!PlanSection.settingsKit && smartDeals && (
              <SettingsGroup title="Included with your plan" id="included">
                <SettingsSwitchRow
                  title="Smart Deals"
                  description={(
                    <>
                      Personalised deals on your accessories
                      {smartDeals.locked && (
                        <>
                          {' · '}
                          <button type="button" className="text-primary hover:underline" onClick={smartDeals.onUpgrade}>
                            Upgrade to turn off
                          </button>
                        </>
                      )}
                    </>
                  )}
                  checked={smartDeals.locked || smartDeals.enabled}
                  disabled={smartDeals.locked}
                  onChange={smartDeals.onChange}
                  failed={props.settingSaveError === 'smartDealsEnabled'}
                />
              </SettingsGroup>
            )}
          </div>
        );
      case 'self-hosted-relay':
        if (isCommunity) {
          return (
            <div className="space-y-6">
              <CommunityRelaySection copyToClipboard={props.copyToClipboard} />
              {startup}
            </div>
          );
        }
        // Not just "is the component present" — the nav already requires a
        // relay-capable Mac, and Community never reaches this branch.
        if (!SelfHostedRelaySection) return null;
        return (
          <div className="space-y-6">
            {!SelfHostedRelaySection.settingsKit && (
              <SettingsPageHeader
                title={SETTINGS_PAGE_META['self-hosted-relay'].label}
                description={SETTINGS_PAGE_META['self-hosted-relay'].description}
              />
            )}
            <SelfHostedRelaySection accountType={props.accountType} />
            {startup}
          </div>
        );
    }
  };

  const page = <SettingsLayoutProvider value={layout}>{renderPage()}</SettingsLayoutProvider>;

  const pickSearchResult = (entry: SettingsSearchEntry) =>
    navigate(entry.tab, { anchor: entry.anchor, homePage: entry.homePage, add: entry.add });

  // ---- Desktop: rail + page -------------------------------------------------

  const railRow = (active: boolean) => cn(
    'mx-2 flex w-[calc(100%-1rem)] items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm text-foreground transition-colors',
    // Darker than the menu's own grey, which `bg-muted` no longer is.
    active ? 'bg-foreground/[0.08] font-medium' : 'hover:bg-foreground/[0.04]',
  );

  // A share link is opened from its home's Sharing page, and is still there.
  const railHomePage: HomePageId | null = sel.item ? 'sharing' : homePage;

  const desktop = (
    <>
      {/* The bar and the menu are a shade darker than the page, as a Mac's
          own Settings draws its sidebar. */}
      <div className="flex shrink-0 items-center gap-4 border-b bg-muted/50 py-3 pl-5 pr-3">
        <DialogTitle className="text-base font-semibold">Settings</DialogTitle>
        <SettingsSearch
          flags={flags}
          onPick={pickSearchResult}
          onActiveChange={active => { searchActive.current = active; }}
          className="ml-auto w-72"
        />
        <DialogClose
          className="rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </DialogClose>
      </div>
      <div className="flex min-h-0 flex-1">
        {/* Fixed width: the dialog's width is fixed too, so a menu that grew
            would take it out of the page and make the page jump. */}
        {/* Narrower below a wide window: between the phone layout and a
            full-size dialog the rail took a third of the width, and every
            page beside it was cramped. */}
        <nav aria-label="Settings" className="w-[12.5rem] shrink-0 overflow-y-auto border-r bg-muted/50 pb-3 lg:w-[15.25rem]" data-testid="settings-rail">
          {groups.map(group => (
            <div key={group.id}>
              {group.label ? (
                <p className="px-[1.125rem] pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {group.label}
                </p>
              ) : (
                // A group without a heading is set apart by space alone:
                // the tiles' colours already tell the rows apart.
                <div aria-hidden="true" className="h-4" />
              )}
              {group.items.map(item => {
                const Icon = iconFor(item.id);
                if (item.id === 'homes') {
                  return (
                    <div key={item.id}>
                      {/* Every home, always. The dot is the dashboard's own
                          status for that home. */}
                      {props.homes.map(home => {
                        const selected = selectedHome?.id === home.id;
                        const open = selected && collapsedHome !== home.id;
                        const activeHome = selected && railHomePage === 'overview';
                        const Chevron = open ? ChevronDown : ChevronRight;
                        return (
                          <div key={home.id}>
                            <button
                              type="button"
                              onClick={() => {
                                navigate('homes', { homeId: home.id });
                                if (open) setCollapsedHome(home.id);
                              }}
                              aria-current={activeHome ? 'page' : undefined}
                              aria-expanded={open}
                              data-testid="settings-home-row"
                              className={cn(railRow(activeHome), open && !activeHome && 'font-medium text-foreground')}
                            >
                              <SettingsIconTile tone={SETTINGS_PAGE_TONE.homes} size="rail"><HomeIcon /></SettingsIconTile>
                              <span className="min-w-0 flex-1 truncate">{home.name}</span>
                              {/* The dashboard's own status for the home, after its name. */}
                              <span className="flex h-4 w-2 shrink-0 items-center justify-center">
                                <HomeStatusDot home={home} />
                              </span>
                              {home.role && home.role !== 'owner' && (
                                <span className="shrink-0 text-[11px] font-normal text-muted-foreground">Shared</span>
                              )}
                              <Chevron className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
                            </button>
                            {/* The open home's pages, under its name. Only the
                                open one: every home's at once would be the long
                                list this replaced. */}
                            {open && (
                              <div role="group" aria-label={`${home.name} settings`} data-testid="settings-home-pages">
                                {homePages.filter(page => page !== 'overview').map(page => {
                                  const active = railHomePage === page;
                                  return (
                                    <button
                                      key={page}
                                      type="button"
                                      onClick={() => navigate('homes', { homeId: home.id, homePage: page })}
                                      aria-current={active ? 'page' : undefined}
                                      data-testid={`settings-home-page-${page}`}
                                      className={cn(railRow(active), 'py-1 pl-[2.875rem]', !active && 'text-muted-foreground')}
                                    >
                                      <span className="min-w-0 flex-1 truncate">{HOME_PAGE_LABEL[page]}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      <SetupIndexRows
                        enabled={!isCommunity && isPaidPlan(props.accountType)}
                        row={(key, label, value) => (
                          <button key={key} type="button" title={value} onClick={() => navigate('homes', { anchor: 'setup' })} className={railRow(false)}>
                            <SettingsIconTile tone={SETTINGS_PAGE_TONE.homes} size="rail"><Cloud /></SettingsIconTile>
                            <span className="min-w-0 flex-1 truncate">{label}</span>
                            <span className="shrink-0 text-[11px] font-normal text-muted-foreground">Setting up</span>
                          </button>
                        )}
                      />
                      <button
                        type="button"
                        data-testid="settings-add-home"
                        onClick={() => navigate('homes', { add: true })}
                        className={railRow(false)}
                      >
                        <span className="flex h-[1.375rem] w-[1.375rem] shrink-0 items-center justify-center text-primary" aria-hidden="true">
                          <Plus className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1 truncate">Add a home</span>
                      </button>
                    </div>
                  );
                }
                const active = sel.tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={railRow(active)}
                  >
                    <SettingsIconTile tone={SETTINGS_PAGE_TONE[item.id]} size="rail"><Icon /></SettingsIconTile>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {/* The plan's name beside Plan, as the phone's card says it. */}
                    {item.id === 'plan' && plan && (
                      <span className="shrink-0 text-[11px] font-normal text-muted-foreground" data-testid="settings-rail-plan">{plan}</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div ref={contentRef} className="min-w-0 flex-1 overflow-y-auto" data-testid="settings-page">
          {/* A column, not the window's width: a row's name and its control
              are one thing, and a wide card pulls them apart. */}
          <div className="max-w-[40rem] p-5 lg:p-6">{page}</div>
        </div>
      </div>
    </>
  );

  // Phone navigation goes from the home overview to its pages and then individual links.
  const phoneTitle = sel.item?.title
    || (selectedHome ? (homePage && homePage !== 'overview' ? HOME_PAGE_LABEL[homePage] : selectedHome.name) : pageLabel(sel.tab));
  // A connected app's own page, which the app itself heads.
  const appItem = sel.tab === 'integrations' && !!sel.item;
  const phoneBack = appItem
    ? { label: SETTINGS_PAGE_META.integrations.label, go: () => navigate('integrations') }
    : sel.item
    ? { label: selectedHome ? HOME_PAGE_LABEL.sharing : pageLabel(sel.tab), go: backFromLink }
    : selectedHome && homePage && homePage !== 'overview'
      ? { label: selectedHome.name, go: () => navigate('homes', { homeId: selectedHome.id }) }
      // Plan opens from Account when the index is headed by the account card.
      : sel.tab === 'plan' && accountCard
        ? { label: SETTINGS_PAGE_META[PHONE_PLAN_PARENT].label, go: () => navigate(PHONE_PLAN_PARENT) }
        // The index lists the homes, so that is one step up from a home's menu.
        : { label: 'Settings', go: () => setPhoneIndex(true) };

  // A home's own menu: the home, before any one of its pages.
  const phoneHomeMenu = phone && !!selectedHome && homePage === 'overview' && !sel.item;

  const indexValue = (tab: SettingsPage): ReactNode => {
    switch (tab) {
      case 'appearance': return `${props.fontSize.charAt(0).toUpperCase()}${props.fontSize.slice(1)} text`;
      case 'notifications': return <NotificationsSummary />;
      case 'plan': return plan;
      case 'help': return (window as Window & { homecastAppVersion?: string }).homecastAppVersion
        ?? appVersionLabel(window)
        ?? (config.version !== 'dev' ? config.version : null);
      default: return null;
    }
  };

  const addHomeMark = (
    <span className="flex h-[1.875rem] w-[1.875rem] shrink-0 items-center justify-center text-primary" aria-hidden="true">
      <Plus className="h-5 w-5" />
    </span>
  );

  const phoneIndexView = (
    <div className="px-4 pb-[calc(1.5rem+var(--safe-area-bottom,0px))]" data-testid="settings-index">
      <h1 className="pb-3 pt-1 text-3xl font-bold tracking-tight" aria-hidden="true">Settings</h1>
      <SettingsSearch flags={flags} onPick={pickSearchResult} inline onActiveChange={active => { searchActive.current = active; setIndexSearching(active); }} />
      {!indexSearching && (
        <div className="mt-5 space-y-6">
          {accountCard && (
            <button
              type="button"
              onClick={() => navigate('account')}
              data-testid="settings-index-account"
              className="flex w-full items-center gap-3.5 rounded-2xl bg-card px-3.5 py-3 text-left transition-colors active:bg-muted/60"
            >
              <span
                aria-hidden="true"
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-xl font-semibold text-white"
                style={{ backgroundImage: ACCOUNT_AVATAR_GRADIENT }}
              >
                {accountInitials(accountName, props.userEmail ?? '')}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block [overflow-wrap:anywhere] text-lg font-semibold leading-snug" data-testid="settings-index-account-name">
                  {accountName || props.userEmail}
                </span>
                <span className="block min-w-0 text-sm text-muted-foreground" data-testid="settings-index-account-detail">
                  {accountName && props.userEmail && <span className="block [overflow-wrap:anywhere]">{props.userEmail}</span>}
                  {plan && <span className="block">{plan} plan</span>}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" aria-hidden="true" />
            </button>
          )}
          {indexGroups.map(group => (
            <div key={group.id}>
              {group.label && <p className={cn(GROUPED_HEADING, 'px-4 pb-1.5')}>{group.label}</p>}
              <SettingsCard>
                {group.items.flatMap(item => {
                  const Icon = iconFor(item.id);
                  if (item.id !== 'homes') {
                    return [
                      <SettingsNavRow
                        key={item.id}
                        // Account's card has the plain id; as a row it is the row.
                        testId={item.id === 'account' ? 'settings-index-account-row' : `settings-index-${item.id}`}
                        tone={SETTINGS_PAGE_TONE[item.id]}
                        icon={<Icon />}
                        label={item.label}
                        value={indexValue(item.id)}
                        onClick={() => navigate(item.id)}
                      />,
                    ];
                  }
                  return [
                    ...props.homes.map(home => (
                      <SettingsNavRow
                        key={home.id}
                        testId="settings-index-home"
                        tone={SETTINGS_PAGE_TONE.homes}
                        icon={<HomeIcon />}
                        label={home.name}
                        value={<HomeStatusDot home={home} withLabel />}
                        onClick={() => navigate('homes', { homeId: home.id })}
                      />
                    )),
                    <SetupIndexRows
                      key="setup"
                      enabled={!isCommunity && isPaidPlan(props.accountType)}
                      row={(key, label, value) => (
                        <SettingsNavRow
                          key={key}
                          tone="cyan"
                          icon={<Cloud />}
                          label={label}
                          value={value}
                          onClick={() => navigate('homes', { anchor: 'setup' })}
                        />
                      )}
                    />,
                    // An action, not a page: in the accent colour, with no arrow.
                    <SettingsNavRow
                      key="homes"
                      testId="settings-index-add-home"
                      action
                      leading={addHomeMark}
                      label="Add a home"
                      onClick={() => navigate('homes', { add: true })}
                    />,
                  ];
                })}
              </SettingsCard>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const phoneView = (
    <>
      <div
        className="relative flex shrink-0 items-center justify-between px-2 pb-1"
        style={{ paddingTop: 'calc(var(--safe-area-top, 0px) + var(--mac-app-inset, 0px) + 0.375rem)' }}
      >
        {phoneIndex ? <span /> : (
          <button
            type="button"
            onClick={phoneBack.go}
            className="flex h-9 items-center gap-0.5 rounded-lg pl-1 pr-2 text-sm text-primary active:bg-muted/60"
          >
            <ChevronLeft className="h-5 w-5" />
            {phoneBack.label}
          </button>
        )}
        <DialogTitle
          className={cn(
            'pointer-events-none absolute inset-x-24 bottom-1 flex h-9 items-center justify-center text-sm font-semibold',
            // The index has its own large title, and a home's menu is headed
            // by the home itself; the bar names every other page.
            (phoneIndex || phoneHomeMenu || appItem) && 'sr-only',
          )}
        >
          <span className="truncate">{phoneIndex ? 'Settings' : phoneTitle}</span>
        </DialogTitle>
        <DialogClose className="flex h-9 items-center rounded-lg px-2 text-sm font-semibold text-primary active:bg-muted/60">
          Done
        </DialogClose>
      </div>
      <div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto" data-testid="settings-page">
        {phoneIndex
          ? phoneIndexView
          : <div className="px-4 pb-[calc(1.5rem+var(--safe-area-bottom,0px))] pt-2">{page}</div>}
      </div>
    </>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        ownsThemeColor={phone}
        // The search field takes the first Escape to clear itself; the dialog
        // only closes on one pressed with nothing typed.
        onEscapeKeyDown={e => { if (searchActive.current) e.preventDefault(); }}
        // Focus goes to the dialog, not to its first control: that is the
        // search field, and focusing it raises the keyboard over the index on
        // a phone and draws a ring nobody asked for on a desktop.
        onOpenAutoFocus={e => { e.preventDefault(); (e.currentTarget as HTMLElement | null)?.focus(); }}
        className={cn(
          // `settings-grouped`: the grey page and white cards of iOS's own
          // Settings (index.css), on a phone and a desktop alike.
          'settings-grouped flex flex-col gap-0 overflow-hidden p-0',
          phone
            ? '!h-[100dvh] !max-h-[100dvh] !w-[100vw] !max-w-[100vw] !rounded-none border-0'
            : 'h-[min(47.5rem,calc(100dvh-4rem))] w-[calc(100vw-2rem)] max-w-[65rem] sm:max-w-[65rem]',
          'focus:outline-none',
        )}
        style={{ zIndex: 10010 }}
      >
        <DialogDescription className="sr-only">Your homes, and every other setting: appearance, notifications, plan, account and help</DialogDescription>
        <SettingsLayoutProvider value={layout}>
          {/* The phone sheet keeps the dialog's own opaque background and adds
              no tint of its own: a translucent sheet lets the dashboard show
              through, and iOS Safari colours its bars from this surface's plain
              background-color — a tint layered inside would leave the bars a
              different colour from the sheet between them. Its grey comes from
              `settings-grouped` changing what that one background-color is. */}
          {phone ? phoneView : desktop}
          {/* The ways to add a home, and the setup that follows, over whatever
              page is showing. Mounted on the first press: it asks the server
              about enrolments, which nothing needs until then. */}
          {addHome > 0 && (
            <HomesSection
              dialogsOnly
              openChooser={addHome}
              homes={props.homes}
              accountType={props.accountType}
              handleUpgradeForCloudRelay={props.handleUpgradeForCloudRelay}
              isInMacApp={isInMacApp}
              isInMobileApp={isInMobileApp}
              cloudSignupsAvailable={props.cloudSignupsAvailable}
              developerMode={developerMode}
              onSelectHome={homeId => navigate('homes', { homeId })}
            />
          )}
        </SettingsLayoutProvider>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A row on the phone index for each home still being set up on the cloud
 * relay — "Step 2 of 3 · Relay accepts" — so an unfinished setup is one tap
 * from the index rather than something to remember is waiting on Homes.
 *
 * Reads the enrolments from the cache the Homes page fills, and fetches only
 * if nothing has yet. Only a paying account can have one.
 */
function SetupIndexRows({ enabled, row }: {
  enabled: boolean;
  row: (key: string, label: string, value: string) => ReactNode;
}) {
  const { data } = useQuery<MyCloudManagedEnrollmentsResponse>(GET_MY_ENROLLMENTS, { skip: !enabled });
  const unfinished = (data?.myCloudManagedEnrollments ?? []).filter(e => e.status !== 'active');
  return (
    <>
      {unfinished.map(enrollment => {
        const step = enrollmentStep(enrollment);
        return row(
          `setup-${enrollment.id}`,
          enrollmentDisplayName(enrollment),
          step === null
            ? enrollmentStatusLine(enrollment)
            : `Step ${step + 1} of ${ENROLLMENT_STEPS.length} · ${ENROLLMENT_STEPS[step]}`,
        );
      })}
    </>
  );
}

/** "On · 2 silenced" — this device's notification standing, for the phone index. */
function NotificationsSummary() {
  const { fingerprint, deviceMuted, myMutes } = useNotificationMutes();
  // A browser has no push, so there is nothing to summarise.
  if (!fingerprint) return null;
  if (deviceMuted) return <>Off</>;
  const silenced = myMutes.filter(mute => mute.scope !== 'device').length;
  return <>{silenced > 0 ? `On · ${silenced} silenced` : 'On'}</>;
}
