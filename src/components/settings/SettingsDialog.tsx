import {
  useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode,
} from 'react';
import {
  Bell, ChevronLeft, ChevronRight, Cloud, CreditCard, Home as HomeIcon, Laptop,
  Plug, Plus, Router, Type, User, Wrench, X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { useNotificationMutes } from '@/hooks/useNotificationMutes';
import { useQuery } from '@apollo/client/react';
import { useAuth } from '@/contexts/AuthContext';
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
import { canManageHome, visibleHomeSettingsSections } from '@/lib/home-settings-sections';
import { isMQTTAvailable } from '@/lib/mqtt-bridge';
import { FREE_PLAN_NAME, PAID_PLAN_NAME, isPaidPlan } from '@/lib/plan';
import {
  DEFAULT_SETTINGS_TAB, SETTINGS_PAGE_META, SETTINGS_PARENT, isSubTab, resolveSettingsTab, settingsNav,
  settingsPageLabel, topTabOf, visibleSettingsTabs, visibleSubTabs,
  type AnySettingsTab, type SettingsNavFlags, type SettingsTab as SettingsPage,
} from '@/lib/settings-nav';
import type { TabBarMode } from '@/lib/tab-bar-mode';
import { invalidateHomeKitCache } from '@/hooks/useHomeKitData';
import { isLocalCapable } from '@/native/homekit-bridge';

import { AccountSection } from './AccountSection';
import { AdvancedSection, type AdvancedPageLink } from './AdvancedSection';
import { AppearanceSection } from './AppearanceSection';
import { CommunityRelaySection } from './CommunityRelaySection';
import { HomeDetailView } from './HomeDetailView';
import { HomesSection } from './HomesSection';
import { IntegrationsSection } from './IntegrationsSection';
import { NotificationsSection } from './NotificationsSection';
import { SettingsSearch } from './SettingsSearch';
import { ShareLinkPage } from './ShareLinks';
import {
  SettingsGroup, SettingsLayoutProvider, SettingsPageHeader, SettingsSwitchRow, type SettingsLayout,
} from './kit';

/**
 * A page Settings can be opened on. Includes the ids of pages that have since
 * been folded into others (`display`, `sharing`, `app`, `api-access`,
 * `webhooks`, `local-mode`), because links and older callers still carry them
 * — they resolve to where the thing now lives.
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
  // Display. Only text size, compact tiles and automatic backgrounds are
  // offered (Appearance); the rest are fixed at their defaults where stored
  // settings are read, and stay in the props because the dashboard passes them.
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
  /** The page showing: one of the rail's, or one that opens from inside one. */
  tab: SettingsPage;
  /** Within Homes: the home whose page is open. Null is the list. */
  homeId: string | null;
  /**
   * Within Homes: a share link whose page is open — one of the home's, or,
   * with no home, a collection's from the list. Held here rather than by the
   * page so the phone's bar can name it and step back from it.
   */
  item: { key: string; title: string } | null;
  /** A group on the page to scroll to. */
  anchor?: string;
  /** Within Homes, with no home: adding one was asked for. */
  adding?: boolean;
  /** Bumped on every navigation, so going to the same anchor twice scrolls twice. */
  nonce: number;
}

function planName(accountType: string): string | null {
  if (accountType === 'free') return FREE_PLAN_NAME;
  return isPaidPlan(accountType) ? PAID_PLAN_NAME : null;
}

function initialsOf(name: string | null | undefined, email: string): string {
  const parts = (name?.trim() || email).split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0]?.slice(0, 2) ?? '';
  return letters.toUpperCase();
}

/**
 * Settings.
 *
 * The homes, then four pages about you: Appearance, Notifications, Account and
 * Advanced. One catalog (`lib/settings-nav`) drives the desktop rail, the
 * phone's index and search, so the three cannot disagree about what exists.
 * Every page is built from the same kit and draws its own header; this file
 * only decides which page is showing and hands it what it needs.
 *
 * Two layouts. A desktop gets a rail beside the page, with every home listed in
 * it — a home is the thing people come here for. A phone gets a full-screen
 * push stack: index → page → (a home, or a page inside the page: Plan,
 * Integrations, Agent, the relay page) → (a share link).
 */
export function SettingsDialog(props: SettingsDialogProps) {
  const {
    open, onOpenChange, initialTab, initialHomeId, developerMode, isInMacApp, isInMobileApp, isRelayCapable,
    showSmartDeals,
  } = props;
  const { user } = useAuth();

  // Cloud panes — resolved at render time (not module-load time) because
  // initCloud() is async and hasn't completed when static imports run.
  const cloud = getCloud();
  const PlanSection = (cloud?.PlanSection ?? null) as unknown as CloudPane | null;
  const SelfHostedRelaySection = (cloud?.SelfHostedRelaySection ?? null) as unknown as CloudPane | null;
  const AgentSection = (cloud?.AgentSection ?? null) as unknown as CloudPane | null;

  // Cloud only has a relay page on a Mac that can relay to Homecast. In
  // Community every device has one: the relay Mac's own details, or the relay
  // this device is connected to.
  const relayMac = isRelayCapable();
  const relayPage = isCommunity ? true : relayMac && !!SelfHostedRelaySection;
  const agentAvailable = !isCommunity && !!props.agentAvailable && !!AgentSection;
  const planPage = !!PlanSection;
  const flags = useMemo<SettingsNavFlags>(
    () => ({ isCommunity, developerMode, agentAvailable, relayPage, planPage, relayMac }),
    [developerMode, agentAvailable, relayPage, planPage, relayMac],
  );
  const flagsRef = useRef(flags);
  flagsRef.current = flags;
  const groups = useMemo(() => settingsNav(flags), [flags]);

  const isMobile = useIsMobile();
  const phone = !!isMobile;
  const [sel, setSel] = useState<Selection>({ tab: DEFAULT_SETTINGS_TAB, homeId: null, item: null, nonce: 0 });
  // Phone only: whether the index is showing rather than a page.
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
      item: null,
      anchor: target.anchor,
      nonce: prev.nonce + 1,
    }));
    setPhoneIndex(!initialTab);
    setIndexSearching(false);
    searchActive.current = false;
  }, [open, initialTab, initialHomeId]);

  // A page can stop existing under you — Agent switched off for the account,
  // Developer Mode turned off elsewhere. Fall back rather than show nothing.
  useEffect(() => {
    if (!visibleSettingsTabs(flags).includes(sel.tab)) {
      setSel(prev => ({ tab: DEFAULT_SETTINGS_TAB, homeId: null, item: null, nonce: prev.nonce + 1 }));
    }
  }, [flags, sel.tab]);

  // The page a link asked for has appeared: go there, as the link meant.
  useEffect(() => {
    const asked = pendingTab.current;
    if (!asked || !visibleSettingsTabs(flags).includes(asked)) return;
    pendingTab.current = null;
    setSel(prev => ({ tab: asked, homeId: null, item: null, nonce: prev.nonce + 1 }));
  }, [flags]);

  const navigate = useCallback<SettingsLayout['navigate']>((tab, target) => {
    pendingTab.current = null;
    const resolved = resolveSettingsTab(tab, flagsRef.current);
    setSel(prev => ({
      tab: resolved.tab,
      homeId: resolved.tab === 'homes' ? target?.homeId ?? null : null,
      // Only for the page that was asked for: an item is that page's own.
      item: resolved.tab === tab ? target?.item ?? null : null,
      anchor: resolved.tab === tab ? target?.anchor : resolved.anchor,
      adding: resolved.tab === 'homes' && tab === 'homes' && !!target?.add,
      nonce: prev.nonce + 1,
    }));
    setPhoneIndex(false);
    setIndexSearching(false);
    searchActive.current = false;
  }, []);
  const layout = useMemo<SettingsLayout>(() => ({ phone, navigate }), [phone, navigate]);
  // A page inside another knows its way back: the header's breadcrumb on a
  // desktop reads it, so the cloud package's pages say where they are too.
  const parentTab = isSubTab(sel.tab) ? SETTINGS_PARENT[sel.tab] : null;
  const pageLayout = useMemo<SettingsLayout>(
    () => (parentTab
      ? { ...layout, parent: { label: SETTINGS_PAGE_META[parentTab].label, go: () => navigate(parentTab) } }
      : layout),
    [layout, parentTab, navigate],
  );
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
  }, [open, sel.tab, sel.homeId, sel.item, sel.anchor, sel.nonce, phone, phoneIndex]);

  // Matched case-insensitively: home ids reach us from sources that disagree on
  // case (the relay and dashboard cache use uppercase, the cloud lowercase).
  // Resolving to nothing is a real state — a cloud-relay removal shrinks the
  // list under us — and falls back to the homes list rather than a blank pane.
  //
  // There is no page that lists the homes: the menu does that. So on a desktop,
  // Homes with nothing more specific asked for is the first home. The page
  // behind it still exists for what belongs to no one home: adding one, a
  // setup that is under way, and somewhere to be when there are none yet.
  const overviewAsked = !!sel.adding || !!sel.anchor || !!sel.item || !!props.autoOpenEnroll || !!props.cloudRelayPrefilledHome;
  const landingHome = !phone && sel.tab === 'homes' && !sel.homeId && !overviewAsked ? props.homes[0] ?? null : null;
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
      case 'appearance': return Type;
      case 'notifications': return Bell;
      case 'account': return User;
      case 'advanced': return Wrench;
      case 'plan': return CreditCard;
      case 'integrations': return Plug;
      case 'agent': return AgentIcon as IconType;
      case 'self-hosted-relay': return relayMac ? Laptop : Router;
    }
  };

  // The pages that open from Advanced, as rows on it.
  const advancedPages: AdvancedPageLink[] = visibleSubTabs(flags)
    .filter(tab => SETTINGS_PARENT[tab] === 'advanced')
    .map(tab => ({ id: tab, label: pageLabel(tab), icon: iconFor(tab), onOpen: () => navigate(tab) }));

  // Back from a share link: to the home it is one of, or, for a collection's,
  // to Account, where the links that are no one home's are listed.
  const backFromLink = () => (selectedHome ? navigate('homes', { homeId: selectedHome.id }) : navigate('account'));

  const renderPage = (): ReactNode => {
    switch (sel.tab) {
      case 'homes':
        if (sel.item) {
          return (
            <ShareLinkPage
              key={sel.item.key}
              linkKey={sel.item.key}
              home={selectedHome ? { id: selectedHome.id, name: selectedHome.name } : null}
              developerMode={developerMode}
              onUnresolved={backFromLink}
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
              cloudManaged={isCloudManagedHome(selectedHome, props.accountType)}
              // One step up from a home is the phone's index, which lists
              // them. A desktop has the homes beside the page already, so
              // "Homes" in its breadcrumb is a label and leads nowhere.
              onBack={phone ? () => setPhoneIndex(true) : undefined}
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
            openChooser={sel.adding ? sel.nonce : 0}
          />
        );
      case 'appearance':
        return (
          <AppearanceSection
            fontSize={props.fontSize}
            changeFontSize={props.changeFontSize}
            compactMode={props.compactMode}
            toggleCompactMode={props.toggleCompactMode}
            autoBackgrounds={props.autoBackgrounds}
            toggleAutoBackgrounds={props.toggleAutoBackgrounds}
            settingSaveError={props.settingSaveError}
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
            plan={flags.planPage && !isCommunity ? { name: plan } : null}
          />
        );
      case 'advanced':
        return (
          <AdvancedSection
            pages={advancedPages}
            developerMode={developerMode}
            toggleDeveloperMode={props.toggleDeveloperMode}
            sendActivityLogs={props.sendActivityLogs}
            toggleSendActivityLogs={props.toggleSendActivityLogs}
            settingSaveError={props.settingSaveError}
            serverVersion={props.serverVersion}
            onReplayTutorial={props.onReplayTutorial}
            onReplaySetup={props.onReplaySetup}
            showLaunchAtLogin={isInMacApp && props.launchAtLoginSupported}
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
            <PlanSection
              accountType={props.accountType}
              usedAccessorySlots={props.usedAccessorySlots}
              accessoryLimit={props.accessoryLimit}
              isInMacApp={isInMacApp}
              isInMobileApp={isInMobileApp}
              pricing={props.pricing}
              handleUpgrade={props.handleUpgrade}
              handleManageSubscription={props.handleManageSubscription}
              billingBusy={props.billingBusy}
              subscriptionSource={props.subscriptionSource}
              hasSubscription={props.hasSubscription}
              isRelayCapable={props.isRelayCapable}
              setAccessorySelectionOpen={props.setAccessorySelectionOpen}
              smartDeals={smartDeals}
            />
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
        if (isCommunity) return <CommunityRelaySection copyToClipboard={props.copyToClipboard} />;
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
          </div>
        );
    }
  };

  const page = <SettingsLayoutProvider value={pageLayout}>{renderPage()}</SettingsLayoutProvider>;

  const pickSearchResult = (entry: { tab: SettingsPage; anchor?: string }) =>
    navigate(entry.tab, { anchor: entry.anchor });

  // ---- Desktop: rail + page -------------------------------------------------

  const railRow = (active: boolean) => cn(
    'mx-2 flex w-[calc(100%-1rem)] items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors',
    active ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
  );

  const desktop = (
    <>
      <div className="flex shrink-0 items-center gap-4 border-b py-3 pl-5 pr-3">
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
        {/* Fixed width: the dialog's width is fixed too, so a rail that grew
            would take it out of the page and make the page jump. */}
        {/* Narrower below a wide window: between the phone layout and a
            full-size dialog the rail took a third of the width, and every
            page beside it was cramped. */}
        <nav aria-label="Settings" className="w-[12.5rem] shrink-0 overflow-y-auto border-r bg-muted/20 pb-3 lg:w-[15.25rem]" data-testid="settings-rail">
          {groups.map(group => (
            <div key={group.id}>
              {group.label ? (
                <p className="px-[1.125rem] pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {group.label}
                </p>
              ) : (
                // A group without a heading is set apart by a rule.
                <div aria-hidden="true" className="mx-[1.125rem] mb-2 mt-3 border-t border-border/70" />
              )}
              {group.items.map(item => {
                const Icon = iconFor(item.id);
                if (item.id === 'homes') {
                  return (
                    <div key={item.id}>
                      {/* Every home, always. The dot is the dashboard's own
                          status for that home. */}
                      {props.homes.map(home => {
                        const active = selectedHome?.id === home.id;
                        return (
                          <button
                            key={home.id}
                            type="button"
                            onClick={() => navigate('homes', { homeId: home.id })}
                            aria-current={active ? 'page' : undefined}
                            className={railRow(active)}
                          >
                            <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                              <HomeStatusDot home={home} />
                            </span>
                            <span className="min-w-0 flex-1 truncate">{home.name}</span>
                            {home.role && home.role !== 'owner' && (
                              <span className="shrink-0 text-[11px] font-normal text-muted-foreground">Shared</span>
                            )}
                          </button>
                        );
                      })}
                      <SetupIndexRows
                        enabled={!isCommunity && isPaidPlan(props.accountType)}
                        row={(key, label, value) => (
                          <button key={key} type="button" title={value} onClick={() => navigate('homes', { anchor: 'setup' })} className={railRow(false)}>
                            <Cloud className="h-4 w-4 shrink-0" />
                            <span className="min-w-0 flex-1 truncate">{label}</span>
                            <span className="shrink-0 text-[11px] font-normal text-muted-foreground">Setting up</span>
                          </button>
                        )}
                      />
                      <button
                        type="button"
                        data-testid="settings-add-home"
                        onClick={() => navigate('homes', { add: true })}
                        aria-current={sel.tab === 'homes' && !selectedHome ? 'page' : undefined}
                        className={railRow(sel.tab === 'homes' && !selectedHome)}
                      >
                        <Plus className="h-4 w-4 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">Add a home</span>
                      </button>
                    </div>
                  );
                }
                // A page inside another lights its parent: Plan is part of
                // Account, Integrations part of Advanced.
                const active = topTabOf(sel.tab) === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={railRow(active)}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div ref={contentRef} className="min-w-0 flex-1 overflow-y-auto" data-testid="settings-page">
          <div className="p-5 lg:p-6">{page}</div>
        </div>
      </div>
    </>
  );

  // ---- Phone: index → page → (a home, or a page inside one) → (a link) -----

  // Back always steps up exactly one: a link to its home (or to Homes), a home
  // to Homes, a page inside another to that page, a page to the index.
  const phoneTitle = sel.item?.title || (selectedHome ? selectedHome.name : pageLabel(sel.tab));
  const phoneBack = sel.item
    ? { label: selectedHome ? selectedHome.name : SETTINGS_PAGE_META.account.label, go: backFromLink }
    : selectedHome
      // The index lists the homes, so that is one step up from a home.
      ? { label: 'Settings', go: () => setPhoneIndex(true) }
      : parentTab
        ? { label: SETTINGS_PAGE_META[parentTab].label, go: () => navigate(parentTab) }
        : { label: 'Settings', go: () => setPhoneIndex(true) };

  const indexRow = (key: string, icon: ReactNode, label: ReactNode, value: ReactNode, onClick: () => void) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      className="flex min-h-[3rem] w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors active:bg-muted/60"
    >
      <span className="flex h-5 w-5 shrink-0 items-center justify-center text-muted-foreground">{icon}</span>
      {/* The name wins the width; the summary takes what is left and gives way first. */}
      <span className="max-w-[65%] shrink-0 truncate">{label}</span>
      <span className="flex min-w-0 flex-1 justify-end truncate text-xs text-muted-foreground">{value}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />
    </button>
  );

  const indexValue = (tab: SettingsPage): ReactNode => {
    switch (tab) {
      case 'appearance': return `${props.fontSize.charAt(0).toUpperCase()}${props.fontSize.slice(1)} text`;
      case 'notifications': return <NotificationsSummary />;
      case 'account': return flags.planPage ? plan : null;
      case 'advanced': return (window as Window & { homecastAppVersion?: string }).homecastAppVersion
        ?? appVersionLabel(window)
        ?? (config.version !== 'dev' ? config.version : null);
      default: return null;
    }
  };

  const phoneIndexView = (
    <div className="px-4 pb-[calc(1.5rem+var(--safe-area-bottom,0px))]" data-testid="settings-index">
      <h1 className="pb-3 pt-1 text-3xl font-bold tracking-tight" aria-hidden="true">Settings</h1>
      <SettingsSearch flags={flags} onPick={pickSearchResult} inline onActiveChange={active => { searchActive.current = active; setIndexSearching(active); }} />
      {!indexSearching && (
        <div className="mt-4 space-y-5">
          {!isCommunity && props.userEmail && (
            <button
              type="button"
              onClick={() => navigate('account')}
              className="flex w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left active:bg-muted/60"
              data-testid="settings-profile-card"
            >
              <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold text-muted-foreground">
                {initialsOf(user?.name, props.userEmail)}
              </span>
              <span className="min-w-0 flex-1">
                {user?.name && user.name !== props.userEmail && (
                  <span className="block truncate text-sm font-semibold">{user.name}</span>
                )}
                <span className="block truncate text-xs text-muted-foreground">
                  {plan ? `${props.userEmail} · ${plan}` : props.userEmail}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />
            </button>
          )}
          {groups.map(group => (
            <div key={group.id}>
              {group.label && (
                <p className="px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {group.label}
                </p>
              )}
              <div className="divide-y divide-border/70 overflow-hidden rounded-xl border bg-card">
                {group.items.flatMap(item => {
                  const Icon = iconFor(item.id);
                  if (item.id !== 'homes') {
                    return [indexRow(item.id, <Icon className="h-4 w-4" />, item.label, indexValue(item.id), () => navigate(item.id))];
                  }
                  return [
                    ...props.homes.map(home => indexRow(
                      home.id,
                      <HomeIcon className="h-4 w-4" />,
                      home.name,
                      <HomeStatusDot home={home} withLabel />,
                      () => navigate('homes', { homeId: home.id }),
                    )),
                    <SetupIndexRows
                      key="setup"
                      enabled={!isCommunity && isPaidPlan(props.accountType)}
                      row={(key, label, value) => indexRow(
                        key, <Cloud className="h-4 w-4" />, label, value, () => navigate('homes', { anchor: 'setup' }),
                      )}
                    />,
                    indexRow(
                      'homes',
                      <Plus className="h-4 w-4" />,
                      'Add a home',
                      null,
                      () => navigate('homes', { add: true }),
                    ),
                  ];
                })}
              </div>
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
            phoneIndex && 'sr-only',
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
          'flex flex-col gap-0 overflow-hidden p-0',
          phone
            ? '!h-[100dvh] !max-h-[100dvh] !w-[100vw] !max-w-[100vw] !rounded-none border-0'
            : 'h-[min(47.5rem,calc(100dvh-4rem))] w-[calc(100vw-2rem)] max-w-[65rem] sm:max-w-[65rem]',
          'focus:outline-none',
        )}
        style={{ zIndex: 10010 }}
      >
        <DialogDescription className="sr-only">Your homes, appearance, notifications, account and advanced settings</DialogDescription>
        <SettingsLayoutProvider value={layout}>
          {/* The phone sheet keeps the dialog's own opaque background and adds
              no tint of its own: a translucent sheet lets the dashboard show
              through, and iOS Safari colours its bars from this surface's plain
              background-color — a tint layered inside would leave the bars a
              different colour from the sheet between them. */}
          {phone ? phoneView : desktop}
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
