import { CrossHomeShareLinks } from './ShareLinks';
import { useState, useEffect, useCallback , type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { LogOut, Trash2, Plus, X, Key, Loader2, CreditCard } from 'lucide-react';
import { config, isCommunity } from '@/lib/config';
import { thisDeviceNoun } from '@/lib/platform';
import { SETTINGS_PAGE_META } from '@/lib/settings-nav';
import { toast } from 'sonner';
import { isRelayCapable } from '@/native/homekit-bridge';
import { DeleteAccountSection } from './DeleteAccountSection';
import { AccountDetailsSection } from './AccountDetailsSection';
import { SETTINGS_PAGE_TONE } from '@/lib/settings-nav';
import { SettingsCard, SettingsGroup, SettingsNavRow, SettingsPageHeader, SettingsRow, useSettingsLayout } from './kit';

interface CommunityUser {
  id: string;
  name: string;
  role: string;
  createdAt: string;
}

interface AccountSectionProps {
  /** The plan's name, where there is a Plan page: a phone lists it here. */
  plan?: string | null;
  /**
   * The plan itself — name, price, what to do about it — drawn by the cloud
   * package, where it has one. A phone shows it here in place of the row that
   * only led to the Plan page.
   */
  planSummary?: ReactNode;
  userEmail: string | undefined;
  logout: () => void;
  resetAndUninstall?: () => Promise<void>;
}

/**
 * Every operation on this screen is privileged — creating users, deleting
 * them, changing passwords, turning authentication on and off — so all of them
 * need the caller's token.
 *
 * Neither path used to send one. With authentication enabled that meant this
 * whole screen was refused, on the relay Mac included: "Authentication
 * required" when adding a user, and a switch that silently refused to move.
 * The token was sitting in localStorage the entire time; nothing asked for it.
 */
function authHeaderToken(): string | null {
  if (typeof localStorage === 'undefined') return null;
  const token = localStorage.getItem('homecast-token');
  return token && token !== 'community' ? token : null;
}

async function communityGraphQL(operationName: string, variables: Record<string, unknown> = {}) {
  const token = authHeaderToken();
  if (isRelayCapable()) {
    // Relay Mac: call handleGraphQL directly — avoids HTTP round-trip through Swift bridge
    const { handleGraphQL } = await import('@/server/local-graphql');
    return handleGraphQL({
      operationName,
      variables,
      authorization: token ? `Bearer ${token}` : undefined,
      local: true,   // relay Mac, in-process — see isRelayCapable() above
    });
  }
  const resp = await fetch(config.graphqlUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ operationName, query: '', variables }),
  });
  return resp.json();
}

/**
 * Settings → Account: who is signed in, and the ways out.
 *
 * Three different accounts share this page, and it shows the one this session
 * has:
 *  - Cloud — your Homecast account: your name and address at the top, your
 *    password, sign out, and delete. Plan is its own page in the menu, not a
 *    row here.
 *  - A Community relay Mac — the relay's own sign-in: whether it asks for one,
 *    who may use it, and wiping the Mac.
 *  - A Community client — the account it signed in to its relay with.
 *
 * Startup, tutorial, developer and version rows are on Help & About.
 */
export function AccountSection({ userEmail, logout, resetAndUninstall, plan, planSummary }: AccountSectionProps) {
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const { navigate, phone } = useSettingsLayout();
  const onRelayMac = isCommunity && isRelayCapable();
  const noun = thisDeviceNoun();
  const thisDevice = noun === 'device' ? 'this device' : `this ${noun}`;

  return (
    <div className="space-y-6" data-testid="account-settings">
      <SettingsPageHeader
        title={SETTINGS_PAGE_META.account.label}
        description={onRelayMac
          ? 'Whether this relay asks people to sign in, and who can.'
          : isCommunity
            ? 'The account this device signed in to its relay with.'
            : SETTINGS_PAGE_META.account.description}
      />

      {onRelayMac && <RelayAccounts />}

      {userEmail && !onRelayMac && (
        isCommunity ? (
          <SettingsGroup title="Profile" id="profile">
            <SettingsRow
              title={<span className="text-xs font-normal text-muted-foreground">Signed in as</span>}
              description={<span className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{userEmail}</span>}
            />
          </SettingsGroup>
        ) : (
          <AccountDetailsSection email={userEmail} />
        )
      )}

      {/* On a phone Plan is here and not on the index: the card that opens this
          page names the plan, so this page says what it is and what to do
          about it. A desktop has Plan in the menu beside Account. A cloud
          package older than the summary gets the row that leads to its page. */}
      {phone && planSummary}
      {phone && !planSummary && plan && (
        <section id="plan" data-settings-group="plan">
          <SettingsCard>
            <SettingsNavRow
              testId="account-plan-row"
              tone={SETTINGS_PAGE_TONE.plan}
              icon={<CreditCard />}
              label={SETTINGS_PAGE_META.plan.label}
              value={plan}
              onClick={() => navigate('plan')}
            />
          </SettingsCard>
        </section>
      )}

      {/* Links that are no one home's: a collection's. Each home's own are on
          that home's page. */}
      <CrossHomeShareLinks onOpen={(key, title) => navigate('homes', { item: { key, title } })} />

      {onRelayMac ? (
        <SettingsGroup title="Reset" id="reset">
          <SettingsRow
            title="Reset & Uninstall"
            info="Permanently delete all data on this Mac, including users, settings, collections and automations."
            control={(
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm" className="text-destructive border-destructive/50 hover:bg-destructive hover:text-destructive-foreground">
                    <Trash2 className="h-4 w-4 mr-1.5" />Reset &amp; Uninstall
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Reset Homecast?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will permanently delete all data including users, settings, collections, and automations. This cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => resetAndUninstall?.()}
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    >
                      Reset all data
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          />
        </SettingsGroup>
      ) : (
        // One row, and the confirmation it opens. It was a row under a
        // "This session" heading with a red button at its end.
        <SettingsGroup id="session">
          {phone ? (
            // An action, written as iOS writes one: the accent colour, no icon.
            <button
              type="button"
              data-testid="account-sign-out"
              onClick={() => setConfirmingSignOut(true)}
              className="flex min-h-[3.125rem] w-full items-center px-4 py-2 text-left text-[0.9375rem] text-primary transition-colors active:bg-muted/60"
            >
              Sign out
            </button>
          ) : (
            <SettingsRow
              testId="account-sign-out"
              leading={<LogOut className="h-[1.125rem] w-[1.125rem] text-muted-foreground" aria-hidden="true" />}
              title="Sign out"
              onClick={() => setConfirmingSignOut(true)}
            />
          )}
          <AlertDialog open={confirmingSignOut} onOpenChange={setConfirmingSignOut}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Sign out?</AlertDialogTitle>
                <AlertDialogDescription>
                  {isCommunity
                    ? `You will be signed out of your relay on ${thisDevice}.`
                    : `You will be signed out of Homecast on ${thisDevice}. Your homes and settings stay in your account.`}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={logout}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  Sign out
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </SettingsGroup>
      )}

      {/* Community accounts live on the relay Mac and are managed under Users
          above; this is the cloud account, held by our server. It draws its
          own group, because for an admin or a relay's account it draws nothing. */}
      {!isCommunity && <DeleteAccountSection logout={logout} variant="link" />}
    </div>
  );
}

/** The relay Mac's own sign-in: whether it asks for one, and who has an account. */
function RelayAccounts() {
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authPending, setAuthPending] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [users, setUsers] = useState<CommunityUser[]>([]);
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<string>('control');
  const [addError, setAddError] = useState('');

  const loadAuthState = useCallback(async () => {
    try {
      const [authResult, usersResult] = await Promise.all([
        communityGraphQL('GetAuthEnabled'),
        communityGraphQL('GetCommunityUsers'),
      ]);
      setAuthEnabled(authResult?.data?.authEnabled ?? false);
      setUsers(usersResult?.data?.communityUsers ?? []);
    } catch { /* the page shows what it last knew */ }
    setAuthLoading(false);
  }, []);

  useEffect(() => { loadAuthState(); }, [loadAuthState]);

  const toggleAuth = async (enabled: boolean) => {
    // Turning it on with no accounts cannot succeed — the relay refuses it,
    // because it would leave nobody able to sign in. We already know the
    // answer here, so ask for the account instead of flicking the switch on
    // and dragging it back when the refusal arrives.
    if (enabled && users.length === 0) {
      toast('Create an account first', { description: 'Authentication needs someone to sign in as. Add an account under Users, then turn it on.' });
      return;
    }

    // Deliberately not optimistic. The switch moves once the relay agrees, so
    // a refusal never shows up as the control twitching and reverting.
    setAuthPending(true);
    let result: any;
    try {
      result = await communityGraphQL('SetAuthEnabled', { enabled });
    } catch (e: any) {
      setAuthPending(false);
      toast.error('Could not reach the relay', { description: e?.message || 'The relay did not respond.' });
      return;
    }
    setAuthPending(false);
    const failed = result?.errors?.[0]?.message
      || (result?.data?.setAuthEnabled?.success === false
          ? result.data.setAuthEnabled.error || 'Could not change this setting.'
          : null);
    if (failed) {
      toast.error(enabled ? 'Could not turn authentication on' : 'Could not turn authentication off', { description: failed });
      return;
    }
    setAuthEnabled(enabled);
    // Switching auth on while holding no token would leave this session a
    // Guest on a relay that now demands credentials — signed in to nothing,
    // and unable to undo it. Hand over to the sign-in screen instead.
    if (enabled && !authHeaderToken()) {
      window.location.reload();
    }
  };

  const addUser = async () => {
    if (!newUsername.trim() || !newPassword.trim()) {
      setAddError('Username and password are required');
      return;
    }
    setAddError('');
    try {
      const result = await communityGraphQL('CreateCommunityUser', {
        name: newUsername.trim(),
        password: newPassword,
        role: newRole,
      });
      if (result?.errors?.[0]) {
        toast.error('Could not create the account', { description: result.errors[0].message });
        return;
      }
      // The first account comes back with a session. Keep it, or the person
      // who just set up the relay is still signed in as nobody — and turning
      // authentication on would lock them out of this very screen.
      const issued = result?.data?.createCommunityUser?.token;
      if (issued) localStorage.setItem('homecast-token', issued);

      setNewUsername('');
      setNewPassword('');
      setNewRole('control');
      setShowAddUser(false);
      loadAuthState();
    } catch (e: any) {
      toast.error('Could not create the account', { description: e?.message || 'The relay did not respond.' });
    }
  };

  const deleteUser = async (userId: string) => {
    const result: any = await communityGraphQL('DeleteCommunityUser', { userId });
    if (result?.errors?.[0]) {
      toast.error('Could not delete the account', { description: result.errors[0].message });
    }
    loadAuthState();
  };

  const [passwordDialogUser, setPasswordDialogUser] = useState<CommunityUser | null>(null);
  const [editPassword, setEditPassword] = useState('');
  const [editPasswordError, setEditPasswordError] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const changePassword = async () => {
    if (!passwordDialogUser || !editPassword.trim()) {
      setEditPasswordError('Password is required');
      return;
    }
    setChangingPassword(true);
    try {
      const result: any = await communityGraphQL('ChangeCommunityUserPassword', { userId: passwordDialogUser.id, password: editPassword });
      if (result?.errors?.[0]) {
        setEditPasswordError(result.errors[0].message);
        setChangingPassword(false);
        return;
      }
      setPasswordDialogUser(null);
      setEditPassword('');
      setEditPasswordError('');
    } catch (e: any) {
      setEditPasswordError(e.message || 'Failed to change password');
    }
    setChangingPassword(false);
  };

  if (authLoading) return null;

  return (
    <>
      <SettingsGroup title="Sign-in for this relay" id="relay-sign-in">
        <SettingsRow
          title="Require Authentication"
          description={authEnabled
            ? 'LAN clients must sign in with a username and password'
            : 'Anyone on your network can access this relay'}
          control={(
            <Switch
              checked={authEnabled}
              onCheckedChange={toggleAuth}
              disabled={authPending}
              aria-label="Require Authentication"
            />
          )}
        />
      </SettingsGroup>

      {/* Always shown, not just when auth is on. Accounts have to exist
          *before* authentication can be switched on — turning it on with none
          would lock everyone out — so hiding this behind the switch made the
          two settings mutually block each other. */}
      <SettingsGroup
        title="Users"
        id="users"
        description={<>
          <p>Who can sign in to this relay.</p>
          <p>Accounts are used once authentication is on. Create one first — turning authentication on without an account would leave nobody able to sign in.</p>
        </>}
        action={(
          <Button variant="ghost" size="sm" onClick={() => setShowAddUser(true)} className="h-7 px-2 text-xs">
            <Plus className="h-3 w-3 mr-1" />
            Add User
          </Button>
        )}
      >
        {users.length === 0 && !showAddUser && (
          <SettingsRow description="No users yet. Add a user so LAN clients can sign in." />
        )}

        {users.map(user => (
          <SettingsRow
            key={user.id}
            leading={(
              <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-full bg-muted text-[11px] font-semibold uppercase text-muted-foreground">
                {user.name.slice(0, 1)}
              </span>
            )}
            title={(
              <span className="flex items-center gap-2">
                <span className="truncate">{user.name}</span>
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">{user.role}</span>
              </span>
            )}
            control={(
              <>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => { setPasswordDialogUser(user); setEditPassword(''); setEditPasswordError(''); }}>
                  <Key className="h-3 w-3 mr-1" />
                  Change Password
                </Button>
                {user.role !== 'owner' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                    onClick={() => deleteUser(user.id)}
                    aria-label={`Delete ${user.name}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </>
            )}
          />
        ))}

        {showAddUser && (
          <div className="space-y-2 px-4 py-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Username</Label>
              <Input
                value={newUsername}
                onChange={e => setNewUsername(e.target.value.replace(/\s/g, ''))}
                placeholder="username"
                className="h-8 text-sm"
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Password</Label>
              <Input
                type="password"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="h-8 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Role</Label>
              <Select value={newRole} onValueChange={setNewRole}>
                <SelectTrigger className="h-8 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="control">Control</SelectItem>
                  <SelectItem value="view">View Only</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {addError && <p className="text-xs text-destructive">{addError}</p>}
            <div className="flex gap-2 pt-1">
              <Button size="sm" className="h-7 text-xs" onClick={addUser}>
                Create User
              </Button>
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setShowAddUser(false); setAddError(''); }}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </SettingsGroup>

      <Dialog open={!!passwordDialogUser} onOpenChange={(open) => { if (!open) setPasswordDialogUser(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Change Password</DialogTitle>
            <DialogDescription>
              Set a new password for <span className="font-medium">{passwordDialogUser?.name}</span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-sm">New Password</Label>
              <Input
                type="password"
                value={editPassword}
                onChange={e => setEditPassword(e.target.value)}
                placeholder="Enter new password"
                onKeyDown={e => e.key === 'Enter' && changePassword()}
                autoFocus
              />
            </div>
            {editPasswordError && <p className="text-sm text-destructive">{editPasswordError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPasswordDialogUser(null)}>Cancel</Button>
            <Button onClick={changePassword} disabled={changingPassword}>
              {changingPassword ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Save Password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
