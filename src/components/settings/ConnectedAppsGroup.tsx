import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { GET_AUTHORIZED_APPS, GET_CACHED_HOMES } from '@/lib/graphql/queries';
import { REVOKE_AUTHORIZED_APP, UPDATE_AUTHORIZED_APP } from '@/lib/graphql/mutations';
import type {
  AuthorizedAppInfo,
  GetAuthorizedAppsResponse,
  GetCachedHomesResponse,
  RevokeAuthorizedAppResponse,
  UpdateAuthorizedAppResponse,
} from '@/lib/graphql/types';
import {
  appReach, parseHomePermissions, reachCan, reachWords, shortDate, usedWords, type HomeRole,
} from '@/lib/connected-apps';
import { WELL_KNOWN_CLIENTS } from '@/lib/oauth-clients';
import { SETTINGS_PAGE_META } from '@/lib/settings-nav';
import { cn } from '@/lib/utils';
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
import { Button } from '@/components/ui/button';
import { Check, ChevronRight, Loader2, Minus, Shield } from 'lucide-react';
import {
  SettingsCard, SettingsGroup, SettingsPageHeader, SettingsRow, SettingsSegmented, useSettingsLayout,
} from './kit';

/**
 * Apps signed in to with a Homecast account, and what each may reach.
 *
 * This was the second tab of Sharing ("Authorized Apps"), which is where you
 * look for *people*. An app that holds a token to your homes is an
 * integration, so it sits with the other ways software gets in — and unlike
 * tokens and webhooks it is not a developer feature: signing an assistant in
 * is something anyone does, so the group shows without Developer Mode.
 */

function appLogo(app: AuthorizedAppInfo): string | null {
  if (app.logoUri) return app.logoUri;
  if (app.redirectDomain) {
    const wellKnown = WELL_KNOWN_CLIENTS[app.redirectDomain];
    if (wellKnown) return wellKnown.logoUrl;
  }
  return null;
}

function appName(app: AuthorizedAppInfo): string {
  if (app.clientName) return app.clientName;
  if (app.redirectDomain) {
    const wellKnown = WELL_KNOWN_CLIENTS[app.redirectDomain];
    if (wellKnown) return wellKnown.name;
  }
  return app.redirectDomain || app.clientId;
}

function AppLogo({ app, large }: { app: AuthorizedAppInfo; large?: boolean }) {
  const [broken, setBroken] = useState(false);
  const logo = appLogo(app);
  const box = large ? 'h-[3.75rem] w-[3.75rem] rounded-2xl' : 'h-9 w-9 rounded-lg';
  return (
    <div className={cn('flex shrink-0 items-center justify-center overflow-hidden bg-muted', box)}>
      {logo && !broken
        ? <img src={logo} alt="" className={cn('object-cover', box)} onError={() => setBroken(true)} />
        : <Shield className={cn('text-violet-600', large ? 'h-7 w-7' : 'h-4 w-4')} />}
    </div>
  );
}

type HomeChoice = 'off' | HomeRole;
const HOME_CHOICES: readonly { value: HomeChoice; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'view', label: 'View' },
  { value: 'control', label: 'Control' },
];

export interface ConnectedAppsGroupProps {
  /**
   * The app whose own page is open, and the ways to open and leave one. The
   * shell holds which, so a phone's bar can step back to the list and a
   * desktop can draw the way back. Without them the group keeps it itself.
   */
  openAppId?: string | null;
  onOpenApp?: (clientId: string, name: string) => void;
  onCloseApp?: () => void;
}

export function ConnectedAppsGroup({ openAppId, onOpenApp, onCloseApp }: ConnectedAppsGroupProps = {}) {
  const [ownOpenId, setOwnOpenId] = useState<string | null>(null);
  const openId = onOpenApp ? openAppId ?? null : ownOpenId;
  const open = (app: AuthorizedAppInfo) => (onOpenApp ? onOpenApp(app.clientId, appName(app)) : setOwnOpenId(app.clientId));
  const close = () => (onCloseApp ? onCloseApp() : setOwnOpenId(null));

  const { data, loading, error, refetch } = useQuery<GetAuthorizedAppsResponse>(
    GET_AUTHORIZED_APPS,
    { fetchPolicy: 'cache-and-network' },
  );
  const { data: homesData, refetch: reloadHomes } = useQuery<GetCachedHomesResponse>(
    GET_CACHED_HOMES,
    { fetchPolicy: 'cache-first' },
  );

  const homes = useMemo(() => homesData?.cachedHomes ?? [], [homesData]);
  const apps = data?.authorizedApps || [];
  const summary = (app: AuthorizedAppInfo) => {
    const reach = appReach(app.homePermissions, homes, app.homes);
    // A display name alone cannot establish that every home is covered.
    if (reach.kind === 'known' && reach.homes.length && [homes, app.homes ?? []].some(
      list => new Set(list.map(home => home.name)).size < list.length,
    )) return 'Review home access';
    return reachWords(reach);
  };
  const openApp = openId ? apps.find(app => app.clientId === openId) ?? null : null;

  // The app whose page was open is gone (removed here, or from elsewhere):
  // back to the list, once the list has actually been read.
  const missing = !!openId && !!data && !openApp;
  useEffect(() => {
    if (missing) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing]);

  const retry = () => { void Promise.allSettled([refetch(), reloadHomes()]); };
  if (openApp) {
    return <ConnectedAppPage retry={retry} app={openApp} homes={homes} onClose={close} onChanged={() => { void refetch(); }} />;
  }

  return (
    // No heading: the page is called Connected apps, and this is them.
    <SettingsGroup id="connected-apps">
      {loading && apps.length === 0 && (
        <SettingsRow description={<span className="inline-flex items-center gap-2"><Loader2 className="h-3 w-3 animate-spin" /> Loading apps…</span>} />
      )}
      {!loading && error && (
        <SettingsRow title="Couldn’t check connected apps" control={<button type="button" className="text-primary" onClick={retry}>Retry</button>} />
      )}
      {!loading && !error && apps.length === 0 && (
        <SettingsRow
          title="No connected apps"
          description="You haven't authorized any third-party applications to access your Homecast account."
        />
      )}
      {apps.map(app => (
        <SettingsRow
          key={app.clientId}
          testId="connected-app"
          onClick={() => open(app)}
          leading={<AppLogo app={app} />}
          title={<span className="min-w-0 break-words">{appName(app)}</span>}
          // What it may reach, in two words, and when it last did: the row was
          // six scope tags every app is granted alike, and two dates.
          description={(
            <span data-testid="connected-app-summary">
              {summary(app)} · {usedWords(app.lastUsedAt)}
            </span>
          )}
          control={<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" aria-hidden="true" />}
        />
      ))}
    </SettingsGroup>
  );
}

/**
 * One app's own page: what it can do, in which homes, and the way out.
 *
 * It was a dialog of checkboxes and two pills per home. A home is now one
 * choice of three — Off, View, Control.
 *
 * Two things about saving, both the server's:
 *
 * - **Saving signs the app out.** It revokes the app's sign-ins so that it
 *   comes back with the new access, so a change is not made on every tap:
 *   choices are made, then saved once, and the page says what saving does.
 * - **The last home is not turned off here.** An app with no homes can do
 *   nothing, and stays connected doing it; the way to say that is to remove
 *   it, which the page points to instead.
 *
 * And one about reading: the homes are only listed where every one the app
 * has can be named from here (`appReach`). Otherwise a new list written from
 * this page would replace homes it cannot see.
 */
function ConnectedAppPage({ app, homes, onClose, onChanged, retry }: {
  retry: () => void;
  app: AuthorizedAppInfo;
  homes: readonly { id: string; name: string }[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const { phone } = useSettingsLayout();
  const [removing, setRemoving] = useState(false);
  const reach = appReach(app.homePermissions, homes, app.homes);
  // What the app has now, as choices by the ids the rows below are keyed by:
  // the server's own list where it gives one, the stored one otherwise.
  const saved = useMemo<Record<string, HomeRole>>(
    () => (app.homes
      ? Object.fromEntries(app.homes.map(home => [home.id, home.role]))
      : parseHomePermissions(app.homePermissions)),
    [app.homePermissions, app.homes],
  );
  const [draft, setDraft] = useState<Record<string, HomeRole>>(saved);
  useEffect(() => { setDraft(saved); }, [saved]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const changed = homes.some(home => (draft[home.id] ?? 'off') !== (saved[home.id] ?? 'off'));
  const nothingLeft = Object.keys(draft).length === 0;

  const [updateApp, { loading: updating }] = useMutation<UpdateAuthorizedAppResponse>(UPDATE_AUTHORIZED_APP);
  const [revokeApp, { loading: revoking }] = useMutation<RevokeAuthorizedAppResponse>(
    REVOKE_AUTHORIZED_APP,
    {
      update(cache, { data: result }, { variables }) {
        if (result?.revokeAuthorizedApp.success && variables?.clientId) {
          cache.updateQuery<GetAuthorizedAppsResponse>(
            { query: GET_AUTHORIZED_APPS },
            existing => existing ? {
              authorizedApps: existing.authorizedApps.filter(other => other.clientId !== variables.clientId),
            } : existing,
          );
        }
      },
      refetchQueries: [{ query: GET_AUTHORIZED_APPS }],
    },
  );

  const choose = (homeId: string, choice: HomeChoice) => {
    setSaveError(null);
    setDraft(current => {
      const next = { ...current };
      if (choice === 'off') delete next[homeId]; else next[homeId] = choice;
      return next;
    });
  };

  const save = async () => {
    if (!changed || nothingLeft || updating) return;
    setSaveError(null);
    try {
      const { data: result } = await updateApp({ variables: { clientId: app.clientId, homePermissions: JSON.stringify(draft) } });
      if (!result?.updateAuthorizedApp.success) throw new Error('refused');
      onChanged();
    } catch {
      setSaveError('That could not be saved. Please try again.');
    }
  };

  const remove = async () => {
    const { data: result } = await revokeApp({ variables: { clientId: app.clientId } });
    if (result?.revokeAuthorizedApp.success) {
      setRemoving(false);
      onClose();
    }
  };

  const name = appName(app);
  // What it can do now — not what has been chosen and not yet saved.
  const can = reachCan(reach);
  // The summary follows the saved grants, including while choices are being edited.
  // Keep identically named homes distinct when their grants differ.
  const named = app.homes ?? homes;
  const labelFor = (home: { id: string; name: string }) =>
    [...homes, ...named].some(other => other.id !== home.id && other.name === home.name)
      ? `${home.name} (…${home.id.slice(-6)})` : home.name;
  const access = named.map(home => {
    const label = labelFor(home);
    return saved[home.id] === 'control' ? `Can control ${label}.`
      : saved[home.id] === 'view' ? `Can view ${label}.` : null;
  }).filter(Boolean).join(' ');
  const connected = shortDate(app.createdAt);
  const facts = [connected && `Connected ${connected}`, app.lastUsedAt ? `last ${usedWords(app.lastUsedAt)}` : 'never used']
    .filter(Boolean).join(' · ');
  const mark = (yes: boolean) => (yes
    ? <Check className="h-[1.125rem] w-[1.125rem] text-green-600" aria-label="Yes" />
    : <Minus className="h-[1.125rem] w-[1.125rem] text-muted-foreground/50" aria-label="No" />);

  return (
    <div className="space-y-6" data-testid="connected-app-page" data-app={app.clientId}>
      {phone ? (
        // The app heads its own page, as a home heads its own; the dialog's
        // bar leaves the name to this card.
        <SettingsCard>
          <div className="flex flex-col items-center px-4 pb-5 pt-6 text-center">
            <AppLogo app={app} large />
            <h2 className="mt-3 max-w-full break-words text-[1.375rem] font-bold leading-tight tracking-tight">{name}</h2>
            <p className="mt-1.5 max-w-full text-balance text-sm text-muted-foreground" data-testid="connected-app-facts">{facts}</p>
          </div>
        </SettingsCard>
      ) : (
        <SettingsPageHeader
          title={name}
          subtitle={<span data-testid="connected-app-facts">{facts}</span>}
          breadcrumb={(
            <span className="inline-flex min-w-0 items-center gap-1">
              <button type="button" onClick={onClose} className="hover:text-foreground hover:underline">{SETTINGS_PAGE_META.integrations.label}</button>
              <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{name}</span>
            </span>
          )}
        />
      )}

      <SettingsGroup title="Current access" id="app-can">
        <SettingsRow testId="app-current-access" title={
          <span className="font-normal [overflow-wrap:anywhere]">
            {reach.kind === 'unnamed' ? (
              <>Couldn’t match the saved permissions to your homes.{' '}
                <button type="button" className="font-medium text-primary hover:underline" onClick={retry}>Retry</button>
              </>
            ) : access || 'No access to any home.'}
          </span>
        } />
        <SettingsRow testId="app-can-see" title={<span className="font-normal">See your homes and accessories</span>} control={mark(can.see)} />
        <SettingsRow testId="app-can-control" title={<span className="font-normal">Control accessories and run scenes</span>} control={mark(can.control)} />
      </SettingsGroup>

      {reach.kind === 'unnamed' ? (
        // Its homes cannot be named from here, so they are not listed and
        // cannot be changed: say so, and say what can be done.
        <SettingsGroup id="app-homes">
          <SettingsRow
            testId="app-homes-fixed"
            title={<span className="font-normal">Homes</span>}
            info={`Which homes ${name} reaches was chosen when it was connected. To change them, remove its access and connect it again.`}
            control={<span className="text-sm text-muted-foreground">Chosen when connected</span>}
          />
        </SettingsGroup>
      ) : (
        <SettingsGroup
          title="Homes"
          id="app-homes"
          description={`Saving a change signs ${name} out; it signs in again with the new access.`}
          footer={saveError
            ? <span className="text-destructive" role="alert">{saveError}</span>
            : nothingLeft
              ? <span data-testid="app-homes-none">To stop {name} reaching any home, remove its access.</span>
              : undefined}
        >
          {homes.length === 0 && (
            <SettingsRow description="No homes yet. They appear here once a relay is serving one of your homes." />
          )}
          {homes.map(home => (
            <SettingsRow
              key={home.id}
              testId="app-home"
              title={<span className="font-normal">{labelFor(home)}</span>}
              control={(
                <SettingsSegmented<HomeChoice>
                  ariaLabel={`${name} in ${labelFor(home)}`}
                  value={draft[home.id] ?? 'off'}
                  options={HOME_CHOICES}
                  onChange={choice => choose(home.id, choice)}
                  disabled={updating}
                />
              )}
            />
          ))}
          {changed && (
            <button
              type="button"
              data-testid="app-homes-save"
              onClick={() => { void save(); }}
              disabled={nothingLeft || updating}
              className="flex min-h-[3.125rem] w-full items-center gap-2 px-4 py-2 text-left text-[0.9375rem] text-primary transition-colors active:bg-muted/60 disabled:opacity-50"
            >
              {updating && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Save changes
            </button>
          )}
        </SettingsGroup>
      )}

      <SettingsGroup id="app-remove">
        {phone ? (
          <button
            type="button"
            data-testid="app-remove"
            onClick={() => setRemoving(true)}
            className="flex min-h-[3.125rem] w-full items-center px-4 py-2 text-left text-[0.9375rem] text-destructive transition-colors active:bg-muted/60"
          >
            Remove access
          </button>
        ) : (
          <SettingsRow
            title="Remove access"
            control={(
              <Button
                variant="outline"
                size="sm"
                data-testid="app-remove"
                className="h-8 text-xs text-destructive hover:text-destructive"
                onClick={() => setRemoving(true)}
              >
                Remove…
              </Button>
            )}
          />
        )}
      </SettingsGroup>

      <AlertDialog open={removing} onOpenChange={isOpen => { if (!isOpen && !revoking) setRemoving(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {name}'s access?</AlertDialogTitle>
            <AlertDialogDescription>
              {name} will no longer be able to reach your Homecast account, and is signed out everywhere it was signed in.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoking}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={revoking}
              onClick={event => { event.preventDefault(); void remove(); }}
            >
              {revoking ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              Remove access
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
