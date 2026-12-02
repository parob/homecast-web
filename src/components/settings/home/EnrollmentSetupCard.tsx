import { useState, type ReactNode } from 'react';
import { Cloud } from 'lucide-react';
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
import { CopyButton, CollapsibleHelp } from '@/components/SetupState';
import { regionLabel } from '@/lib/regions';
import { cn } from '@/lib/utils';
import {
  ENROLLMENT_STEPS, enrollmentDisplayName, enrollmentStatusLine, enrollmentStep,
} from '@/lib/homes-list';
import type { CustomerEnrollmentInfo } from '@/lib/graphql/types';

/**
 * One cloud relay home that is not finished being set up.
 *
 * It used to be a card in the same pile as the homes that work, told apart only
 * by a coloured badge, with whatever it needed from you somewhere inside it.
 * Setting up is three steps the customer and the relay take in turn, so the
 * card now says so: which step it is on, and under that, the one thing to do
 * (or wait for) next.
 */

type Outcome = { success: boolean; error?: string | null };

function statusBadge(status: string) {
  switch (status) {
    case 'pending':
      return <Badge variant="secondary" className="px-1.5 py-0 text-[10px] bg-yellow-500/20 text-yellow-700 dark:text-yellow-400">Pending</Badge>;
    case 'invite_sent':
      return <Badge variant="secondary" className="px-1.5 py-0 text-[10px] bg-blue-500/20 text-blue-700 dark:text-blue-400">Invite sent</Badge>;
    case 'needs_home_id':
      return <Badge variant="secondary" className="px-1.5 py-0 text-[10px] bg-orange-500/20 text-orange-700 dark:text-orange-400">Action needed</Badge>;
    case 'awaiting_relay':
      return <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">Awaiting relay</Badge>;
    case 'expired':
      return <Badge variant="secondary" className="px-1.5 py-0 text-[10px] bg-muted text-muted-foreground">Expired</Badge>;
    default:
      return <Badge variant="outline" className="px-1.5 py-0 text-[10px]">{status}</Badge>;
  }
}

function HelpStep({ n, children }: { n: number; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold">{n}</span>
      <span>{children}</span>
    </div>
  );
}

/** The three steps, with the one being waited on marked. */
function SetupSteps({ current }: { current: 0 | 1 | 2 | null }) {
  return (
    <ol className="grid grid-cols-3 gap-2" aria-label="Setup steps">
      {ENROLLMENT_STEPS.map((label, i) => {
        const done = current !== null && i < current;
        const now = current === i;
        return (
          <li
            key={label}
            aria-current={now ? 'step' : undefined}
            className={cn('min-w-0 text-xs', now ? 'font-semibold text-foreground' : 'text-muted-foreground')}
          >
            <span
              className={cn('mb-1.5 block h-1 rounded-full', now ? 'bg-primary' : done ? 'bg-primary/40' : 'bg-muted')}
              aria-hidden="true"
            />
            {i + 1} · {label}
            {done && <span className="sr-only"> (done)</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function EnrollmentSetupCard({
  enrollment, onCancel, onConfirmInvite, onResetInvite, onVerifyCode, onEditAppleId, onRestart, onOpenHome, developerMode,
}: {
  enrollment: CustomerEnrollmentInfo;
  onCancel: () => void;
  onConfirmInvite: () => void;
  onResetInvite: () => void;
  onVerifyCode?: (code: string) => Promise<Outcome>;
  onEditAppleId?: (appleId: string) => Promise<Outcome>;
  onRestart?: () => void;
  /** The home this enrolment is for, when the relay already reports it. */
  onOpenHome?: () => void;
  developerMode?: boolean;
}) {
  const [codeDraft, setCodeDraft] = useState('');
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [editingAppleId, setEditingAppleId] = useState(false);
  const [appleIdDraft, setAppleIdDraft] = useState(enrollment.customerAppleId || '');
  const [savingAppleId, setSavingAppleId] = useState(false);
  const [appleIdError, setAppleIdError] = useState<string | null>(null);

  const { status } = enrollment;
  const isInFlight = ['pending', 'invite_sent', 'awaiting_relay', 'needs_home_id'].includes(status);
  const step = enrollmentStep(enrollment);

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

  return (
    <div className="space-y-3.5 rounded-xl border bg-card p-4" data-testid="enrollment-setup-card" data-status={status}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Cloud className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
            <span className="min-w-0 break-words">{enrollmentDisplayName(enrollment)}</span>
            {statusBadge(status)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{enrollmentStatusLine(enrollment)}</p>
          {isInFlight && onEditAppleId && !editingAppleId && (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
              <span>Inviting from</span>
              <span className="min-w-0 break-all font-mono">{enrollment.customerAppleId || 'not set'}</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                className="font-medium text-primary hover:underline"
                onClick={() => { setAppleIdDraft(enrollment.customerAppleId || ''); setEditingAppleId(true); }}
              >
                Change
              </button>
            </p>
          )}
          {developerMode && enrollment.region && (
            <p className="mt-0.5 text-[11px] text-muted-foreground">Region: {regionLabel(enrollment.region)}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onOpenHome && (
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onOpenHome}>Open home</Button>
          )}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 text-xs text-destructive hover:text-destructive">
                Cancel setup
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent style={{ zIndex: 10050 }}>
              <AlertDialogHeader>
                <AlertDialogTitle>Cancel setup?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will cancel the cloud relay setup for this home.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep</AlertDialogCancel>
                <AlertDialogAction onClick={onCancel} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                  Cancel setup
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      {isInFlight && onEditAppleId && editingAppleId && (
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">Correct the Apple ID you'll invite the relay from:</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Input
              type="email"
              value={appleIdDraft}
              onChange={(e) => { setAppleIdDraft(e.target.value); setAppleIdError(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') void submitAppleId(); }}
              placeholder="you@icloud.com"
              className="h-8 min-w-[12rem] flex-1 text-sm"
            />
            <Button size="sm" className="h-8" onClick={() => void submitAppleId()} disabled={savingAppleId || !appleIdDraft.trim().includes('@')}>
              {savingAppleId ? 'Saving…' : 'Save'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8"
              onClick={() => { setEditingAppleId(false); setAppleIdDraft(enrollment.customerAppleId || ''); setAppleIdError(null); }}
              disabled={savingAppleId}
            >
              Cancel
            </Button>
          </div>
          {appleIdError && <p className="text-xs text-destructive">{appleIdError}</p>}
        </div>
      )}

      {status !== 'expired' && <SetupSteps current={step} />}

      {status === 'pending' && enrollment.inviteEmail && (
        <div className="space-y-2.5">
          {enrollment.customerAppleId && (
            <p className="text-xs text-muted-foreground">
              Send the invitation from <strong>{enrollment.customerAppleId}</strong> — the
              relay checks who the invite came from before accepting.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <p className="text-sm">In the Apple Home app, add this person as a <strong>Resident</strong>:</p>
            <div className="flex min-w-[14rem] flex-1 items-center gap-1.5 rounded-md border px-2.5 py-1">
              <span className="selectable min-w-0 flex-1 truncate font-mono text-xs">{enrollment.inviteEmail}</span>
              <CopyButton text={enrollment.inviteEmail} />
            </div>
          </div>
          <Button size="sm" onClick={onConfirmInvite}>I've sent the invite</Button>
          <CollapsibleHelp title="How to invite">
            <HelpStep n={1}>Open the <strong>Home</strong> app on your iPhone, iPad, or Mac</HelpStep>
            <HelpStep n={2}>Tap or click the <strong>+</strong> button, then select <strong>Add People</strong></HelpStep>
            <HelpStep n={3}>Choose the <strong>Resident</strong> role (not Guest)</HelpStep>
            <HelpStep n={4}>Enter the relay email address above in the <strong>To</strong> field</HelpStep>
            <HelpStep n={5}>Tap or click <strong>Send Invite</strong></HelpStep>
            <HelpStep n={6}>After the relay accepts, tap the relay user in <strong>Home Settings</strong> and enable <strong>"Add &amp; Edit Accessories"</strong> ("Allow Editing" on older iOS) so Homecast can create automations</HelpStep>
          </CollapsibleHelp>
        </div>
      )}

      {status === 'invite_sent' && !enrollment.codeEntryAvailable && (
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">
            Waiting for the relay to accept your invitation
            {enrollment.customerAppleId && (
              <> from <strong>{enrollment.customerAppleId}</strong></>
            )}
            . The relay checks who the invite came from, accepts it, and your home
            connects automatically — usually within a few hours.
          </p>
          <button
            type="button"
            className="text-xs text-muted-foreground underline hover:text-foreground"
            onClick={onResetInvite}
          >
            Something wrong? Review invite instructions
          </button>
        </div>
      )}

      {status === 'invite_sent' && enrollment.codeEntryAvailable && onVerifyCode && (
        <div className="space-y-2">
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
              aria-label="Homecast Code"
              className="h-8 w-28 font-mono text-sm uppercase tracking-widest"
            />
            <Button size="sm" className="h-8" onClick={() => void submitCode()} disabled={verifyingCode || codeDraft.trim().length < 4}>
              {verifyingCode ? 'Verifying…' : 'Verify Home'}
            </Button>
          </div>
          {codeError && <p className="text-xs text-destructive">{codeError}</p>}
          <CollapsibleHelp title="Where do I find the code?">
            <HelpStep n={1}>Open the <strong>Home</strong> app on your iPhone, iPad, or Mac</HelpStep>
            <HelpStep n={2}>Make sure the right home is selected (top-left home picker)</HelpStep>
            <HelpStep n={3}>Look for something named <strong>"Homecast Code XXXX"</strong> (it appears as a room or scene)</HelpStep>
            <HelpStep n={4}>Type the 4 characters after "Homecast Code" into the box above — it disappears automatically once verified</HelpStep>
            <p className="mt-1 text-muted-foreground">It's empty and does nothing — just how we deliver the code securely inside your home.</p>
          </CollapsibleHelp>
        </div>
      )}

      {status === 'awaiting_relay' && (
        <p className="text-xs text-muted-foreground">
          Every relay is full right now. Your home goes on the first one that frees up, and
          we'll email you when it's ready.
        </p>
      )}

      {status === 'expired' && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">Setup wasn't completed within 48 hours and has expired.</p>
          {onRestart && (
            <Button size="sm" variant="outline" onClick={onRestart}>Restart Setup</Button>
          )}
        </div>
      )}
    </div>
  );
}
