import { useState, useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { useQuery, useMutation } from '@apollo/client/react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  AtSign, ChevronRight, Cloud, Globe, Home as HomeIcon, Laptop, Plus, Server, User as UserIcon, Users,
} from 'lucide-react';
import { CopyButton } from '@/components/SetupState';
import { usePricing, getPricing } from '@/lib/pricing';
import { PAID_PLAN_NAME, isPaidPlan } from '@/lib/plan';
import { isNativePurchaseAvailable } from '@/lib/platform';
import { isCommunity } from '@/lib/config';
import { regionLabel, guessRegion, REGION_OPTIONS } from '@/lib/regions';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { GET_MY_ENROLLMENTS, AVAILABLE_CLOUD_RELAYS, CLOUD_HOME_ALLOWANCE } from '@/lib/graphql/queries';
import { CREATE_CLOUD_MANAGED_CHECKOUT, CREATE_CLOUD_MANAGED_CHECKOUT_ON_RELAY, CANCEL_CLOUD_MANAGED_ENROLLMENT, CONFIRM_INVITE_SENT, RESET_INVITE_STATUS, VERIFY_CLOUD_MANAGED_HOME, UPDATE_ENROLLMENT_APPLE_ID } from '@/lib/graphql/mutations';
import type {
  MyCloudManagedEnrollmentsResponse,
  CreateCloudManagedCheckoutResponse,
  CustomerEnrollmentInfo,
  VerifyCloudManagedHomeResponse,
  UpdateEnrollmentAppleIdResponse,
  HomeKitHome,
  AvailableCloudRelaysResponse,
  CloudHomeAllowanceResponse,
} from '@/lib/graphql/types';
import { allFull, canAddCloudHome, initialRelay, isRelayTakenError } from '@/lib/relay-picker';
import { RelayChoice } from './RelayChoice';
import { CloudHomeLimitNotice } from './CloudHomeLimitNotice';
import { EnrollmentSetupCard } from './home/EnrollmentSetupCard';
import { AddHomeChooser } from './AddHomeChooser';
import { toast } from 'sonner';
import { useHomes } from '@/hooks/useHomeKitData';
import { CLOUD_SIGNUPS_PAUSED } from '@/lib/cloud-relay-copy';
import { useHomeConnectionWords } from '@/components/layout/status/HomeConnectionSummary';
import { useStatusLog } from '@/hooks/useStatusLog';
import { useAuth } from '@/contexts/AuthContext';
import { useHomeMembers } from '@/components/home-members/useHomeMembers';
import { buildMemberRows, summariseMembers } from '@/lib/home-members';
import { canManageHome } from '@/lib/home-settings-sections';
import {
  buildHomesList, enrollmentMatchesHome, isOnCloudRelay, isOwnedHome, type HomeListEntry,
} from '@/lib/homes-list';
import { SETTINGS_PAGE_META } from '@/lib/settings-nav';
import { cn } from '@/lib/utils';
import { SettingsCard, SettingsGroup, SettingsPageHeader, SettingsRow, useSettingsLayout } from './kit';
import { CrossHomeShareLinks } from './ShareLinks';

interface HomesSectionProps {
  homes: HomeKitHome[];
  prefilledHomeName?: string;
  autoOpenEnroll?: boolean;
  accountType: string;
  /** Subscribe to the paid plan in order to put a home on the cloud relay. */
  handleUpgradeForCloudRelay: () => Promise<void>;
  isInMacApp: boolean;
  isInMobileApp: boolean;
  cloudSignupsAvailable?: boolean;
  developerMode?: boolean;
  /**
   * Selecting a home is the host's business, not this list's: a home's page is
   * a level in the settings nav, reachable from the rail as well as from here.
   */
  onSelectHome: (homeId: string) => void;
  /**
   * Open a link that is not one home's — a collection's. The host holds which
   * link is open, as it holds which home is.
   */
  onOpenShare?: (key: string, title: string) => void;
  /**
   * Changes each time "Add a home" is chosen in the menu, and is 0 otherwise:
   * the ways to add one open at once, not waiting for a second tap.
   */
  openChooser?: number;
  /**
   * Only the pop-ups: the ways to add a home and the setup that follows, with
   * no page under them. "Add a home" in the menu opens them over whatever is
   * showing; it used to leave for this page first, which was a screen nobody
   * asked for between the press and the thing pressed for.
   */
  dialogsOnly?: boolean;
}

const ROLE_LABELS: Record<string, string> = { owner: 'Owner', admin: 'Admin', control: 'Control', view: 'View' };

const BADGE = 'px-1.5 py-0 text-[10px] font-medium whitespace-nowrap';

/**
 * A home's standing, at list size: the dot and a word.
 *
 * Read from `useHomeConnectionWords` rather than worked out here, so the list,
 * the rail and the home's page cannot disagree about whether a home is up. What
 * it goes through is on the home's page; a list row only adds a line when
 * something is wrong.
 */
function useHomeListStatus(home: HomeKitHome) {
  const { presentation, answer, input, serving, scope, words } = useHomeConnectionWords(home);
  useStatusLog('home_settings_list', {
    homeId: home.id, scope, quality: input.quality, serving,
    relayServing: input.relayServing, localReason: input.localReason,
    label: words.status, verdict: answer.verdict, because: words.note, colour: presentation.dotClass,
  });
  return {
    dotClass: presentation.dotClass,
    pulse: presentation.pulse,
    label: words.status,
    verdict: words.note ? `${words.status}. ${words.note}` : words.status,
    // Only a problem earns a line in the list. "Talking to your home
    // directly" is true of a working home and says nothing worth a line.
    problem: answer.tone === 'warn' || answer.tone === 'bad' ? words.note : null,
  };
}

function StatusDot({ dotClass, pulse }: { dotClass: string; pulse: boolean }) {
  return <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dotClass, pulse && 'animate-pulse')} aria-hidden="true" />;
}

/**
 * Who else has this home, in a few words — so "who can get into which home"
 * is answered without opening each one. Only asked for where the server will
 * answer: someone who can manage the home, outside Community.
 */
function useMembersSummary(home: HomeKitHome | null): string | null {
  const { user } = useAuth();
  const enabled = !!home && !isCommunity && canManageHome(home.role);
  const { members, loading, error } = useHomeMembers(home?.id ?? '', { skip: !enabled });
  if (!enabled || !home) return null;
  const owned = isOwnedHome(home);
  const summary = summariseMembers(buildMemberRows({
    members,
    ownerEmail: home.ownerEmail || (owned ? user?.email : undefined),
    selfEmail: user?.email,
  }));
  // Nothing is said until the list has answered: "Only you" before it has is
  // a guess, and wrong for every home that is shared.
  return summary ?? (loading || error ? null : owned ? 'Only you' : null);
}

/** One fact under a home's name, with the icon that says which kind of fact it is. */
function Meta({ icon: Icon, children, testId, title }: {
  icon: typeof Cloud;
  children: ReactNode;
  testId?: string;
  title?: string;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5" data-testid={testId} title={title}>
      <Icon className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}

/**
 * One home in the list.
 *
 * A row, not a table: a name, a line of facts under it (how it connects, who
 * has it), and its status beside the way in. It was a four-column table, which
 * gave two or three homes a header row of their own and spent most of each row
 * on column gutters.
 *
 * The home's name is the button, stretched over the whole row, so the row
 * opens the home and still has room for text that is not a control.
 */
export function HomeListRow({ entry, relayPending = false, developerMode, onOpen, onMoveToCloud }: {
  entry: HomeListEntry;
  relayPending?: boolean;
  developerMode?: boolean;
  onOpen?: () => void;
  /** Offered on a home of yours that runs on your Mac: a link beside "Your Mac". */
  onMoveToCloud?: () => void;
}) {
  const { phone } = useSettingsLayout();
  const { home, enrollment } = entry;
  const owned = !home || isOwnedHome(home);
  const people = useMembersSummary(home);
  const opens = !!home && !!onOpen;

  const connection = isOnCloudRelay(entry)
    ? (
      <>
        <Meta icon={Cloud}>Homecast Cloud</Meta>
        {enrollment?.inviteEmail && (
          <Meta icon={AtSign} title="The Apple ID Homecast uses in your Apple Home">{enrollment.inviteEmail}</Meta>
        )}
        {developerMode && enrollment?.region && <Meta icon={Globe}>{regionLabel(enrollment.region)}</Meta>}
      </>
    )
    // Until the enrolments answer, how the home connects is not known, and
    // the row says nothing about it rather than guess "Your Mac" for a home
    // that may already be on the cloud relay.
    : relayPending
      ? null
      : (
        <>
          <Meta icon={owned ? Laptop : Server}>{owned ? 'Your Mac' : "The owner's Mac"}</Meta>
          {/* Its own item in the line of facts, so on a narrow row it moves to
              the next line whole instead of wrapping inside "Your Mac". */}
          {onMoveToCloud && (
            <button
              type="button"
              onClick={onMoveToCloud}
              // Drawn as a button, not as link text: in a line of facts a
              // coloured phrase read as one more fact. Above the row's
              // stretched button, so it is its own target.
              className="relative z-10 -ml-1.5 inline-flex h-6 items-center gap-1 rounded-full border border-primary/30 bg-primary/5 px-2.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10"
              title="Put this home on Homecast Cloud, so it runs without your Mac"
            >
              <Cloud className="h-3 w-3" aria-hidden="true" />
              Move to cloud
            </button>
          )}
        </>
      );

  return (
    <div
      className={cn('relative flex items-center gap-3 px-4 py-3', opens && 'transition-colors hover:bg-muted/40')}
      data-testid="home-list-row"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-hidden="true">
        <HomeIcon className="h-4 w-4" />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          {opens ? (
            <button
              type="button"
              onClick={onOpen}
              className="min-w-0 break-words text-left text-sm font-medium after:absolute after:inset-0 after:content-['']"
            >
              {entry.name}
            </button>
          ) : (
            <span className="min-w-0 break-words text-sm font-medium">{entry.name}</span>
          )}
          {home?.isPrimary && <Badge variant="secondary" className={BADGE}>Primary</Badge>}
          {home && !owned && home.role && (
            <Badge variant="outline" className={BADGE}>{ROLE_LABELS[home.role] || home.role}</Badge>
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
          {phone && home && <HomeListStatus home={home} inline />}
          {connection}
          {home && !owned && <Meta icon={UserIcon}>Owned by {home.ownerEmail || 'another user'}</Meta>}
          {people && <Meta icon={Users} testId="home-members-line">{people}</Meta>}
        </div>

        {home ? <HomeListProblem home={home} /> : (
          <p className="mt-1 text-xs text-muted-foreground">Homecast has not heard from this home yet.</p>
        )}
      </div>

      {!phone && home && <HomeListStatus home={home} />}
      {opens
        ? <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        : <span className="w-4 shrink-0" aria-hidden="true" />}
    </div>
  );
}

/** The dot and its word — beside the chevron on a desktop, first among the facts on a phone. */
function HomeListStatus({ home, inline = false }: { home: HomeKitHome; inline?: boolean }) {
  const status = useHomeListStatus(home);
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 text-xs',
        inline ? 'text-foreground' : 'max-w-[10rem] font-medium',
      )}
      title={status.verdict}
      data-testid="home-list-status"
    >
      <StatusDot dotClass={status.dotClass} pulse={status.pulse} />
      <span className="min-w-0 truncate">{status.label}</span>
    </span>
  );
}

/** Why a home is not working, when it is not. Nothing at all when it is. */
function HomeListProblem({ home }: { home: HomeKitHome }) {
  const { problem } = useHomeListStatus(home);
  if (!problem) return null;
  return <p className="mt-1 text-xs text-amber-700 dark:text-amber-400" data-testid="home-list-problem">{problem}</p>;
}

export function HomesSection({ homes: homesProp, autoOpenEnroll, accountType, handleUpgradeForCloudRelay, cloudSignupsAvailable = true, developerMode, onSelectHome, onOpenShare, openChooser = 0, dialogsOnly = false }: HomesSectionProps) {
  // Keep the list fresh so each row's status reflects the live server state
  // rather than the snapshot captured at dialog-open time.
  const { data: liveHomes, refetch: refetchHomes } = useHomes();
  useEffect(() => {
    const id = setInterval(() => { refetchHomes(); }, 15_000);
    return () => clearInterval(id);
  }, [refetchHomes]);
  // `useHomes` is typed against the native bridge's HomeKitHome, which is the
  // same object with a looser `role`; the list only reads it.
  const homes = (liveHomes ?? homesProp) as HomeKitHome[];
  // The cloud relay comes with the paid plan; the free plan runs on your own Mac only.
  const isCloudPlan = isPaidPlan(accountType) && !isCommunity;
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  // "Add a home" says how each way in works; only the cloud relay's goes on to
  // the setup dialog below.
  const [chooserOpen, setChooserOpen] = useState(false);
  useEffect(() => {
    if (openChooser) setChooserOpen(true);
  }, [openChooser]);
  const [region, setRegion] = useState(guessRegion());
  const [appleId, setAppleId] = useState('');
  const [loading, setLoading] = useState(false);
  const livePricing = usePricing();
  const PLACEHOLDER_PRICE = { amount: 0, symbol: '', formatted: '—' };
  const pricing = livePricing ?? (
    isNativePurchaseAvailable()
      ? { standard: PLACEHOLDER_PRICE }
      : getPricing()
  );

  const { data, loading: enrollmentsLoading, refetch } = useQuery<MyCloudManagedEnrollmentsResponse>(GET_MY_ENROLLMENTS, {
    fetchPolicy: 'network-only',
    skip: !isCloudPlan,
  });

  const [createCheckout] = useMutation<CreateCloudManagedCheckoutResponse>(CREATE_CLOUD_MANAGED_CHECKOUT);
  const [createCheckoutOnRelay] = useMutation<CreateCloudManagedCheckoutResponse>(CREATE_CLOUD_MANAGED_CHECKOUT_ON_RELAY);

  // How many cloud homes this customer may hold. Unknown (older server, or
  // still loading) lets them try; the server enforces the limit regardless.
  const { data: allowanceData, refetch: refetchAllowance } = useQuery<CloudHomeAllowanceResponse>(CLOUD_HOME_ALLOWANCE, {
    fetchPolicy: 'network-only',
    skip: !isCloudPlan,
  });
  const allowance = allowanceData?.account;
  const canAdd = canAddCloudHome(allowance);

  // The relays, fetched when the dialog opens. If the server doesn't know
  // this field yet the query errors and the dialog keeps its region dropdown.
  const { data: relaysData, error: relaysError, refetch: refetchRelays } = useQuery<AvailableCloudRelaysResponse>(AVAILABLE_CLOUD_RELAYS, {
    variables: { region },
    fetchPolicy: 'network-only',
    skip: !isCloudPlan || !addDialogOpen || !canAdd,
  });
  const relays = relaysError ? null : relaysData?.availableCloudRelays ?? null;
  const [relayId, setRelayId] = useState<string | null>(null);
  useEffect(() => {
    if (!relays) return;
    // Keep the customer's pick while it's still selectable; otherwise start on
    // the recommendation.
    setRelayId(prev => {
      const still = prev && relays.find(r => r.id === prev && r.availability !== 'full');
      return still ? prev : initialRelay(relays)?.id ?? null;
    });
  }, [relays]);
  const everyRelayFull = !!relays && allFull(relays);
  const [cancelEnrollment] = useMutation(CANCEL_CLOUD_MANAGED_ENROLLMENT);
  const [confirmInviteSent] = useMutation(CONFIRM_INVITE_SENT);
  const [resetInviteStatus] = useMutation(RESET_INVITE_STATUS);
  const [verifyHome] = useMutation<VerifyCloudManagedHomeResponse>(VERIFY_CLOUD_MANAGED_HOME);
  const [updateEnrollmentAppleId] = useMutation<UpdateEnrollmentAppleIdResponse>(UPDATE_ENROLLMENT_APPLE_ID);

  const enrollments = useMemo(
    () => (isCloudPlan ? data?.myCloudManagedEnrollments ?? [] : []).filter(e => e.status !== 'cancelled'),
    [isCloudPlan, data],
  );
  const list = useMemo(() => buildHomesList({ homes, enrollments }), [homes, enrollments]);
  // Until the enrolments have answered, which homes are on the cloud relay is
  // not known — and a row that said "Your Mac" would be offering to move a home
  // that is already there.
  const relayPending = isCloudPlan && enrollmentsLoading && !data;

  useEffect(() => {
    if (autoOpenEnroll && isCloudPlan && canAdd && enrollments.length === 0) {
      setAddDialogOpen(true);
    }
  }, [autoOpenEnroll, isCloudPlan, canAdd, enrollments.length]);

  const [cancelledEnrollment, setCancelledEnrollment] = useState<CustomerEnrollmentInfo | null>(null);

  const handleDismissCancelled = useCallback(() => {
    setCancelledEnrollment(null);
    refetch();
  }, [refetch]);

  const handleCancel = useCallback(async (enrollmentId: string) => {
    try {
      const enrollment = enrollments.find(e => e.id === enrollmentId);
      await cancelEnrollment({ variables: { enrollmentId } });
      toast.success('Home removed from Homecast Cloud');
      refetchAllowance();
      setCancelledEnrollment(enrollment || { id: enrollmentId, homeName: '', status: 'cancelled', inviteEmail: null, matchedHomeId: null, matchedHomeName: null, needsHomeId: false, createdAt: '', matchedAt: null, region: null, codeEntryAvailable: false, customerAppleId: null });
    } catch {
      toast.error('Failed to cancel enrollment');
    }
  }, [cancelEnrollment, enrollments, refetchAllowance]);

  const handleConfirmInvite = useCallback(async (enrollmentId: string) => {
    try {
      await confirmInviteSent({ variables: { enrollmentId } });
      refetch();
    } catch {
      toast.error('Failed to confirm invite');
    }
  }, [confirmInviteSent, refetch]);

  const handleResetInvite = useCallback(async (enrollmentId: string) => {
    try {
      await resetInviteStatus({ variables: { enrollmentId } });
      refetch();
    } catch {
      toast.error('Failed to reset invite status');
    }
  }, [resetInviteStatus, refetch]);

  const openAddDialog = useCallback(() => {
    setRegion(guessRegion());
    setAppleId('');
    setAddDialogOpen(true);
  }, []);

  const handleAdd = useCallback(async () => {
    const trimmedAppleId = appleId.trim().toLowerCase();
    if (!trimmedAppleId.includes('@')) {
      toast.error('Enter the Apple ID email you’ll send the invitation from');
      return;
    }
    setLoading(true);
    try {
      // A chosen relay goes with the on-relay document; with no relay list
      // (older server) or no relay to choose (all full → queue), the plain one.
      const { data: result } = relays && relayId
        ? await createCheckoutOnRelay({ variables: { region, appleId: trimmedAppleId, relayId } })
        : await createCheckout({ variables: { region, appleId: trimmedAppleId } });
      const r = result?.createCloudManagedCheckout;
      if (r?.enrollmentId) {
        toast.success('Cloud home setup started');
        setAddDialogOpen(false);
        refetch();
        refetchAllowance();
      } else if (r?.error) {
        toast.error(r.error);
        if (isRelayTakenError(r.error)) refetchRelays();
      }
    } catch {
      toast.error('Failed to create enrollment');
    } finally {
      setLoading(false);
    }
  }, [region, appleId, relays, relayId, createCheckout, createCheckoutOnRelay, refetch, refetchAllowance, refetchRelays]);

  const row = (entry: HomeListEntry) => (
    <HomeListRow
      key={entry.key}
      entry={entry}
      relayPending={relayPending}
      developerMode={developerMode}
      onOpen={entry.home ? () => onSelectHome(entry.home!.id) : undefined}
      // Only your own home on your own Mac has anywhere to move to, and only
      // once the enrolments have said it is not on the cloud relay already.
      onMoveToCloud={isCloudPlan && !relayPending && entry.home && isOwnedHome(entry.home) && !isOnCloudRelay(entry)
        ? openAddDialog
        : undefined}
    />
  );

  const nothingYet = !relayPending && list.setup.length === 0 && list.owned.length === 0 && list.shared.length === 0;
  const meta = SETTINGS_PAGE_META.homes;

  return (
    <>
      {!dialogsOnly && (
      <div className="space-y-6" data-testid="homes-settings">
        {/* No description: the rows say how each home connects and who has
            it, which is all a sentence up here would have said. */}
        <SettingsPageHeader
          title={meta.label}
          actions={(
            <Button variant="outline" size="sm" className="h-8 gap-1.5 px-3 text-xs" onClick={() => setChooserOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Add a home
            </Button>
          )}
        />

        {list.setup.length > 0 && (
          <section id="setup" data-settings-group="setup" className="scroll-mt-4 space-y-2">
            <h3 className="px-0.5 text-sm font-semibold">Finish setting up</h3>
            {list.setup.map((enrollment) => {
              const matchedHome = homes.find(h => enrollmentMatchesHome(enrollment, h));
              return (
                <EnrollmentSetupCard
                  key={enrollment.id}
                  enrollment={enrollment}
                  onCancel={() => handleCancel(enrollment.id)}
                  onConfirmInvite={() => handleConfirmInvite(enrollment.id)}
                  onResetInvite={() => handleResetInvite(enrollment.id)}
                  onVerifyCode={async (code) => {
                    const r = await verifyHome({ variables: { enrollmentId: enrollment.id, code } });
                    const result = (r.data as VerifyCloudManagedHomeResponse | undefined)?.verifyCloudManagedHome;
                    if (result?.success) {
                      toast.success('Home verified and connected');
                      await refetch();
                      refetchHomes();
                    }
                    return result || { success: false, error: 'Verification failed' };
                  }}
                  onEditAppleId={async (newAppleId) => {
                    const r = await updateEnrollmentAppleId({ variables: { enrollmentId: enrollment.id, appleId: newAppleId } });
                    const result = (r.data as UpdateEnrollmentAppleIdResponse | undefined)?.updateEnrollmentAppleId;
                    if (result?.success) {
                      toast.success('Apple ID updated');
                      await refetch();
                    }
                    return result || { success: false, error: 'Failed to update Apple ID' };
                  }}
                  onRestart={async () => {
                    try {
                      const r = await createCheckout({ variables: { region: enrollment.region || guessRegion(), appleId: enrollment.customerAppleId || undefined } });
                      const res = (r.data as CreateCloudManagedCheckoutResponse | undefined)?.createCloudManagedCheckout;
                      if (res?.enrollmentId) { toast.success('Setup restarted'); await refetch(); }
                      else if (res?.error) toast.error(res.error);
                    } catch { toast.error('Failed to restart setup'); }
                  }}
                  onOpenHome={matchedHome ? () => onSelectHome(matchedHome.id) : undefined}
                  developerMode={developerMode}
                />
              );
            })}
          </section>
        )}

        {list.owned.length > 0 && (
          <SettingsGroup title="Your homes" id="your-homes">
            {list.owned.map(row)}
          </SettingsGroup>
        )}

        {list.shared.length > 0 && (
          <SettingsGroup title="Shared with you" id="shared-homes">
            {list.shared.map(row)}
          </SettingsGroup>
        )}

        {nothingYet && (
          <SettingsCard>
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">No homes connected yet.</p>
          </SettingsCard>
        )}

        {/* A home's links are on its own page. A collection's, which can hold
            accessories from several homes, are on Account; a host that still
            asks for them here gets them. */}
        {onOpenShare && <CrossHomeShareLinks onOpen={onOpenShare} />}

        {/* The free plan runs on your own Mac. The cloud relay is the reason to move up,
            so it is offered here, under the homes it would serve. */}
        {!isCloudPlan && !isCommunity && (
          <SettingsGroup title="Homecast Cloud" id="cloud-relay">
            <SettingsRow
              leading={(
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <Cloud className="h-4 w-4" />
                </span>
              )}
              title="Run your homes without a Mac"
              description={!cloudSignupsAvailable ? CLOUD_SIGNUPS_PAUSED : undefined}
              info={`Homecast keeps your homes connected for you, always on. Included in the ${PAID_PLAN_NAME} plan (${pricing.standard.formatted}/mo). The number of homes on Homecast Cloud is limited and subject to fair use.`}
              control={cloudSignupsAvailable ? (
                <Button size="sm" className="text-xs" onClick={handleUpgradeForCloudRelay}>
                  Upgrade to {PAID_PLAN_NAME} for {pricing.standard.formatted}/mo
                </Button>
              ) : undefined}
            />
          </SettingsGroup>
        )}
      </div>
      )}

      <AddHomeChooser
        open={chooserOpen}
        onOpenChange={setChooserOpen}
        plan={isCommunity ? 'community' : isCloudPlan ? 'cloud' : 'basic'}
        cloudSignupsAvailable={cloudSignupsAvailable}
        price={pricing.standard.formatted}
        onCloudRelay={openAddDialog}
        onUpgrade={() => { void handleUpgradeForCloudRelay(); }}
      />

      <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <DialogContent className="sm:max-w-sm" style={{ zIndex: 10030 }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Cloud className="h-4 w-4" /> Add a home to Homecast Cloud
            </DialogTitle>
            <DialogDescription className="sr-only">Add a home to Homecast Cloud</DialogDescription>
          </DialogHeader>
          {!canAdd && allowance ? (
            <CloudHomeLimitNotice
              homeNames={enrollments.map(e => e.matchedHomeName || e.homeName)}
              onClose={() => setAddDialogOpen(false)}
            />
          ) : (
          <div className="space-y-4 py-2">
            {relays ? (
              everyRelayFull ? (
                <p className="text-xs rounded-md border bg-muted/30 px-3 py-2 text-muted-foreground">
                  Every relay is full right now. Continue and we'll put your home on
                  the first relay that frees up, and email you when it's ready.
                </p>
              ) : (
                <RelayChoice relays={relays} selectedId={relayId} onSelect={setRelayId} regionHint={region} />
              )
            ) : relaysError ? (
            <div className="space-y-2">
              <label className="text-xs font-medium">Where is your home?</label>
              <Select value={region} onValueChange={setRegion}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent style={{ zIndex: 10040 }}>
                  {REGION_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            ) : (
              <p className="text-xs text-muted-foreground">Finding a relay…</p>
            )}
            <div className="space-y-2">
              <label className="text-xs font-medium">Which Apple ID will you invite the relay from?</label>
              <Input
                type="email"
                value={appleId}
                onChange={(e) => setAppleId(e.target.value)}
                placeholder="you@icloud.com"
                autoComplete="email"
              />
              <p className="text-xs text-muted-foreground">
                The email on the Apple account that owns your home. We match your
                invitation to your account by checking who sent it.
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              In the next step you'll invite the relay in the Apple Home app.
            </p>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" size="sm" onClick={() => setAddDialogOpen(false)}>Cancel</Button>
              <Button size="sm" onClick={handleAdd} disabled={loading || !appleId.trim().includes('@') || (!relays && !relaysError)}>
                {loading ? 'Loading...' : 'Continue'}
              </Button>
            </div>
          </div>
          )}
        </DialogContent>
      </Dialog>

      {cancelledEnrollment && (
        <div className="fixed inset-0 z-[10060] flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="rounded-xl border bg-background shadow-lg p-6 max-w-xs w-full space-y-4">
            <p className="text-sm font-medium text-center">Home removed from Homecast Cloud</p>
            {cancelledEnrollment.inviteEmail && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  To complete the removal, remove the relay user from your Apple Home:
                </p>
                <div className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5">
                  <span className="text-xs flex-1 truncate font-mono">{cancelledEnrollment.inviteEmail}</span>
                  <CopyButton text={cancelledEnrollment.inviteEmail} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Open the <strong>Home</strong> app, go to <strong>Home Settings</strong>, and remove this person from your home.
                </p>
              </div>
            )}
            <Button className="w-full" size="sm" onClick={handleDismissCancelled}>
              Done
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
