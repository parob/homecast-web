import { useState, useCallback, useEffect } from 'react';
import { useQuery, useMutation } from '@apollo/client/react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CLOUD_PLAN_HOMES } from '@/lib/cloud-relay-copy';
import { Cloud, Users, ArrowLeft, Copy, Check, ChevronDown, ChevronUp, ChevronRight, LaptopMinimal, Tv, Sparkle } from 'lucide-react';
import { usePricing } from '@/lib/pricing';
import { isPaidPlan } from '@/lib/plan';
import { purchasePlan } from '@/lib/purchase';
import { ACCEPT_HOME_INVITATION, REJECT_HOME_INVITATION } from '@/lib/graphql/mutations';
import { GET_PENDING_INVITATIONS } from '@/lib/graphql/queries';
import type { GetPendingInvitationsResponse, PendingInvitation } from '@/lib/graphql/types';
import { toast } from 'sonner';
import { config, isCommunity, getRelayAddress } from '@/lib/config';
import { probeRelay, type RelayHealth } from '@/lib/relay-probe';
import { isRelayCapable } from '@/native/homekit-bridge';
import { isMacDevice } from '@/lib/platform';
import { setupOptions, type SetupOptionId } from '@/lib/setup-options';
import { canOfferDemoHome, openDemoHome } from '@/demo/entry';
import { InfoButton } from '@/components/settings/kit';
import { HomeHubCheck } from '@/components/HomeHubCheck';
import { MacLinkButton } from '@/components/MacLinkButton';
import { recordSetupEvent, type SetupEvent } from '@/lib/setup-events';

export type SetupPath = 'mac-relay' | 'cloud-relay' | 'shared-home' | 'skipped';

type WizardStep = 'intent' | 'mac-setup' | 'cloud-setup' | 'shared-home';

interface OnboardingOverlayProps {
  isInMacApp: boolean;
  isInMobileApp?: boolean;
  onComplete: (setupPath: SetupPath, enrollmentId?: string) => void;
  onUpgradeStandard: () => void;
  userEmail: string;
  onInvalidateHomes?: () => void;
  cloudSignupsAvailable?: boolean;
  accountType?: string;
  /** Free days a subscription bought here would start with; 0 for none. */
  trialDays?: number;
  initialStep?: WizardStep;
  /** The account already has at least one home (owned or shared with them). */
  hasHomes?: boolean;
  /**
   * Close the wizard and open Settings → Homes, which owns the real add-a-home
   * flow (Apple ID + region + the invitation the relay is waiting for). Someone
   * who already pays for Cloud, or already has a home, needs that — not a
   * first-run pitch with a price on it.
   */
  onAddHomeInSettings?: () => void;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    const win = window as Window & { webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string; text?: string }) => void } } } };
    if (win.webkit?.messageHandlers?.homecast) {
      win.webkit.messageHandlers.homecast.postMessage({ action: 'copy', text });
    } else {
      navigator.clipboard.writeText(text);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [text]);
  return (
    <button onClick={handleCopy} className="text-xs px-2 py-1 rounded hover:bg-muted transition-colors">
      {copied ? <Check className="h-3 w-3 text-green-500" /> : <Copy className="h-3 w-3 text-muted-foreground" />}
    </button>
  );
}

function CollapsibleHelp({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border bg-muted/30">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">
        {title}
        {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
      </button>
      {open && <div className="px-3 pb-3 text-xs text-muted-foreground space-y-1">{children}</div>}
    </div>
  );
}

const SETUP_OPTION_ICONS: Record<SetupOptionId, typeof Tv> = {
  mac: LaptopMinimal,
  hub: Tv,
  invitation: Users,
  demo: Sparkle,
};

const SETUP_OPTION_EVENT: Record<SetupOptionId, SetupEvent> = {
  mac: 'chose_mac',
  hub: 'chose_hub',
  invitation: 'chose_invitation',
  demo: 'opened_demo',
};

const SETUP_OPTION_STEP: Record<Exclude<SetupOptionId, 'demo'>, WizardStep> = {
  mac: 'mac-setup',
  hub: 'cloud-setup',
  invitation: 'shared-home',
};

/**
 * "What do you have at home?" — one question, and an answer for everyone.
 *
 * The answers are nouns because that is what the person knows. They arrive
 * knowing there is a Mac on the desk, an Apple TV under the television, or an
 * email from whoever set the home up; "relay" and "cloud" are our words for
 * what happens next. What each one costs and needs is on the step it leads to.
 * Someone with none of them is not sent away: "None of these yet" opens the
 * demo home, where "Connect yours" brings them back here.
 * The wording, order and every account variant live in `lib/setup-options.ts`.
 */
function IntentStep({ isInMacApp, onSelect, cloudSignupsAvailable = true, accountType, hasHomes, onAddHomeInSettings }: {
  isInMacApp: boolean;
  onSelect: (step: WizardStep) => void;
  cloudSignupsAvailable?: boolean;
  accountType?: string;
  hasHomes?: boolean;
  onAddHomeInSettings?: () => void;
}) {
  const options = setupOptions({
    onMac: isMacDevice(),
    isInMacApp,
    accountType,
    hasHomes,
    canAddInSettings: Boolean(onAddHomeInSettings),
    cloudSignupsAvailable,
    offerDemo: canOfferDemoHome(isInMacApp),
  });

  const choose = (id: SetupOptionId, opensSettings?: boolean) => {
    recordSetupEvent(SETUP_OPTION_EVENT[id]);
    if (id === 'demo') openDemoHome();
    else if (opensSettings) onAddHomeInSettings!();
    else onSelect(SETUP_OPTION_STEP[id]);
  };

  return (
    <div className="space-y-2 pt-2" data-testid="setup-intent">
      {options.map(option => {
        const Icon = SETUP_OPTION_ICONS[option.id];
        return (
          <button
            key={option.id}
            type="button"
            data-testid={`setup-option-${option.id}`}
            disabled={option.disabled}
            onClick={() => choose(option.id, option.opensSettings)}
            className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors ${
              option.disabled
                ? 'cursor-default opacity-60'
                : option.highlight
                  ? 'border-primary bg-primary/5 hover:bg-primary/10'
                  : 'hover:border-primary/50 hover:bg-muted/40'
            }`}
          >
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${option.highlight ? 'bg-primary' : 'bg-muted'}`}>
              <Icon className={`h-4 w-4 ${option.highlight ? 'text-primary-foreground' : 'text-muted-foreground'}`} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{option.title}</span>
              <span className="block text-xs text-muted-foreground">{option.detail}</span>
              {option.planNote && (
                <span className="mt-0.5 flex items-center gap-1 text-xs font-medium text-green-600">
                  <Check className="h-3 w-3" />
                  {option.planNote}
                </span>
              )}
            </span>
            {!option.disabled && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
          </button>
        );
      })}
    </div>
  );
}

function MacSetupStep({ isInMacApp, isInMobileApp, userEmail, onComplete, onUpgradeStandard, onBack, pricing, accountType, trialDays }: {
  userEmail: string;
  trialDays: number;
  isInMacApp: boolean;
  isInMobileApp?: boolean;
  onComplete: () => void;
  onUpgradeStandard: () => void;
  onBack: () => void;
  pricing: NonNullable<ReturnType<typeof usePricing>>;
  accountType?: string;
}) {
  const openAppStore = useCallback(() => {
    const w = window as any;
    if (w.webkit?.messageHandlers?.homecast) {
      w.webkit.messageHandlers.homecast.postMessage({ action: 'openUrl', url: config.appStoreUrl });
    } else {
      window.open(config.appStoreUrl, '_blank');
    }
  }, []);

  return (
    <div className="space-y-4 py-2">
      {!isInMacApp && (
        <>
          {isMacDevice() ? (
            <div className="flex justify-center">
              <Button variant="outline" size="sm" onClick={openAppStore} className="gap-2">
                Download on the App Store
              </Button>
            </div>
          ) : (
            <MacLinkButton userEmail={userEmail} />
          )}

          <div className="space-y-1.5 text-xs text-muted-foreground">
            <p>1. {isMacDevice() ? 'Download Homecast for Mac' : 'Open the link on your Mac and install Homecast'}</p>
            <p>2. Sign in. It connects automatically</p>
            <p>3. {isInMobileApp ? 'Your home appears in this app' : 'This page updates when your Mac connects'}</p>
          </div>

          <div className="border-t" />
        </>
      )}

      {isInMacApp && (
        <p className="text-sm text-center text-muted-foreground">
          Your Mac is connected and ready to relay your Apple Home accessories. Keep it running for remote access.
        </p>
      )}

      {isPaidPlan(accountType) ? (
        <div className="rounded-lg border border-primary/50 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium">Standard</h3>
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-green-500/10 text-green-600">Current plan</span>
          </div>
          <p className="text-xs text-muted-foreground">Unlimited accessories · {pricing.standard.formatted}/mo</p>
          <Button size="sm" className="w-full text-xs" onClick={onComplete}>
            Continue
          </Button>
        </div>
      ) : (
        <>
          <p className="text-xs font-medium text-muted-foreground">Choose your plan:</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border p-3 space-y-2 flex flex-col">
              <h3 className="text-sm font-medium">Basic</h3>
              <p className="text-xs text-muted-foreground flex-1">10 accessories</p>
              <p className="text-sm font-medium">Free</p>
              <Button variant="outline" size="sm" className="w-full text-xs" onClick={onComplete}>
                Get started
              </Button>
            </div>
            <div className="rounded-lg border border-primary/50 p-3 space-y-2 flex flex-col">
              <h3 className="text-sm font-medium">Standard</h3>
              <p className="text-xs text-muted-foreground flex-1">Unlimited accessories</p>
              <p className="text-sm font-medium">{trialDays > 0 ? `${trialDays} days free, then ` : ''}{pricing.standard.formatted}/mo</p>
              <Button size="sm" className="w-full text-xs" onClick={() => { onComplete(); onUpgradeStandard(); }}>
                {trialDays > 0 ? 'Start free trial' : 'Subscribe'}
              </Button>
            </div>
          </div>
        </>
      )}

      {!isInMacApp && (
        <p className="text-xs text-muted-foreground text-center">
          Your Mac must stay on for remote access to work.
        </p>
      )}

      <Button variant="ghost" size="sm" className="w-full text-xs" onClick={onBack}>
        <ArrowLeft className="h-3 w-3 mr-1" /> Back
      </Button>
    </div>
  );
}

function CloudSetupStep({ onComplete, onBack, pricing, cloudSignupsAvailable = true, hasPaidPlan, hasHomes, onAddHomeInSettings, trialDays }: {
  trialDays: number;
  onComplete: (enrollmentId?: string) => void;
  onBack: () => void;
  pricing: NonNullable<ReturnType<typeof usePricing>>;
  cloudSignupsAvailable?: boolean;
  /** Already on Standard (or a relay account): the cloud relay is included, nothing to buy. */
  hasPaidPlan?: boolean;
  hasHomes?: boolean;
  onAddHomeInSettings?: () => void;
}) {
  const [loading, setLoading] = useState(false);

  // The cloud relay is part of Standard, so this step sells Standard.
  // Paying doesn't register a home. The home is added straight afterwards, in
  // Settings → Homes, where the customer gives the Apple ID they'll invite
  // from and can change the relay. Stripe returns there on its own (the
  // checkout=success redirect); an in-app purchase finishes here, so hand
  // over the same way.
  const handleCheckout = useCallback(async () => {
    setLoading(true);
    try {
      const result = await purchasePlan();
      if (result.upgraded) {
        toast.success("You're on Standard");
        if (onAddHomeInSettings) onAddHomeInSettings();
        else onComplete();
      } else if (result.redirectUrl) {
        window.location.href = result.redirectUrl;
      } else if (result.error) {
        toast.error(result.error);
      }
    } finally {
      setLoading(false);
    }
  }, [onComplete, onAddHomeInSettings]);

  // Already subscribed, or already running homes: this step's job is checkout,
  // and there is nothing to check out. Settings → Homes owns adding a home to
  // an existing plan, so hand over rather than quoting a price again.
  if (onAddHomeInSettings && (hasPaidPlan || hasHomes)) {
    return (
      <div className="space-y-4 py-2">
        {hasPaidPlan && (
          <p className="text-xs font-medium text-green-600 flex items-center gap-1">
            <Check className="h-3 w-3" />
            Standard plan active · cloud relay included
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {hasPaidPlan
            ? "You're already subscribed, so there's nothing to buy. Register the home and we'll show you the invitation to send your relay from Apple Home."
            : 'Homes are added in Settings, alongside the ones you already have.'}
        </p>
        <Button size="sm" className="w-full text-xs" onClick={onAddHomeInSettings}>
          {hasPaidPlan ? 'Register a home' : 'Add a home in Settings'}
        </Button>
        <Button variant="ghost" size="sm" className="w-full text-xs" onClick={onBack}>
          <ArrowLeft className="h-3 w-3 mr-1" /> Back
        </Button>
      </div>
    );
  }

  if (!cloudSignupsAvailable) {
    return (
      <div className="space-y-4 py-2">
        <div className="rounded-lg border p-4 space-y-2 text-center">
          <Cloud className="h-8 w-8 text-muted-foreground mx-auto" />
          <p className="text-sm font-medium">Cloud relay is at capacity</p>
          <p className="text-xs text-muted-foreground">
            We're currently at capacity for new cloud relay signups. Please check back soon.
          </p>
        </div>
        <Button variant="ghost" size="sm" className="w-full text-xs" onClick={onBack}>
          <ArrowLeft className="h-3 w-3 mr-1" /> Back
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4 py-2">
      {/* The header already says "Always on, and run by us". */}
      <div className="flex items-center gap-1">
        <p className="text-sm text-muted-foreground">No Mac needed</p>
        <InfoButton label="What happens after subscribing">
          <p>
            After subscribing you'll add your home: we'll suggest a relay, and you'll
            invite it from the Apple Home app.
          </p>
        </InfoButton>
      </div>

      <div className="rounded-lg border border-primary/50 p-3 space-y-2 flex flex-col">
        <h3 className="text-sm font-medium">Standard</h3>
        <p className="text-xs text-muted-foreground flex-1">Unlimited accessories · cloud relay included</p>
        <p className="text-xs text-muted-foreground">{CLOUD_PLAN_HOMES} Email us if you need more.</p>
        <p className="text-sm font-medium">{trialDays > 0 ? `${trialDays} days free, then ` : ''}{pricing.standard.formatted}/mo</p>
        {trialDays > 0 && (
          <p className="text-xs text-muted-foreground">Card needed. Cancel before the {trialDays} days are up and you pay nothing.</p>
        )}
        <HomeHubCheck />
        <Button size="sm" className="w-full text-xs" onClick={handleCheckout} disabled={loading}>
          {loading ? 'Loading...' : trialDays > 0 ? 'Start free trial' : 'Subscribe'}
        </Button>
      </div>

      <Button variant="ghost" size="sm" className="w-full text-xs" onClick={onBack}>
        <ArrowLeft className="h-3 w-3 mr-1" /> Back
      </Button>
    </div>
  );
}

function SharedHomeStep({ userEmail, onComplete, onBack, onInvalidateHomes }: {
  userEmail: string;
  onComplete: () => void;
  onBack: () => void;
  onInvalidateHomes?: () => void;
}) {
  const { data, loading: invitationsLoading, refetch } = useQuery<GetPendingInvitationsResponse>(GET_PENDING_INVITATIONS, {
    fetchPolicy: 'network-only',
  });
  const [acceptInvitation] = useMutation(ACCEPT_HOME_INVITATION);
  const [rejectInvitation] = useMutation(REJECT_HOME_INVITATION);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const invitations = data?.pendingInvitations || [];

  const handleAccept = useCallback(async (invitation: PendingInvitation) => {
    setActionLoading(invitation.id);
    try {
      await acceptInvitation({ variables: { homeId: invitation.homeId } });
      onInvalidateHomes?.();
      toast.success(`Joined ${invitation.homeName}!`);
      onComplete();
    } catch {
      toast.error('Failed to accept invitation');
    } finally {
      setActionLoading(null);
    }
  }, [acceptInvitation, onComplete, onInvalidateHomes]);

  const handleReject = useCallback(async (invitation: PendingInvitation) => {
    setActionLoading(invitation.id);
    try {
      await rejectInvitation({ variables: { homeId: invitation.homeId } });
      toast.success('Invitation declined');
      refetch();
    } catch {
      toast.error('Failed to decline invitation');
    } finally {
      setActionLoading(null);
    }
  }, [rejectInvitation, refetch]);

  if (invitationsLoading) {
    return (
      <div className="flex justify-center py-8">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (invitations.length > 0) {
    return (
      <div className="space-y-4 py-2">
        <p className="text-sm text-muted-foreground">You've been invited to:</p>
        <div className="space-y-2">
          {invitations.map((inv) => (
            <div key={inv.id} className="rounded-lg border p-3 space-y-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">{inv.homeName}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Invited by {inv.inviterName} · Role: {inv.role}
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  className="flex-1 text-xs"
                  onClick={() => handleAccept(inv)}
                  disabled={actionLoading === inv.id}
                >
                  Accept
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1 text-xs"
                  onClick={() => handleReject(inv)}
                  disabled={actionLoading === inv.id}
                >
                  Decline
                </Button>
              </div>
            </div>
          ))}
        </div>
        <Button variant="ghost" size="sm" className="w-full text-xs" onClick={onBack}>
          <ArrowLeft className="h-3 w-3 mr-1" /> Back
        </Button>
      </div>
    );
  }

  // No pending invitations
  return (
    <div className="space-y-4 py-2">
      <p className="text-sm font-medium">No invitations yet</p>
      <p className="text-xs text-muted-foreground">
        Ask the home owner to invite you using your email address:
      </p>
      <div className="flex items-center gap-2 rounded-lg border px-3 py-2">
        <span className="text-sm flex-1 truncate">{userEmail}</span>
        <CopyButton text={userEmail} />
      </div>
      <p className="text-xs text-muted-foreground">
        You'll see the invitation here and in your email once they send it.
      </p>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" className="flex-1 text-xs" onClick={onBack}>
          <ArrowLeft className="h-3 w-3 mr-1" /> Back
        </Button>
        <Button variant="outline" size="sm" className="flex-1 text-xs" onClick={onComplete}>
          Done
        </Button>
      </div>
    </div>
  );
}

const stepTitles: Record<WizardStep, string> = {
  intent: 'What do you have at home?',
  'mac-setup': 'Set up your Mac relay',
  'cloud-setup': 'Set up your cloud relay',
  'shared-home': 'Join a shared home',
};

const stepDescriptions: Record<WizardStep, string> = {
  intent: 'Homecast reaches your Apple Home through one of these.',
  'mac-setup': 'Get started with your Mac as a HomeKit relay',
  'cloud-setup': 'Always on, and run by us',
  'shared-home': 'Check for home invitations',
};


/**
 * First run, Community edition.
 *
 * The wizard below this one asks which cloud plan you want and how your Mac
 * should reach the cloud relay. In Community none of that exists: there is no
 * account, no subscription, no accessory limit, and the relay is the machine
 * you are already looking at. Showing someone a price list for something they
 * have already installed for free is worse than showing them nothing.
 *
 * So this says the two things that are actually true and actionable on day
 * one: here is the address your other devices need, and your home currently
 * has no password on it.
 */
function CommunitySetupStep({ onComplete, onOpenSettings }: {
  onComplete: () => void;
  onOpenSettings?: () => void;
}) {
  const onRelay = isRelayCapable();
  const [health, setHealth] = useState<RelayHealth | null>(null);

  useEffect(() => {
    // On the relay the page origin is loopback, which /health answers for —
    // and its `addresses` are the ones another device can actually use.
    const target = getRelayAddress() ?? window.location.origin;
    void probeRelay(target, 4000).then(setHealth);
  }, []);

  const address = health?.addresses?.[0] ?? getRelayAddress() ?? null;
  const unprotected = health?.authEnabled === false;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {onRelay
          ? 'Everything runs on this Mac. No account, no subscription, no limit on accessories.'
          : `You're connected to ${health?.name || 'your relay'}. Everything runs on that Mac, and nothing leaves your network.`}
      </p>

      {onRelay && (
        <div className="rounded-lg border p-3 space-y-2">
          <div className="flex items-center gap-1">
            <p className="text-sm font-medium">Add your other devices</p>
            <InfoButton label="How to add your other devices">
              <p>
                Open Homecast on an iPhone or iPad and pick this Mac from the list. There is
                nothing to type. In a browser, use the address below.
              </p>
            </InfoButton>
          </div>
          {address ? (
            <div className="flex items-center gap-2">
              <code className="text-xs font-mono truncate">{address}</code>
              <CopyButton text={address} />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Starting the local server…</p>
          )}
        </div>
      )}

      {unprotected && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
          <div className="flex items-center gap-1">
            <p className="text-sm font-medium">Set a password</p>
            <InfoButton label="Why set a password">
              <p>
                Anyone who can reach {onRelay ? 'this Mac' : 'your relay'} on the network can control
                your home. That is fine at home on your own Wi-Fi, and not fine anywhere else.
              </p>
            </InfoButton>
          </div>
          <p className="text-xs text-muted-foreground">Anyone on your network can control it.</p>
          {onOpenSettings && (
            <Button variant="outline" size="sm" className="text-xs" onClick={() => { onComplete(); onOpenSettings(); }}>
              Open settings
            </Button>
          )}
        </div>
      )}

      {onRelay && (
        <div className="rounded-lg border p-3 space-y-2">
          <div className="flex items-center gap-1">
            <p className="text-sm font-medium">Away from home</p>
            <InfoButton label="Using Homecast away from home">
              <p>
                Run a mesh VPN like Tailscale on this Mac and your phone, and Homecast will find
                its way over it on its own. It learns the address the first time you connect here.
              </p>
            </InfoButton>
          </div>
        </div>
      )}

      <Button className="w-full" onClick={onComplete}>Done</Button>
    </div>
  );
}

export function OnboardingOverlay({ isInMacApp, isInMobileApp, onComplete, onUpgradeStandard, userEmail, onInvalidateHomes, cloudSignupsAvailable = true, accountType, trialDays = 0, initialStep = 'intent', hasHomes, onAddHomeInSettings }: OnboardingOverlayProps) {
  const [step, setStep] = useState<WizardStep>(initialStep);
  useEffect(() => {
    if (initialStep === 'intent') recordSetupEvent('welcome_shown');
  }, [initialStep]);
  const pricing = usePricing();
  // The cloud relay comes with Standard; a relay account needs no plan at all.
  const hasPaidPlan = isPaidPlan(accountType) || accountType === 'managed';
  /** Nothing to sell and nothing to name — Settings → Homes takes it from here. */
  const cloudHandsOffToSettings = Boolean(onAddHomeInSettings) && (hasPaidPlan || Boolean(hasHomes));

  const handleIntentSelect = useCallback((selected: WizardStep) => {
    setStep(selected);
  }, []);

  const handleMacComplete = useCallback(() => {
    onComplete('mac-relay');
  }, [onComplete]);

  const handleCloudComplete = useCallback((enrollmentId?: string) => {
    onComplete('cloud-relay', enrollmentId);
  }, [onComplete]);

  const handleSharedComplete = useCallback(() => {
    onComplete('shared-home');
  }, [onComplete]);

  // Community has no plan to choose and no price to wait for, so it branches
  // out before the pricing gate below — which would otherwise hold this dialog
  // closed forever on a build with no StoreKit prices to load.
  if (isCommunity) {
    return (
      <Dialog open onOpenChange={() => onComplete('skipped')}>
        <DialogContent
          className="sm:max-w-md overflow-y-auto overscroll-contain"
          style={{ zIndex: 10050, ...(isInMacApp ? { marginTop: 33, maxHeight: 'calc(100dvh - 4rem)' } : null) }}
        >
          <DialogHeader>
            <DialogTitle className="text-center text-lg">Homecast Community</DialogTitle>
            <DialogDescription className="text-center text-sm text-muted-foreground">
              Your home, on your own hardware
            </DialogDescription>
          </DialogHeader>
          <CommunitySetupStep
            onComplete={() => onComplete('skipped')}
            onOpenSettings={onAddHomeInSettings}
          />
        </DialogContent>
      </Dialog>
    );
  }

  // Inside the App Store WKWebView, native StoreKit prices haven't loaded yet
  // on first render. Don't show the dialog with web prices baked in.
  if (!pricing) return null;

  return (
    <Dialog open onOpenChange={() => {
      if (step === 'intent') {
        recordSetupEvent('welcome_closed');
        onComplete('skipped');
      } else setStep('intent');
    }}>
      <DialogContent
        // No max-h here: this is the tallest dialog in the app, so it takes
        // DialogContent's safe-area-aware cap rather than a plain 100dvh one
        // that slid its header under the iPhone's status bar.
        className="sm:max-w-md overflow-y-auto overscroll-contain"
        // The Mac app's window owns the top 33px for its title bar, and the
        // dialog centres against the whole window — so a tall step slid its
        // header up underneath it. Capping the height keeps it inside, and the
        // offset keeps a full-height one clear of the bar. (Catalyst reports no
        // safe-area insets, so this replaces the cap rather than fighting it.)
        style={{
          zIndex: 10050,
          ...(isInMacApp ? { marginTop: 33, maxHeight: 'calc(100dvh - 4rem)' } : null),
        }}
        // Radix focuses the first button, which drew a ring round the top
        // answer as though it were already chosen. The dialog itself still
        // takes focus, so Tab starts at the first answer.
        onOpenAutoFocus={event => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="text-center text-lg">
            {step === 'cloud-setup' && cloudHandsOffToSettings ? 'Register a home' : stepTitles[step]}
          </DialogTitle>
          <DialogDescription className="text-center text-sm text-muted-foreground">
            {/* The default description asks for a home name. That step doesn't
                ask for one when there's nothing to buy. */}
            {step === 'cloud-setup' && cloudHandsOffToSettings
              ? (hasPaidPlan ? 'Add a home to your cloud relay' : 'Add a home to your account')
              : stepDescriptions[step]}
          </DialogDescription>
        </DialogHeader>

        {step === 'intent' && (
          <IntentStep
            isInMacApp={isInMacApp}
            onSelect={handleIntentSelect}
            cloudSignupsAvailable={cloudSignupsAvailable}
            accountType={accountType}
            hasHomes={hasHomes}
            onAddHomeInSettings={onAddHomeInSettings}
          />
        )}

        {step === 'mac-setup' && (
          <MacSetupStep
            isInMacApp={isInMacApp}
            isInMobileApp={isInMobileApp}
            userEmail={userEmail}
            trialDays={trialDays}
            onComplete={handleMacComplete}
            onUpgradeStandard={onUpgradeStandard}
            onBack={() => setStep('intent')}
            pricing={pricing}
            accountType={accountType}
          />
        )}

        {step === 'cloud-setup' && (
          <CloudSetupStep
            onComplete={handleCloudComplete}
            trialDays={trialDays}
            onBack={() => setStep('intent')}
            pricing={pricing}
            cloudSignupsAvailable={cloudSignupsAvailable}
            hasPaidPlan={hasPaidPlan}
            hasHomes={hasHomes}
            onAddHomeInSettings={onAddHomeInSettings}
          />
        )}

        {step === 'shared-home' && (
          <SharedHomeStep
            userEmail={userEmail}
            onComplete={handleSharedComplete}
            onBack={() => setStep('intent')}
            onInvalidateHomes={onInvalidateHomes}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
