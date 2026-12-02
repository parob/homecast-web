import { useState, useCallback, useEffect } from 'react';
import { useQuery, useMutation } from '@apollo/client/react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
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
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Cloud, Plus, Home as HomeIcon, Info, X, ChevronRight, Users } from 'lucide-react';
import { CopyButton, CollapsibleHelp } from '@/components/SetupState';
import { usePricing, getPricing } from '@/lib/pricing';
import { isPaidPlan } from '@/lib/plan';
import { homeAccessLabel, homeAccessHint } from '@/lib/homekit-errors';
import { isNativePurchaseAvailable } from '@/lib/platform';
import { isCommunity } from '@/lib/config';
import { regionLabel, guessRegion, REGION_OPTIONS } from '@/lib/regions';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { config } from '@/lib/config';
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
import { toast } from 'sonner';
import { useHomes } from '@/hooks/useHomeKitData';
import { CLOUD_SIGNUPS_PAUSED } from '@/lib/cloud-relay-copy';
import { HomeConnectionSummary } from '@/components/layout/status/HomeConnectionSummary';
import { useAuth } from '@/contexts/AuthContext';
import { useHomeMembers } from '@/components/home-members/useHomeMembers';
import { buildMemberRows, summariseMembers } from '@/lib/home-members';
import { canManageHome } from '@/lib/home-settings-sections';

interface HomesSectionProps {
  homes: HomeKitHome[];
  prefilledHomeName?: string;
  autoOpenEnroll?: boolean;
  accountType: string;
  /** Subscribe to Standard in order to put a home on the cloud relay. */
  handleUpgradeForCloudRelay: () => Promise<void>;
  isInMacApp: boolean;
  isInMobileApp: boolean;
  cloudSignupsAvailable?: boolean;
  developerMode?: boolean;
  /**
   * Selecting a home is the host's business, not this list's. A home page is a
   * level in the settings nav with sub-sections of its own, so it can't be
   * owned by a component that only knows how to render the list.
   */
  onSelectHome: (homeId: string) => void;
}

function statusBadge(status: string) {
  switch (status) {
    case 'active':
      return <Badge variant="default" className="text-[10px] px-1.5 py-0 bg-blue-600">Cloud Relay</Badge>;
    case 'pending':
      return <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-yellow-500/20 text-yellow-700 dark:text-yellow-400">Pending</Badge>;
    case 'invite_sent':
      return <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-blue-500/20 text-blue-700 dark:text-blue-400">Invite Sent</Badge>;
    case 'needs_home_id':
      return <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-orange-500/20 text-orange-700 dark:text-orange-400">Action Needed</Badge>;
    case 'awaiting_relay':
      return <Badge variant="secondary" className="text-[10px] px-1.5 py-0">Awaiting Relay</Badge>;
    case 'expired':
      return <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-muted text-muted-foreground">Expired</Badge>;
    default:
      return <Badge variant="outline" className="text-[10px] px-1.5 py-0">{status}</Badge>;
  }
}

function EnrollmentCard({ enrollment, onCancel, onConfirmInvite, onResetInvite, onVerifyCode, onEditAppleId, onRestart, developerMode, onClick }: {
  enrollment: CustomerEnrollmentInfo;
  onCancel: () => void;
  onConfirmInvite: () => void;
  onResetInvite: () => void;
  onVerifyCode?: (code: string) => Promise<{ success: boolean; error?: string | null }>;
  onEditAppleId?: (appleId: string) => Promise<{ success: boolean; error?: string | null }>;
  onRestart?: () => void;
  developerMode?: boolean;
  onClick?: () => void;
}) {
  const [codeDraft, setCodeDraft] = useState('');
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [editingAppleId, setEditingAppleId] = useState(false);
  const [appleIdDraft, setAppleIdDraft] = useState(enrollment.customerAppleId || '');
  const [savingAppleId, setSavingAppleId] = useState(false);
  const [appleIdError, setAppleIdError] = useState<string | null>(null);

  const isInFlight = ['pending', 'invite_sent', 'awaiting_relay', 'needs_home_id'].includes(enrollment.status);

  const submitAppleId = async () => {
    if (!onEditAppleId) return;
    const draft = appleIdDraft.trim().toLowerCase();
    if (!draft.includes('@')) { setAppleIdError('Enter a valid Apple ID email'); return; }
    setSavingAppleId(true);
    setAppleIdError(null);
    try {
      const result = await onEditAppleId(draft);
      if (result.success) setEditingAppleId(false);
      else setAppleIdError(result.error || 'Failed to update Apple ID');
    } catch {
      setAppleIdError('Failed to update Apple ID');
    } finally {
      setSavingAppleId(false);
    }
  };

  const submitCode = async () => {
    if (!onVerifyCode || codeDraft.trim().length < 4) return;
    setVerifyingCode(true);
    setCodeError(null);
    try {
      const result = await onVerifyCode(codeDraft.trim());
      if (!result.success) setCodeError(result.error || 'Verification failed — try again');
    } catch {
      setCodeError('Verification failed — try again');
    } finally {
      setVerifyingCode(false);
    }
  };

  // Before binding, the enrollment carries a placeholder label; the real
  // Apple Home name is adopted on verification.
  const displayName = enrollment.status === 'active'
    ? enrollment.homeName
    : (enrollment.homeName && enrollment.homeName !== 'New home' ? enrollment.homeName : 'New cloud home');

  return (
    <div
      className={`rounded-lg border bg-muted/30 p-3 space-y-1.5 ${onClick ? 'cursor-pointer hover:bg-muted/50 transition-colors' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <HomeIcon className="h-4 w-4 text-muted-foreground shrink-0" />
          <span className="text-sm font-medium break-words">{displayName}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {enrollment.status === 'active' ? (
            <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-blue-500/50 text-blue-600 dark:text-blue-400">
              Cloud Relay
            </Badge>
          ) : statusBadge(enrollment.status)}
          {onClick && <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />}
        </div>
      </div>
      <div className="space-y-0.5">
        <p className="text-xs text-muted-foreground">
          {enrollment.status === 'active' ? (enrollment.inviteEmail ? `Managed by Homecast Cloud · ${enrollment.inviteEmail}` : 'Managed by Homecast Cloud') : enrollment.status === 'pending' ? 'Setting up cloud relay...' : enrollment.status === 'invite_sent' ? (enrollment.codeEntryAvailable ? 'Verify your home to finish setup' : 'Waiting for relay to accept') : enrollment.status === 'needs_home_id' ? 'Action needed' : enrollment.status === 'expired' ? 'Setup expired' : 'Cloud relay · ' + enrollment.status}
        </p>
        {enrollment.status === 'pending' && enrollment.inviteEmail && (
          <div className="space-y-2 mt-1">
            {enrollment.customerAppleId && (
              <p className="text-xs text-muted-foreground">
                Send the invitation from <strong>{enrollment.customerAppleId}</strong> — the
                relay checks who the invite came from before accepting.
              </p>
            )}
            <p className="text-xs text-muted-foreground">Invite to your Apple Home as <strong>Resident</strong>:</p>
            <div className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5">
              <span className="text-xs flex-1 truncate font-mono selectable">{enrollment.inviteEmail}</span>
              <CopyButton text={enrollment.inviteEmail} />
            </div>
            <CollapsibleHelp title="How to invite">
              <div className="flex items-start gap-2"><span className="shrink-0 w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold">1</span><span>Open the <strong>Home</strong> app on your iPhone, iPad, or Mac</span></div>
              <div className="flex items-start gap-2"><span className="shrink-0 w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold">2</span><span>Tap or click the <strong>+</strong> button, then select <strong>Add People</strong></span></div>
              <div className="flex items-start gap-2"><span className="shrink-0 w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold">3</span><span>Choose the <strong>Resident</strong> role (not Guest)</span></div>
              <div className="flex items-start gap-2"><span className="shrink-0 w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold">4</span><span>Enter the relay email address above in the <strong>To</strong> field</span></div>
              <div className="flex items-start gap-2"><span className="shrink-0 w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold">5</span><span>Tap or click <strong>Send Invite</strong></span></div>
              <div className="flex items-start gap-2"><span className="shrink-0 w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold">6</span><span>After the relay accepts, tap the relay user in <strong>Home Settings</strong> and enable <strong>"Add &amp; Edit Accessories"</strong> ("Allow Editing" on older iOS) so Homecast can create automations</span></div>
            </CollapsibleHelp>
            <Button size="sm" onClick={onConfirmInvite}>
              I've sent the invite
            </Button>
          </div>
        )}
        {enrollment.status === 'invite_sent' && !enrollment.codeEntryAvailable && (
          <div className="space-y-1.5 mt-1">
            <p className="text-xs text-muted-foreground">
              Waiting for the relay to accept your invitation
              {enrollment.customerAppleId && (
                <> from <strong>{enrollment.customerAppleId}</strong></>
              )}
              . The relay checks who the invite came from, accepts it, and your home
              connects automatically — usually within a few hours.
            </p>
            <button
              className="text-xs text-muted-foreground underline hover:text-foreground"
              onClick={onResetInvite}
            >
              Something wrong? Review invite instructions
            </button>
          </div>
        )}
        {enrollment.status === 'invite_sent' && enrollment.codeEntryAvailable && onVerifyCode && (
          <div className="space-y-2 mt-1" onClick={(e) => e.stopPropagation()}>
            <p className="text-xs text-muted-foreground">
              The relay has joined. To verify this is your home, find{' '}
              <strong>"Homecast Code&nbsp;XXXX"</strong> in your Apple Home app and enter the
              4-character code:
            </p>
            <div className="flex items-center gap-1.5">
              <Input
                value={codeDraft}
                onChange={(e) => { setCodeDraft(e.target.value.toUpperCase()); setCodeError(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitCode(); }}
                placeholder="e.g. 4F2K"
                maxLength={4}
                className="h-8 w-28 text-sm font-mono tracking-widest uppercase"
              />
              <Button size="sm" className="h-8" onClick={() => void submitCode()} disabled={verifyingCode || codeDraft.trim().length < 4}>
                {verifyingCode ? 'Verifying…' : 'Verify Home'}
              </Button>
            </div>
            {codeError && <p className="text-xs text-destructive">{codeError}</p>}
            <CollapsibleHelp title="Where do I find the code?">
              <div className="flex items-start gap-2"><span className="shrink-0 w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold">1</span><span>Open the <strong>Home</strong> app on your iPhone, iPad, or Mac</span></div>
              <div className="flex items-start gap-2"><span className="shrink-0 w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold">2</span><span>Make sure the right home is selected (top-left home picker)</span></div>
              <div className="flex items-start gap-2"><span className="shrink-0 w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold">3</span><span>Look for something named <strong>"Homecast Code XXXX"</strong> (it appears as a room or scene)</span></div>
              <div className="flex items-start gap-2"><span className="shrink-0 w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold">4</span><span>Type the 4 characters after "Homecast Code" into the box above — it disappears automatically once verified</span></div>
              <p className="text-muted-foreground mt-1">It's empty and does nothing — just how we deliver the code securely inside your home.</p>
            </CollapsibleHelp>
          </div>
        )}
        {enrollment.status === 'needs_home_id' && (
          <p className="text-xs text-muted-foreground">Multiple homes found with this name</p>
        )}
        {enrollment.status === 'expired' && (
          <div className="space-y-1.5 mt-1">
            <p className="text-xs text-muted-foreground">Setup wasn't completed within 48 hours and has expired.</p>
            {onRestart && (
              <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); onRestart(); }}>
                Restart Setup
              </Button>
            )}
          </div>
        )}
        {isInFlight && onEditAppleId && (
          <div className="mt-1.5 pt-1.5 border-t" onClick={(e) => e.stopPropagation()}>
            {editingAppleId ? (
              <div className="space-y-1.5">
                <p className="text-[11px] text-muted-foreground">Correct the Apple ID you'll invite the relay from:</p>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="email"
                    value={appleIdDraft}
                    onChange={(e) => { setAppleIdDraft(e.target.value); setAppleIdError(null); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') void submitAppleId(); }}
                    placeholder="you@icloud.com"
                    className="h-8 text-sm flex-1"
                  />
                  <Button size="sm" className="h-8" onClick={() => void submitAppleId()} disabled={savingAppleId || !appleIdDraft.trim().includes('@')}>
                    {savingAppleId ? 'Saving…' : 'Save'}
                  </Button>
                  <Button size="sm" variant="ghost" className="h-8" onClick={() => { setEditingAppleId(false); setAppleIdDraft(enrollment.customerAppleId || ''); setAppleIdError(null); }} disabled={savingAppleId}>
                    Cancel
                  </Button>
                </div>
                {appleIdError && <p className="text-xs text-destructive">{appleIdError}</p>}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="shrink-0">Inviting from:</span>
                <span className="font-mono truncate">{enrollment.customerAppleId || 'not set'}</span>
                <button className="underline hover:text-foreground shrink-0" onClick={() => { setAppleIdDraft(enrollment.customerAppleId || ''); setEditingAppleId(true); }}>
                  Change
                </button>
              </div>
            )}
          </div>
        )}
        {developerMode && enrollment.region && (
          <p className="text-[10px] text-muted-foreground">Region: {regionLabel(enrollment.region)}</p>
        )}
      </div>
      {enrollment.status !== 'cancelled' && enrollment.status !== 'active' && (
        <div className="flex justify-end">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 text-xs text-destructive hover:text-destructive"
                onClick={(e) => e.stopPropagation()}
              >
                Cancel Setup
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent style={{ zIndex: 10050 }} onClick={(e) => e.stopPropagation()}>
              <AlertDialogHeader>
                <AlertDialogTitle>Cancel Setup?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will cancel the cloud relay setup for this home.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep</AlertDialogCancel>
                <AlertDialogAction onClick={onCancel} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                  Cancel Setup
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </div>
  );
}

const ROLE_LABELS: Record<string, string> = { owner: 'Owner', admin: 'Admin', control: 'Control', view: 'View' };

/**
 * Who else has this home, on its card in the list — so "who can get into which
 * home" is answered without opening each one. Says nothing until somebody has
 * been invited. Only for someone who can manage the home; the server refuses
 * the list to anyone else.
 */
function HomeMembersLine({ home }: { home: HomeKitHome }) {
  const { user } = useAuth();
  const { members } = useHomeMembers(home.id);
  const isOwner = !home.role || home.role === 'owner';
  const summary = summariseMembers(buildMemberRows({
    members,
    ownerEmail: home.ownerEmail || (isOwner ? user?.email : undefined),
    selfEmail: user?.email,
  }));
  if (!summary) return null;
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="home-members-line">
      <Users className="h-3 w-3 shrink-0" />
      <span className="truncate">{summary}</span>
    </p>
  );
}

export function SelfHostedHomeCard({ home, onSwitchToCloud, onClick }: { home: HomeKitHome; onSwitchToCloud?: () => void; onClick?: () => void }) {
  const isCloud = home.isCloudManaged;
  const isOwner = !home.role || home.role === 'owner';
  return (
    <div
      className={`rounded-lg border bg-muted/30 p-3 space-y-1.5 ${onClick ? 'cursor-pointer hover:bg-muted/50 transition-colors' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <HomeIcon className="h-4 w-4 text-muted-foreground shrink-0" />
          <span className="text-sm font-medium break-words">{home.name}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {!isOwner && home.role && (
            <Badge variant="outline" className="text-[10px] px-1.5 py-0">
              {ROLE_LABELS[home.role] || home.role}
            </Badge>
          )}
          {home.isAdmin === false && (
            <Badge
              variant="outline"
              className="text-[10px] px-1.5 py-0 text-amber-700 dark:text-amber-400 border-amber-500/40"
              title={homeAccessHint(home.isAdmin) ?? undefined}
            >
              {homeAccessLabel(home.isAdmin)}
            </Badge>
          )}
          <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${isCloud ? 'border-blue-500/50 text-blue-600 dark:text-blue-400' : ''}`}>
            {isCloud ? 'Cloud Relay' : 'Self-hosted Relay'}
          </Badge>
          {onClick && <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />}
        </div>
      </div>
      <HomeConnectionSummary home={home} surface="home_settings_list" />
      {!isOwner && (
        <p className="text-xs text-muted-foreground">
          Owned by {home.ownerEmail || 'another user'}
        </p>
      )}
      {!isCommunity && canManageHome(home.role) && <HomeMembersLine home={home} />}
      {onSwitchToCloud && !isCloud && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={(e) => { e.stopPropagation(); onSwitchToCloud(); }}>
            Switch to Cloud Relay
          </Button>
        </div>
      )}
    </div>
  );
}

export function HomesSection({ homes: homesProp, prefilledHomeName, autoOpenEnroll, accountType, handleUpgradeForCloudRelay, isInMacApp, isInMobileApp, cloudSignupsAvailable = true, developerMode, onSelectHome }: HomesSectionProps) {
  // Keep the list fresh so each card's online/offline + last-seen reflects the
  // live server state rather than the snapshot captured at dialog-open time.
  const { data: liveHomes, refetch: refetchHomes } = useHomes();
  useEffect(() => {
    const id = setInterval(() => { refetchHomes(); }, 15_000);
    return () => clearInterval(id);
  }, [refetchHomes]);
  const homes = liveHomes ?? homesProp;
  // Tick every second so the "ago" label recomputes between refetches.
  const [, setNow] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setNow(n => n + 1), 1_000);
    return () => clearInterval(id);
  }, []);
  // The cloud relay comes with the paid plan; Basic runs on your own Mac only.
  const isCloudPlan = isPaidPlan(accountType);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [region, setRegion] = useState(guessRegion());
  const [appleId, setAppleId] = useState('');
  const [loading, setLoading] = useState(false);
  const handleSelectHome = (home: HomeKitHome) => onSelectHome(home.id);
  const livePricing = usePricing();
  const PLACEHOLDER_PRICE = { amount: 0, symbol: '', formatted: '—' };
  const pricing = livePricing ?? (
    isNativePurchaseAvailable()
      ? { standard: PLACEHOLDER_PRICE }
      : getPricing()
  );

  const openExternalUrl = (url: string) => {
    return (e: React.MouseEvent) => {
      const w = window as any;
      if (w.webkit?.messageHandlers?.homecast) {
        e.preventDefault();
        w.webkit.messageHandlers.homecast.postMessage({ action: 'openUrl', url });
      }
    };
  };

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
    skip: !isCloudPlan || isCommunity,
  });
  const allowance = allowanceData?.account;
  const canAdd = canAddCloudHome(allowance);

  // The relays, fetched when the dialog opens. If the server doesn't know
  // this field yet the query errors and the dialog keeps its region dropdown.
  const { data: relaysData, error: relaysError, refetch: refetchRelays } = useQuery<AvailableCloudRelaysResponse>(AVAILABLE_CLOUD_RELAYS, {
    variables: { region },
    fetchPolicy: 'network-only',
    skip: !isCloudPlan || isCommunity || !addDialogOpen || !canAdd,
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

  const enrollments = (data?.myCloudManagedEnrollments || []).filter(e => e.status !== 'cancelled');
  const enrolledHomeNames = new Set(enrollments.map(e => e.homeName.toLowerCase()));
  const selfHostedHomes = homes.filter(h => !enrolledHomeNames.has(h.name.toLowerCase()));

  const isOwned = (h: HomeKitHome) => !h.role || h.role === 'owner';
  const ownedHomes = homes.filter(isOwned);
  const sharedHomes = homes.filter(h => !isOwned(h));
  const ownedSelfHostedHomes = selfHostedHomes.filter(isOwned);
  const sharedSelfHostedHomes = selfHostedHomes.filter(h => !isOwned(h));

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
      toast.success('Home removed from cloud relay');
      refetchAllowance();
      setCancelledEnrollment(enrollment || { id: enrollmentId, homeName: '', status: 'cancelled', inviteEmail: null, matchedHomeName: null, needsHomeId: false, createdAt: '', matchedAt: null });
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

  if (!isCloudPlan) {
    return (
      <div className="space-y-3">
        {!isCommunity && (
          <div className="rounded-lg border bg-muted/30 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <Info className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
              <div className="space-y-1">
                <p className="text-sm font-medium">Cloud Relay</p>
                <p className="text-xs text-muted-foreground">
                  Always-on relay hosted by Homecast, with no Mac needed. Included in the Standard plan ({pricing.standard.formatted}/mo).
                  The number of homes on our cloud relays is limited and subject to fair use.
                </p>
              </div>
            </div>
            {!cloudSignupsAvailable ? (
              <p className="text-xs text-muted-foreground text-center">{CLOUD_SIGNUPS_PAUSED}</p>
            ) : (
              <Button size="sm" className="w-full text-xs" onClick={handleUpgradeForCloudRelay}>
                Upgrade to Standard for {pricing.standard.formatted}/mo
              </Button>
            )}
          </div>
        )}

        {ownedHomes.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Your Homes</p>
            {ownedHomes.map((home) => (
              <SelfHostedHomeCard key={home.id} home={home} onClick={() => handleSelectHome(home)} />
            ))}
          </div>
        )}

        {sharedHomes.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Homes shared with you</p>
            {sharedHomes.map((home) => (
              <SelfHostedHomeCard key={home.id} home={home} onClick={() => handleSelectHome(home)} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="space-y-2">
        {enrollmentsLoading ? (
          <p className="text-xs text-muted-foreground py-4 text-center">Loading homes...</p>
        ) : (
          <>
            {enrollments.length === 0 && selfHostedHomes.length === 0 && (
              <p className="text-xs text-muted-foreground py-4 text-center">No homes connected yet.</p>
            )}

            {!isCommunity && enrollments.map((enrollment) => {
              // Find matching HomeKitHome for this enrollment (by name match)
              const matchedHome = homes.find(h => h.name.toLowerCase() === (enrollment.matchedHomeName || enrollment.homeName).toLowerCase());
              return (
              <EnrollmentCard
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
                onEditAppleId={async (appleId) => {
                  const r = await updateEnrollmentAppleId({ variables: { enrollmentId: enrollment.id, appleId } });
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
                developerMode={developerMode}
                onClick={matchedHome ? () => handleSelectHome(matchedHome) : undefined}
              />
              );
            })}

            {ownedSelfHostedHomes.map((home) => (
              <SelfHostedHomeCard
                key={home.id}
                home={home}
                onSwitchToCloud={() => { setRegion(guessRegion()); setAppleId(''); setAddDialogOpen(true); }}
                onClick={() => handleSelectHome(home)}
              />
            ))}

            {sharedSelfHostedHomes.length > 0 && (
              <>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground pt-1">Homes shared with you</p>
                {sharedSelfHostedHomes.map((home) => (
                  <SelfHostedHomeCard key={home.id} home={home} onClick={() => handleSelectHome(home)} />
                ))}
              </>
            )}
          </>
        )}

        {!isCommunity && (
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => { setRegion(guessRegion()); setAppleId(''); setAddDialogOpen(true); }}
          >
            <Plus className="h-4 w-4 mr-2" />
            Add Home to Cloud Relay
          </Button>
        )}
      </div>

      <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <DialogContent className="sm:max-w-sm" style={{ zIndex: 10030 }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Cloud className="h-4 w-4" /> Add Home to Cloud Relay
            </DialogTitle>
            <DialogDescription className="sr-only">Add a home to the cloud relay</DialogDescription>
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
            <p className="text-sm font-medium text-center">Home removed from cloud relay</p>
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
