import { useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PasswordRequirements, validatePassword } from '@/components/ui/password-requirements';
import { setAuthToken, useAuth } from '@/contexts/AuthContext';
import { rememberSavedName, useAccountName } from '@/hooks/useAccountName';
import { ACCOUNT_AVATAR_GRADIENT, accountInitials } from '@/lib/account-initials';
import { CHANGE_MY_PASSWORD, SIGN_OUT_OTHER_DEVICES, UPDATE_MY_NAME } from '@/lib/graphql/mutations';
import { cn } from '@/lib/utils';
import { ChevronRight } from 'lucide-react';
import { InfoButton, SettingsCard, SettingsRow, useSettingsLayout } from './kit';

/**
 * Who you are signed in as, and the two things about it you can change: your
 * name and your password (Cloud only — Community accounts live on the relay
 * and are managed from its Users list).
 *
 * The name and address head the page, with Edit beside them; the password is
 * the one row under them. The server asks for the current password again, as
 * account deletion does.
 */

export interface AccountChangeResult {
  success: boolean;
  error?: string | null;
}

export interface AccountDetailsViewProps {
  email: string;
  name: string | null;
  onSaveName: (name: string) => Promise<AccountChangeResult>;
  onChangePassword: (currentPassword: string, newPassword: string, signOutOthers: boolean) => Promise<AccountChangeResult>;
}

const MAX_NAME_LENGTH = 100;

/** The server's normalisation, so the row shows what was actually saved. */
function normaliseName(name: string): string {
  return name.split(/\s+/).filter(Boolean).join(' ');
}

function failure(e: unknown): AccountChangeResult {
  return { success: false, error: e instanceof Error ? e.message : 'Something went wrong. Please try again.' };
}

export function AccountDetailsView({ email, name, onSaveName, onChangePassword }: AccountDetailsViewProps) {
  const [editing, setEditing] = useState(false);
  const { phone } = useSettingsLayout();

  // A phone: who you are heads the page, centred, as on iOS; the name is then
  // a row like the password, and opens its field in place.
  if (phone) {
    return (
      <section id="profile" data-settings-group="profile" className="scroll-mt-4 space-y-5">
        <div className="flex flex-col items-center px-4 pt-1 text-center" data-testid="account-identity">
          <AccountInitials name={name} email={email} hero />
          <p className="mt-3 max-w-full break-words text-[1.375rem] font-bold leading-tight tracking-tight" data-testid="account-name">
            {name || email}
          </p>
          {name && <p className="mt-0.5 max-w-full truncate text-sm text-muted-foreground" data-testid="account-email">{email}</p>}
        </div>
        <SettingsCard>
          {editing ? (
            <div className="px-4 py-3"><NameEditor name={name} onSave={onSaveName} onDone={() => setEditing(false)} /></div>
          ) : (
            <SettingsRow
              testId="account-name-row"
              title={<span className="font-normal">Name</span>}
              onClick={() => setEditing(true)}
              control={(
                <>
                  <span className="max-w-[11rem] truncate text-sm text-muted-foreground">{name || 'Add your name'}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" aria-hidden="true" />
                </>
              )}
            />
          )}
          <PasswordRow onChange={onChangePassword} />
        </SettingsCard>
      </section>
    );
  }

  return (
    <section id="profile" data-settings-group="profile" className="scroll-mt-4 space-y-5">
      {/* Who you are, at the top and not in a card: it is the page's subject,
          not one of its settings. It was three rows under a "Profile" heading
          — "Signed in as", Name, Password — to say a name and an address. */}
      {editing ? (
        <NameEditor name={name} onSave={onSaveName} onDone={() => setEditing(false)} />
      ) : (
        <div className="flex items-center gap-3.5 px-0.5" data-testid="account-identity">
          <AccountInitials name={name} email={email} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[1.0625rem] font-semibold leading-snug" data-testid="account-name">
              {name || 'Add your name'}
            </p>
            <p className="truncate text-sm text-muted-foreground" data-testid="account-email">{email}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Edit</Button>
        </div>
      )}
      <SettingsCard>
        <PasswordRow onChange={onChangePassword} />
      </SettingsCard>
    </section>
  );
}

function AccountInitials({ name, email, hero }: { name: string | null; email: string; hero?: boolean }) {
  const initials = accountInitials(name, email);
  return (
    <span
      aria-hidden="true"
      style={hero ? { backgroundImage: ACCOUNT_AVATAR_GRADIENT } : undefined}
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full font-semibold',
        hero ? 'h-[4.5rem] w-[4.5rem] text-[1.6875rem] text-white' : 'h-14 w-14 bg-muted text-lg text-muted-foreground',
      )}
    >
      {initials}
    </span>
  );
}

/** The name, being changed: a field in place of the name and address it replaces. */
function NameEditor({ name, onSave, onDone }: {
  name: string | null;
  onSave: AccountDetailsViewProps['onSaveName'];
  onDone: () => void;
}) {
  const [draft, setDraft] = useState(name ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    let result: AccountChangeResult;
    try {
      result = await onSave(draft);
    } catch (e) {
      result = failure(e);
    }
    setSaving(false);
    if (result.success) {
      onDone();
    } else {
      setError(result.error || 'Your name could not be saved. Please try again.');
    }
  };

  return (
    <div className="space-y-1.5 px-0.5">
      <Label htmlFor="account-name-input" className="text-sm font-medium">Name</Label>
      <div className="flex gap-2">
        <Input
          id="account-name-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="name"
          autoFocus
          disabled={saving}
          className="h-8 text-sm"
        />
        <Button size="sm" onClick={save} disabled={saving || normaliseName(draft) === (name ?? '')}>
          {saving && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
          Save
        </Button>
        <Button variant="ghost" size="sm" onClick={onDone} disabled={saving}>Cancel</Button>
      </div>
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}

function PasswordRow({ onChange }: { onChange: AccountDetailsViewProps['onChangePassword'] }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [showNext, setShowNext] = useState(false);
  const [signOutOthers, setSignOutOthers] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { phone } = useSettingsLayout();

  const reset = (isOpen: boolean) => {
    if (saving) return;
    setOpen(isOpen);
    if (!isOpen) {
      setCurrent('');
      setNext('');
      setShowNext(false);
      setSignOutOthers(false);
      setError(null);
    }
  };

  const ready = !!current && validatePassword(next) === null && !saving;

  const submit = async () => {
    if (!ready) return;
    setSaving(true);
    setError(null);
    let result: AccountChangeResult;
    try {
      result = await onChange(current, next, signOutOthers);
    } catch (e) {
      result = failure(e);
    }
    setSaving(false);
    if (result.success) {
      reset(false);
    } else {
      setError(result.error || 'Your password could not be changed. Please try again.');
    }
  };

  return (
    <>
      {phone ? (
        <SettingsRow
          testId="account-password-row"
          title={<span className="font-normal">Password</span>}
          onClick={() => reset(true)}
          control={<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" aria-hidden="true" />}
        />
      ) : (
        <SettingsRow
          title="Password"
          control={<Button variant="outline" size="sm" onClick={() => reset(true)}>Change</Button>}
        />
      )}

      <Dialog open={open} onOpenChange={reset}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription>Enter your current password, then choose a new one.</DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1 text-sm">
            <div className="space-y-1.5">
              <Label htmlFor="current-password">Current password</Label>
              <Input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                disabled={saving}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-password">New password</Label>
              <div className="relative">
                <Input
                  id="new-password"
                  type={showNext ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && submit()}
                  disabled={saving}
                  className="pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowNext(v => !v)}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                  aria-label={showNext ? 'Hide password' : 'Show password'}
                >
                  {showNext ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <PasswordRequirements password={next} />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="sign-out-others"
                checked={signOutOthers}
                onCheckedChange={(checked) => setSignOutOthers(checked === true)}
                disabled={saving}
              />
              <Label htmlFor="sign-out-others" className="font-normal">Sign out other devices</Label>
              <InfoButton label="About signing out other devices">
                A relay Mac is signed out too. Its homes go offline until you sign in on it again.
              </InfoButton>
            </div>
            {error && <p className="text-destructive" role="alert">{error}</p>}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => reset(false)} disabled={saving}>Cancel</Button>
            <Button onClick={submit} disabled={!ready}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Change Password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function AccountDetailsSection({ email }: { email: string }) {
  const { user } = useAuth();
  // A name just saved is in here too: the auth context's user is not refreshed
  // by a save (see the hook).
  const name = useAccountName();
  const [updateMyName] = useMutation<{ updateMyName: AccountChangeResult }>(UPDATE_MY_NAME);
  const [changeMyPassword] = useMutation<{ changeMyPassword: AccountChangeResult }>(CHANGE_MY_PASSWORD);
  const [signOutOtherDevices] = useMutation<{ signOutOtherDevices: AccountChangeResult & { token?: string | null } }>(SIGN_OUT_OTHER_DEVICES);

  return (
    <AccountDetailsView
      email={email}
      name={name}
      onSaveName={async (draft) => {
        const clean = normaliseName(draft);
        const res = await updateMyName({ variables: { name: clean || null } });
        const result = res.data?.updateMyName ?? { success: false, error: res.error?.message };
        if (result.success) {
          if (user) rememberSavedName(user.id, clean || null);
          toast.success(clean ? 'Name saved' : 'Name removed');
        }
        return result;
      }}
      onChangePassword={async (currentPassword, newPassword, signOutOthers) => {
        const res = await changeMyPassword({ variables: { currentPassword, newPassword } });
        const result = res.data?.changeMyPassword ?? { success: false, error: res.error?.message };
        if (!result.success) return result;
        if (!signOutOthers) {
          toast.success('Password changed');
          return result;
        }
        // The password is already changed, so a failure here is not a failure
        // to change it and must not leave the dialog asking for the old one.
        const signedOut = await signOutOtherDevices({ variables: { password: newPassword } })
          .then(r => r.data?.signOutOtherDevices, () => undefined);
        if (signedOut?.success && signedOut.token) {
          setAuthToken(signedOut.token);
          toast.success('Password changed and other devices signed out');
        } else {
          toast.error('Password changed, but other devices are still signed in', {
            description: signedOut?.error ?? 'Please try again in a moment.',
          });
        }
        return result;
      }}
    />
  );
}
