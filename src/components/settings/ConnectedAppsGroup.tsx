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
import { WELL_KNOWN_CLIENTS } from '@/lib/oauth-clients';
import {
  Dialog,
  DialogContent,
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ArrowLeft, ChevronRight, Eye, Home as HomeIcon, Loader2, Shield, Zap } from 'lucide-react';
import { SettingsGroup, SettingsRow } from './kit';

/**
 * Apps signed in to with a Homecast account, and what each may reach.
 *
 * This was the second tab of Sharing ("Authorized Apps"), which is where you
 * look for *people*. An app that holds a token to your homes is an
 * integration, so it sits with the other ways software gets in — and unlike
 * tokens and webhooks it is not a developer feature: signing an assistant in
 * is something anyone does, so the group shows without Developer Mode.
 */

interface HomePermission {
  homeId: string;
  homeName: string;
  enabled: boolean;
  role: 'view' | 'control';
}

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

const appScopes = (app: AuthorizedAppInfo) => (app.scope ? app.scope.split(' ').filter(Boolean) : []);

function parsePermissions(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try { return JSON.parse(raw) as Record<string, string>; } catch { return {}; }
}

function AppLogo({ app }: { app: AuthorizedAppInfo }) {
  const [broken, setBroken] = useState(false);
  const logo = appLogo(app);
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
      {logo && !broken
        ? <img src={logo} alt="" className="h-9 w-9 rounded-lg object-cover" onError={() => setBroken(true)} />
        : <Shield className="h-4 w-4 text-violet-600" />}
    </div>
  );
}

const usage = (app: AuthorizedAppInfo) => (
  <>
    Authorized {new Date(app.createdAt).toLocaleDateString()}
    {app.lastUsedAt && <> · Last used {new Date(app.lastUsedAt).toLocaleDateString()}</>}
  </>
);

export function ConnectedAppsGroup() {
  const [revokeTarget, setRevokeTarget] = useState<AuthorizedAppInfo | null>(null);
  const [editingApp, setEditingApp] = useState<AuthorizedAppInfo | null>(null);
  const [homePermissions, setHomePermissions] = useState<HomePermission[]>([]);

  const { data, loading, refetch } = useQuery<GetAuthorizedAppsResponse>(
    GET_AUTHORIZED_APPS,
    { fetchPolicy: 'cache-and-network' },
  );
  const { data: homesData } = useQuery<GetCachedHomesResponse>(
    GET_CACHED_HOMES,
    { fetchPolicy: 'cache-first' },
  );

  const [revokeApp, { loading: revoking }] = useMutation<RevokeAuthorizedAppResponse>(
    REVOKE_AUTHORIZED_APP,
    {
      update(cache, { data: result }, { variables }) {
        if (result?.revokeAuthorizedApp.success && variables?.clientId) {
          cache.updateQuery<GetAuthorizedAppsResponse>(
            { query: GET_AUTHORIZED_APPS },
            existing => existing ? {
              authorizedApps: existing.authorizedApps.filter(app => app.clientId !== variables.clientId),
            } : existing,
          );
        }
      },
      refetchQueries: [{ query: GET_AUTHORIZED_APPS }],
      onCompleted: result => {
        if (result.revokeAuthorizedApp.success) setRevokeTarget(null);
      },
    },
  );

  const [updateApp, { loading: updating }] = useMutation<UpdateAuthorizedAppResponse>(
    UPDATE_AUTHORIZED_APP,
    {
      onCompleted: result => {
        if (result.updateAuthorizedApp.success) {
          setEditingApp(null);
          void refetch();
        }
      },
    },
  );

  const homes = useMemo(() => homesData?.cachedHomes ?? [], [homesData]);
  const homeNameMap = new Map(homes.map(h => [h.id, h.name]));
  const apps = data?.authorizedApps || [];

  useEffect(() => {
    if (editingApp && homes.length > 0) {
      const existing = parsePermissions(editingApp.homePermissions);
      setHomePermissions(homes.map(h => ({
        homeId: h.id,
        homeName: h.name,
        enabled: h.id in existing,
        role: (existing[h.id] as 'view' | 'control') || 'control',
      })));
    }
  }, [editingApp, homes]);

  const toggleHomeEnabled = (homeId: string) => {
    setHomePermissions(prev => prev.map(hp => hp.homeId === homeId ? { ...hp, enabled: !hp.enabled } : hp));
  };
  const setHomeRole = (homeId: string, role: 'view' | 'control') => {
    setHomePermissions(prev => prev.map(hp => hp.homeId === homeId ? { ...hp, role, enabled: true } : hp));
  };
  const savePermissions = () => {
    if (!editingApp) return;
    const perms = homePermissions
      .filter(hp => hp.enabled)
      .reduce((acc, hp) => ({ ...acc, [hp.homeId]: hp.role }), {} as Record<string, string>);
    void updateApp({ variables: { clientId: editingApp.clientId, homePermissions: JSON.stringify(perms) } });
  };

  /** "County Hall (control), Beach House (view)" — what the app may reach. */
  const reach = (app: AuthorizedAppInfo): string | null => {
    // Deduplicated by resolved name: expanded permissions may list more than
    // one id for the same physical home (an owned copy and a cloud-relay copy).
    const byName = new Map<string, string>();
    for (const [homeId, role] of Object.entries(parsePermissions(app.homePermissions))) {
      const name = homeNameMap.get(homeId);
      if (name && !byName.has(name)) byName.set(name, role);
    }
    if (byName.size === 0) return null;
    return [...byName].map(([name, role]) => `${name} (${role})`).join(', ');
  };

  const enabledHomes = homePermissions.filter(hp => hp.enabled);

  return (
    <>
      <SettingsGroup
        id="connected-apps"
        title="Connected apps"
        description="Apps you signed in to with your Homecast account."
      >
        {loading && apps.length === 0 && (
          <SettingsRow description={<span className="inline-flex items-center gap-2"><Loader2 className="h-3 w-3 animate-spin" /> Loading apps…</span>} />
        )}
        {!loading && apps.length === 0 && (
          <SettingsRow
            title="No connected apps"
            description="You haven't authorized any third-party applications to access your Homecast account."
          />
        )}
        {apps.map(app => {
          const homesLine = reach(app);
          return (
            <SettingsRow
              key={app.clientId}
              testId="connected-app"
              onClick={() => setEditingApp(app)}
              leading={<AppLogo app={app} />}
              title={(
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="min-w-0 break-words">{appName(app)}</span>
                  {appScopes(app).map(scope => (
                    <Badge key={scope} variant="secondary" className="h-5 text-[10px] font-normal">{scope}</Badge>
                  ))}
                </span>
              )}
              description={<>{homesLine && <>{homesLine} · </>}{usage(app)}</>}
              control={<ChevronRight className="h-4 w-4 text-muted-foreground" />}
            />
          );
        })}
      </SettingsGroup>

      {/* Edit app permissions */}
      <Dialog open={!!editingApp} onOpenChange={isOpen => { if (!isOpen) setEditingApp(null); }}>
        {editingApp && (
          <DialogContent className="max-w-lg max-h-[85vh] overflow-hidden flex flex-col" style={{ zIndex: 10020 }}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <button
                  onClick={() => setEditingApp(null)}
                  className="p-1 -ml-1 rounded-md hover:bg-muted transition-colors"
                  aria-label="Back"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                Edit App Permissions
              </DialogTitle>
            </DialogHeader>

            <div className="flex items-center gap-3 pb-3 border-b">
              <AppLogo app={editingApp} />
              <div className="flex-1 min-w-0">
                <h4 className="font-medium truncate">{appName(editingApp)}</h4>
                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                  {appScopes(editingApp).map(scope => (
                    <Badge key={scope} variant="secondary" className="h-5 text-[10px]">{scope}</Badge>
                  ))}
                  <span className="text-xs text-muted-foreground">· {usage(editingApp)}</span>
                </div>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto -mx-6 px-6">
              {homes.length > 0 ? (
                <div className="space-y-2 py-2">
                  <p className="text-sm font-medium text-muted-foreground">Home permissions:</p>
                  <div className="rounded-lg border bg-card divide-y">
                    {homePermissions.map(hp => (
                      <div key={hp.homeId} className="p-3 space-y-2">
                        <div className="flex items-center gap-3">
                          <Checkbox
                            id={`edit-home-${hp.homeId}`}
                            checked={hp.enabled}
                            onCheckedChange={() => toggleHomeEnabled(hp.homeId)}
                          />
                          <label
                            htmlFor={`edit-home-${hp.homeId}`}
                            className={`flex items-center gap-2 text-sm font-medium cursor-pointer flex-1 ${!hp.enabled ? 'text-muted-foreground' : ''}`}
                          >
                            <HomeIcon className={`h-4 w-4 flex-shrink-0 ${hp.enabled ? 'text-primary' : 'text-muted-foreground'}`} />
                            {hp.homeName}
                          </label>
                        </div>
                        {hp.enabled && (
                          <div className="flex items-center gap-2 ml-7">
                            <button
                              type="button"
                              onClick={() => setHomeRole(hp.homeId, 'view')}
                              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-colors ${
                                hp.role === 'view'
                                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300'
                                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
                              }`}
                            >
                              <Eye className="h-3 w-3" />
                              View only
                            </button>
                            <button
                              type="button"
                              onClick={() => setHomeRole(hp.homeId, 'control')}
                              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-colors ${
                                hp.role === 'control'
                                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300'
                                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
                              }`}
                            >
                              <Zap className="h-3 w-3" />
                              Full control
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  {enabledHomes.length === 0 && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      No homes selected. The app won't be able to reach any accessories.
                    </p>
                  )}
                </div>
              ) : (
                <div className="text-center py-8">
                  <p className="text-sm text-muted-foreground">
                    No homes found. Home permissions appear here once a relay is serving one of your homes.
                  </p>
                </div>
              )}
            </div>

            <p className="text-xs text-muted-foreground bg-muted/50 rounded-md px-3 py-2">
              Permission changes take effect within an hour when the app refreshes its token.
            </p>

            <div className="flex items-center justify-between pt-3 border-t">
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive hover:bg-destructive/10"
                onClick={() => setRevokeTarget(editingApp)}
              >
                Revoke App
              </Button>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditingApp(null)}>Cancel</Button>
                <Button size="sm" onClick={savePermissions} disabled={updating}>
                  {updating && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                  Save
                </Button>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>

      {/* Revoke confirmation */}
      <AlertDialog open={!!revokeTarget} onOpenChange={isOpen => { if (!isOpen) setRevokeTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke Access</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to revoke access for <span className="font-medium">{revokeTarget ? appName(revokeTarget) : ''}</span>? This app will no longer be able to access your Homecast account and all its tokens will be invalidated.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoking}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={revoking}
              onClick={() => {
                if (revokeTarget) {
                  void revokeApp({
                    variables: { clientId: revokeTarget.clientId },
                    onCompleted: () => { setEditingApp(null); },
                  });
                }
              }}
            >
              {revoking ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
              Revoke
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
