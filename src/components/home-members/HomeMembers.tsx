import { useState } from 'react';
import { Clock, Eye, Loader2, MailCheck, Trash2, UserPlus, Users, Zap } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { HomeMemberStatus } from '@/lib/graphql/types';
import { buildMemberRows, MEMBER_STATUS_LABELS, type HomeMemberRow } from '@/lib/home-members';
import { useHomeMembers } from './useHomeMembers';
import { SettingsGroup, useSettingsLayout } from '@/components/settings/kit';

/**
 * Who can use a home, and the controls to change that.
 *
 * This is the home's people list wherever it appears: as the People group on
 * the home's page in Settings, and in the home's Share dialog, where it was first written and was
 * the only place it lived — which on a touch device, where the sidebar has no
 * menu to open that dialog from, meant there was no way to reach it at all.
 *
 * Render it only for someone who can manage the home (owner or admin): the
 * server refuses the list to anyone else.
 */

const ROLES = ['admin', 'control', 'view'] as const;
const ROLE_LABELS: Record<string, string> = { owner: 'Owner', admin: 'Admin', control: 'Control', view: 'View' };
const ROLE_HINTS: Record<string, string> = {
  admin: 'Full management',
  control: 'Can control accessories',
  view: 'Can see accessories',
};
const ROLE_ICONS = { admin: Users, control: Zap, view: Eye } as const;

const STATUS_BADGE: Record<Exclude<HomeMemberStatus, 'active'>, {
  title: string;
  className: string;
  Icon: typeof Clock;
}> = {
  awaiting_signup: {
    title: 'Invitation sent. Nobody has signed up with this email yet — the home appears once they create an account and accept.',
    className: 'text-amber-600 dark:text-amber-400',
    Icon: Clock,
  },
  awaiting_acceptance: {
    title: 'They have a Homecast account. The invitation is waiting for them to accept it.',
    className: 'text-sky-600 dark:text-sky-400',
    Icon: MailCheck,
  },
};

function StatusBadge({ status }: { status: HomeMemberStatus }) {
  if (status === 'active') return null;
  const { title, className, Icon } = STATUS_BADGE[status];
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs', className)} title={title}>
      <Icon className="h-3 w-3" /> {MEMBER_STATUS_LABELS[status]}
    </span>
  );
}

interface HomeMembersProps {
  homeId: string;
  homeName: string;
  /** The home's owner, when known. Left out, the list shows members only. */
  ownerEmail?: string | null;
  /**
   * `settings-group` draws the list as the People group of a home's Settings
   * page — the kit's heading, card and rows, with the way on to Sharing.
   * `standalone` (the default) is the self-contained block a dialog embeds.
   */
  layout?: 'standalone' | 'settings-group';
  /**
   * `settings-group` only: end with the line pointing on to Sharing. Off on
   * Sharing itself, where it would be a link to the page you are on.
   */
  sharingLink?: boolean;
}

/** Up to two letters to stand for someone: their names' initials, or their email's first. */
function initials(display: string): string {
  const words = display.split('@')[0].split(' ').filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? '?').slice(0, 1);
  return letters.toUpperCase();
}

/**
 * One look wherever it appears. The Share dialog's copy used to wear that
 * dialog's own label row and a bare "+", so the same list read as two
 * different features depending on where you met it.
 */
export function HomeMembers({ homeId, homeName, ownerEmail, layout = 'standalone', sharingLink = true }: HomeMembersProps) {
  const { user } = useAuth();
  const { navigate } = useSettingsLayout();
  const {
    members, loading, error, refetch,
    invite, inviting, changeRole, updatingRole, remove, removing,
  } = useHomeMembers(homeId);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<string>('control');
  const [removeTarget, setRemoveTarget] = useState<HomeMemberRow | null>(null);

  const rows = buildMemberRows({ members, ownerEmail, selfEmail: user?.email });
  const onlyYou = !loading && !error && rows.every(r => r.isSelf);

  const closeInvite = () => {
    setInviteOpen(false);
    setEmail('');
    setRole('control');
  };
  const submitInvite = async () => {
    if (await invite(email, role)) closeInvite();
  };

  const inviteButton = (
    <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setInviteOpen(true)}>
      <UserPlus className="h-3.5 w-3.5" /> Invite
    </Button>
  );

  const inGroup = layout === 'settings-group';

  const memberRows = rows.map(row => {
    const display = row.name?.trim() || row.email;
    return (
      // Wraps on a narrow screen: the controls drop under the name
      // rather than squeezing the email into a column a few letters wide.
      <div
        key={row.key}
        className={cn('flex flex-wrap items-center gap-x-3 gap-y-1', inGroup ? 'min-h-[3.25rem] px-4 py-2.5' : 'gap-x-2 px-2 py-1.5')}
        data-testid="home-member-row"
      >
        {inGroup && (
          <span
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
              row.isSelf ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground',
            )}
            aria-hidden="true"
          >
            {initials(display)}
          </span>
        )}
        <div className="min-w-[11rem] flex-1">
          {/* Wrapped, never truncated: the email is who this row is, and
              on a phone there is no hover to read the rest of it. */}
          <div className={cn('break-all text-sm', inGroup && 'font-medium')}>
            {display}
            {row.isSelf && <span className="font-normal text-muted-foreground"> (you)</span>}
          </div>
          {row.name?.trim() && <div className="break-all text-xs text-muted-foreground">{row.email}</div>}
          <StatusBadge status={row.status} />
        </div>
        {row.member && !row.isSelf ? (
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <Select
              value={row.role}
              onValueChange={val => void changeRole(row.email, val)}
              disabled={updatingRole}
            >
              {/* rem, not px: the root font size is 20px here, and at a
                  fixed 90px the trigger clipped "Control" and "Admin". */}
              <SelectTrigger className="h-7 w-24 text-xs" aria-label={`Role for ${display}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map(r => (
                  <SelectItem key={r} value={r} className="text-xs">{ROLE_LABELS[r]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-destructive"
              onClick={() => setRemoveTarget(row)}
              disabled={removing}
              aria-label={row.status === 'active' ? `Remove ${display}` : `Withdraw invitation for ${display}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <span className="ml-auto shrink-0 px-2 text-xs text-muted-foreground">{ROLE_LABELS[row.role] || row.role}</span>
        )}
      </div>
    );
  });

  const loadingRow = loading && (
    <div className={cn('flex items-center gap-2 text-xs text-muted-foreground', inGroup ? 'px-4 py-3' : 'px-2 py-1.5')}>
      <Loader2 className="h-3 w-3 animate-spin" /> Loading members…
    </div>
  );

  const errorRow = error && (
    <div className={cn('flex items-center justify-between gap-2 text-xs text-muted-foreground', inGroup ? 'px-4 py-3' : 'px-2 py-1.5')}>
      <span>Members couldn't be loaded.</span>
      <button className="font-medium text-foreground hover:underline" onClick={() => void refetch()}>
        Try again
      </button>
    </div>
  );

  const onlyYouText = (
    <>
      Only you can use this home. Invite the people you live with — each signs in with their own
      account and gets this home on their dashboard.
    </>
  );

  const dialogs = (
    <>
        <Dialog open={inviteOpen} onOpenChange={open => (open ? setInviteOpen(true) : closeInvite())}>
          <DialogContent className="sm:max-w-[450px]">
            <DialogHeader>
              <DialogTitle>Invite to {homeName}</DialogTitle>
              <DialogDescription>
                They get this home on their own dashboard. If they don't have a Homecast account yet,
                the email asks them to create one.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="member-email">Email</Label>
                <Input
                  id="member-email"
                  type="email"
                  placeholder="email@example.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') void submitInvite(); }}
                />
              </div>
              <div className="space-y-2">
                <Label>Role</Label>
                <div className="grid grid-cols-3 gap-2">
                  {ROLES.map(r => {
                    const Icon = ROLE_ICONS[r];
                    const selected = role === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRole(r)}
                        aria-pressed={selected}
                        className={cn(
                          'flex flex-col items-center gap-2 rounded-lg border-2 p-3 transition-all',
                          selected ? 'border-primary bg-primary/10' : 'border-muted hover:border-muted-foreground/50',
                        )}
                      >
                        <Icon className={cn('h-5 w-5', selected ? 'text-primary' : 'text-muted-foreground')} />
                        <span className={cn('text-sm font-medium', selected && 'text-primary')}>{ROLE_LABELS[r]}</span>
                        <span className="text-center text-xs text-muted-foreground">{ROLE_HINTS[r]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={closeInvite}>Cancel</Button>
              <Button onClick={() => void submitInvite()} disabled={!email.trim() || inviting}>
                {inviting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Invite
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <AlertDialog open={!!removeTarget} onOpenChange={open => { if (!open) setRemoveTarget(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Remove {removeTarget?.name?.trim() || removeTarget?.email} from {homeName}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                {removeTarget?.status === 'active'
                  ? 'They lose access to this home straight away. You can invite them again later.'
                  : 'Their invitation is withdrawn. You can invite them again later.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => {
                  if (removeTarget) void remove(removeTarget.email);
                  setRemoveTarget(null);
                }}
              >
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
    </>
  );

  if (inGroup) {
    return (
      <div data-testid="home-members">
        <SettingsGroup
          id="people"
          title="People"
          description="Each person signs in with their own account and gets this home on their dashboard."
          action={inviteButton}
        >
          {memberRows}
          {loadingRow}
          {errorRow}
          {onlyYou && <p className="px-4 py-3 text-xs text-muted-foreground">{onlyYouText}</p>}
          {sharingLink && (
            <div className="flex min-h-[2.75rem] flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 text-xs text-muted-foreground">
              <span>Share links can also open parts of this home to people without an account.</span>
              <button type="button" className="font-medium text-primary hover:underline" onClick={() => navigate('sharing')}>
                See links in Sharing
              </button>
            </div>
          )}
        </SettingsGroup>
        {dialogs}
      </div>
    );
  }

  return (
    <div className="space-y-2" data-testid="home-members">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Members</p>
        {inviteButton}
      </div>

      <div className="rounded-lg border bg-muted/30 p-1">
        {memberRows}
        {loadingRow}
        {errorRow}
      </div>

      {onlyYou && <p className="text-xs text-muted-foreground">{onlyYouText}</p>}

      {dialogs}
    </div>
  );
}
