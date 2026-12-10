import { useState, useCallback } from 'react';
import { useQuery, useMutation } from '@apollo/client/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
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
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Check, Copy, AlertTriangle, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { config, isCommunity } from '@/lib/config';
import { isPaidPlan, PAID_PLAN_NAME } from '@/lib/plan';
import { GET_ACCESS_TOKENS } from '@/lib/graphql/queries';
import { CREATE_ACCESS_TOKEN, REVOKE_ACCESS_TOKEN } from '@/lib/graphql/mutations';
import type {
  HomeKitHome,
  GetAccessTokensResponse,
  CreateAccessTokenResponse,
  RevokeAccessTokenResponse,
} from '@/lib/graphql/types';
import { accessSummary, appReach, displayAddress, homeCount, reachWords, reachedHomes, shortDate, usedWords } from '@/lib/connected-apps';
import { DevBadge, SettingsGroup, SettingsRow, useSettingsLayout } from './kit';

interface ApiAccessSectionProps {
  homes: HomeKitHome[];
  copyToClipboard: (text: string) => boolean;
  accountType?: string;
}

/** A link out that the native shell opens in the system browser. */
function ExternalTextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        const w = window as any;
        if (w.webkit?.messageHandlers?.homecast) {
          e.preventDefault();
          w.webkit.messageHandlers.homecast.postMessage({ action: 'openUrl', url: href });
        }
      }}
      className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
    >
      {children}
      <ExternalLink className="h-2.5 w-2.5" />
    </a>
  );
}

/**
 * Where each API lives.
 *
 * One row per endpoint: its name, its address on one line beneath, and a
 * button that copies it. How to use it is behind ⓘ. It was a label column, an
 * address that broke mid-word beside it and a sentence under that; on a phone
 * the three were three narrow columns of wrapped text.
 *
 * The address is shown without its scheme, which is the same for all of them;
 * what is copied is the whole thing.
 */
export function EndpointsGroup({ copyToClipboard, accountType }: Pick<ApiAccessSectionProps, 'copyToClipboard' | 'accountType'>) {
  // The Homecast MQTT broker comes with the paid plan.
  const isPaid = isPaidPlan(accountType);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const copyUrl = useCallback((url: string, key: string, label: string) => {
    copyToClipboard(url);
    setCopiedUrl(key);
    setTimeout(() => setCopiedUrl(null), 2000);
    toast.success(`${label} URL copied`);
  }, [copyToClipboard]);

  const mqttHost = location.hostname.includes('staging') ? 'staging.mqtt.homecast.cloud' : 'mqtt.homecast.cloud';

  const endpoints: { label: string; url: string; key: string; info?: React.ReactNode }[] = [
    { label: 'MCP', url: `${config.apiUrl}/mcp`, key: 'api-mcp', info: 'Supports OAuth authentication for ChatGPT, Claude Desktop, and other AI assistants.' },
    { label: 'GraphQL', url: `${config.apiUrl}/graphql`, key: 'api-graphql' },
    { label: 'REST', url: `${config.apiUrl}/rest`, key: 'api-rest' },
    ...(!isCommunity ? [{
      label: 'MQTT',
      url: `${mqttHost}:8883`,
      key: 'api-mqtt',
      info: isPaid
        ? <>Use an access token as the password. <ExternalTextLink href={`https://${mqttHost}`}>Open MQTT Browser</ExternalTextLink></>
        : `Available on the ${PAID_PLAN_NAME} plan. Enable per home in Settings → Homes.`,
    }] : []),
    {
      label: 'Home Assistant',
      url: 'https://github.com/parob/homecast-hass',
      key: 'api-hass',
      info: (
        <>
          Add this repo in HACS. Accessories appear as native HA entities.{' '}
          <ExternalTextLink href="https://docs.homecast.cloud/guides/home-assistant">Setup guide</ExternalTextLink>
        </>
      ),
    },
  ];

  return (
    <SettingsGroup id="endpoints" title="Endpoints" badge={<DevBadge />}>
      {endpoints.map(({ label, url, key, info }) => (
        <SettingsRow
          key={key}
          testId="api-endpoint"
          title={label}
          info={info}
          description={<code className="block truncate font-mono text-[0.6875rem] selectable" title={url} data-testid="api-endpoint-address">{displayAddress(url)}</code>}
          control={(
            <button
              type="button"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-primary transition-colors hover:bg-muted/70"
              onClick={() => copyUrl(url, key, label)}
              aria-label={`Copy ${label} URL`}
            >
              {copiedUrl === key ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            </button>
          )}
        />
      ))}
    </SettingsGroup>
  );
}

/** The account's API tokens: every one issued, a way to make another, a way to revoke. */
export function AccessTokensGroup({ homes, copyToClipboard }: Pick<ApiAccessSectionProps, 'homes' | 'copyToClipboard'>) {
  const { phone } = useSettingsLayout();
  const [createTokenDialogOpen, setCreateTokenDialogOpen] = useState(false);
  const [newTokenName, setNewTokenName] = useState('');
  const [newTokenPermissions, setNewTokenPermissions] = useState<Record<string, 'view' | 'control'>>({});
  const [newTokenExpiry, setNewTokenExpiry] = useState<'never' | '30days' | '90days' | '1year'>('never');
  const [newTokenRawToken, setNewTokenRawToken] = useState<string | null>(null);
  const [revokeTokenId, setRevokeTokenId] = useState<string | null>(null);

  const { data: accessTokensData, refetch: refetchAccessTokens } = useQuery<GetAccessTokensResponse>(
    GET_ACCESS_TOKENS,
    { fetchPolicy: 'cache-and-network' }
  );

  const [createAccessTokenMutation] = useMutation<CreateAccessTokenResponse>(CREATE_ACCESS_TOKEN);
  const [revokeAccessTokenMutation] = useMutation<RevokeAccessTokenResponse>(REVOKE_ACCESS_TOKEN);

  const resetCreateTokenForm = useCallback(() => {
    setNewTokenName('');
    setNewTokenPermissions({});
    setNewTokenExpiry('never');
    setNewTokenRawToken(null);
  }, []);

  const handleCreateAccessToken = useCallback(async () => {
    if (!newTokenName.trim()) {
      toast.error('Please enter a token name');
      return;
    }
    if (Object.keys(newTokenPermissions).length === 0) {
      toast.error('Please select at least one home');
      return;
    }

    let expiresAt: string | undefined;
    if (newTokenExpiry !== 'never') {
      const now = new Date();
      switch (newTokenExpiry) {
        case '30days': now.setDate(now.getDate() + 30); break;
        case '90days': now.setDate(now.getDate() + 90); break;
        case '1year': now.setFullYear(now.getFullYear() + 1); break;
      }
      expiresAt = now.toISOString();
    }

    try {
      const result = await createAccessTokenMutation({
        variables: {
          name: newTokenName.trim(),
          homePermissions: JSON.stringify(newTokenPermissions),
          expiresAt,
        },
      });

      if (result.data?.createAccessToken.success && result.data.createAccessToken.rawToken) {
        setNewTokenRawToken(result.data.createAccessToken.rawToken);
        refetchAccessTokens();
      } else {
        toast.error(result.data?.createAccessToken.error || 'Failed to create token');
      }
    } catch {
      toast.error('Failed to create token');
    }
  }, [newTokenName, newTokenPermissions, newTokenExpiry, createAccessTokenMutation, refetchAccessTokens]);

  const handleRevokeAccessToken = useCallback(async (tokenId: string) => {
    try {
      const result = await revokeAccessTokenMutation({
        variables: { tokenId },
      });

      if (result.data?.revokeAccessToken.success) {
        toast.success('Token revoked');
        refetchAccessTokens();
        setRevokeTokenId(null);
      } else {
        toast.error(result.data?.revokeAccessToken.error || 'Failed to revoke token');
      }
    } catch {
      toast.error('Failed to revoke token');
    }
  }, [revokeAccessTokenMutation, refetchAccessTokens]);

  const tokens = accessTokensData?.accessTokens ?? [];

  return (
    <>
      <SettingsGroup
        id="access-tokens"
        title="Access tokens"
        badge={<DevBadge />}
        description="Use as a Bearer token in the Authorization header."
        // On a phone the way to make one is the last row, in the accent
        // colour, where iOS puts an action; a desktop has it beside the heading.
        action={phone ? undefined : (
          <button type="button" className="font-medium text-primary hover:underline" onClick={() => setCreateTokenDialogOpen(true)}>
            Create Token
          </button>
        )}
      >
        {tokens.length === 0 && <SettingsRow description="No access tokens created yet." />}
        {tokens.map((token) => {
          const permissions = JSON.parse(token.homePermissions) as Record<string, 'view' | 'control'>;
          // What it reaches in two words, as a connected app's row says it.
          // Counted where the homes can be named; where none can (the server
          // may keep a home under another of its ids), its roles are still read.
          const named = reachedHomes(permissions, homes);
          const reach = named.length > 0
            ? accessSummary(named, homeCount(homes))
            : reachWords(appReach(token.homePermissions, homes));
          const expires = shortDate(token.expiresAt);
          return (
            <SettingsRow
              key={token.id}
              testId="access-token"
              title={(
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span>{token.name}</span>
                  <code className="font-mono text-xs font-normal text-muted-foreground selectable">{token.tokenPrefix}</code>
                </span>
              )}
              description={<span data-testid="access-token-summary">{reach} · {usedWords(token.lastUsedAt)} · {expires ? `expires ${expires}` : 'never expires'}</span>}
              control={(
                <AlertDialog open={revokeTokenId === token.id} onOpenChange={(open) => !open && setRevokeTokenId(null)}>
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-7 text-xs text-destructive hover:text-destructive" onClick={() => setRevokeTokenId(token.id)}>
                      Revoke
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="z-[10070]">
                    <AlertDialogHeader>
                      <AlertDialogTitle>Revoke access token?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This will immediately revoke <span className="font-medium text-foreground">{token.name}</span>. Any applications using this token will lose access.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
                        onClick={() => handleRevokeAccessToken(token.id)}
                      >
                        Revoke
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            />
          );
        })}
        {phone && (
          <button
            type="button"
            data-testid="access-token-new"
            onClick={() => setCreateTokenDialogOpen(true)}
            className="flex min-h-[3.125rem] w-full items-center px-4 py-2 text-left text-[0.9375rem] text-primary transition-colors active:bg-muted/60"
          >
            New token
          </button>
        )}
      </SettingsGroup>

        {/* Create Token Button + Dialog */}
        <Dialog open={createTokenDialogOpen} onOpenChange={(open) => {
          setCreateTokenDialogOpen(open);
          if (!open) resetCreateTokenForm();
        }}>
          <DialogContent className="sm:max-w-md" style={{ zIndex: 10030 }}>
            <DialogHeader>
              <DialogTitle>{newTokenRawToken ? 'Token Created' : 'Create Access Token'}</DialogTitle>
              <DialogDescription>
                {newTokenRawToken
                  ? 'Save this token now - it will only be shown once!'
                  : 'Create a token to access the API programmatically.'
                }
              </DialogDescription>
            </DialogHeader>

            {newTokenRawToken ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 p-4">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-amber-800 dark:text-amber-200">Save this token now!</p>
                      <p className="text-xs text-amber-700 dark:text-amber-300">This token will only be shown once. Copy it to a secure location.</p>
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Your access token</Label>
                  <div className="flex gap-2">
                    <code className="flex-1 rounded-md bg-muted px-3 py-2 text-xs font-mono break-all select-all selectable">
                      {newTokenRawToken}
                    </code>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        copyToClipboard(newTokenRawToken);
                        toast.success('Token copied');
                      }}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <Button className="w-full" onClick={() => {
                  setCreateTokenDialogOpen(false);
                  resetCreateTokenForm();
                }}>
                  Done
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="token-name">Token name</Label>
                  <Input
                    id="token-name"
                    placeholder="e.g., Home Assistant, Shortcuts"
                    value={newTokenName}
                    onChange={(e) => setNewTokenName(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Home permissions</Label>
                  <div className="rounded-lg border divide-y">
                    {homes.map((home) => (
                      <div key={home.id} className="flex items-center justify-between p-3">
                        <div className="flex items-center gap-3">
                          <Checkbox
                            id={`home-${home.id}`}
                            checked={home.id in newTokenPermissions}
                            onCheckedChange={(checked) => {
                              if (checked) {
                                setNewTokenPermissions(prev => ({ ...prev, [home.id]: 'control' }));
                              } else {
                                setNewTokenPermissions(prev => {
                                  const next = { ...prev };
                                  delete next[home.id];
                                  return next;
                                });
                              }
                            }}
                          />
                          <Label htmlFor={`home-${home.id}`} className="cursor-pointer">{home.name}</Label>
                        </div>
                        {home.id in newTokenPermissions && (
                          <Select
                            value={newTokenPermissions[home.id]}
                            onValueChange={(value: 'view' | 'control') => {
                              setNewTokenPermissions(prev => ({ ...prev, [home.id]: value }));
                            }}
                          >
                            <SelectTrigger className="w-24 h-8">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent style={{ zIndex: 10040 }}>
                              <SelectItem value="view">View</SelectItem>
                              <SelectItem value="control">Control</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                    ))}
                    {homes.length === 0 && (
                      <p className="text-sm text-muted-foreground p-3">No homes available. Homes appear here once a relay is serving one.</p>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Expiration</Label>
                  <Select value={newTokenExpiry} onValueChange={(value: 'never' | '30days' | '90days' | '1year') => setNewTokenExpiry(value)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent style={{ zIndex: 10040 }}>
                      <SelectItem value="never">Never</SelectItem>
                      <SelectItem value="30days">30 days</SelectItem>
                      <SelectItem value="90days">90 days</SelectItem>
                      <SelectItem value="1year">1 year</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <Button
                  className="w-full"
                  onClick={handleCreateAccessToken}
                  disabled={!newTokenName.trim() || Object.keys(newTokenPermissions).length === 0}
                >
                  Create Token
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>
    </>
  );
}
