import { useEffect, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { getRelayAddress, isClientMode } from '@/lib/config';
import { settingsPageLabel } from '@/lib/settings-nav';
import { isRelayCapable } from '@/native/homekit-bridge';
import { ExternalAnchor } from './ExternalAnchor';
import { RelayInfoCard } from './RelayInfoCard';
import { SettingsGroup, SettingsPageHeader, SettingsRow } from './kit';

/**
 * Settings → Advanced → the relay page, in Community: "This Mac" on the
 * relay itself, "Relay" anywhere else.
 *
 * On the relay Mac: what it is called and the address your other devices open.
 * On anything else: the relay this device is connected to, and how.
 *
 * These lived on the page called "Community" in the Plan slot, with the
 * connected relay's address a second time on Account.
 */
export function CommunityRelaySection({ copyToClipboard }: { copyToClipboard: (text: string) => boolean }) {
  const onRelay = isRelayCapable();

  // The relay's address on the LAN. `window.location.origin` is never it:
  // on the relay Mac it is loopback, and on a phone the page is served by
  // *that phone's* own loopback server, so the origin means "this device"
  // wherever it is read — copying it to another device hands over a link to
  // nothing. Two sources, because the answer lives in different places:
  //   - on the relay, only the server knows, and it reports it on /health;
  //   - on a client, it is the relay origin the app already paired with.
  const [lanOrigin, setLanOrigin] = useState<string | null>(null);
  useEffect(() => {
    if (!onRelay) return;
    let cancelled = false;
    fetch('/health', { signal: AbortSignal.timeout(4000) })
      .then(r => r.json())
      .then(d => {
        if (cancelled || !d?.lanAddress) return;
        setLanOrigin(`http://${d.lanAddress}:${d.port || window.location.port || 5656}`);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [onRelay]);
  // Falls back to the origin only where it is genuinely the relay's — a plain
  // browser pointed at the relay over the LAN. A client with no paired relay
  // has no portal address to offer, and shows no row rather than a wrong one.
  const clientRelayOrigin = !onRelay ? getRelayAddress() : null;
  const inApp = !!(window as Window & { isHomecastApp?: boolean }).isHomecastApp;
  const portalUrl = lanOrigin ?? clientRelayOrigin ?? (inApp && !onRelay ? null : window.location.origin);

  // What this relay calls itself. Goes through the local resolver rather than
  // touching IndexedDB directly, so the write also re-advertises — and so the
  // same path is reachable over HTTP, which is the only way any of this is
  // testable without driving the Mac's own window.
  const [relayName, setRelayName] = useState('');
  const [relayNameSaved, setRelayNameSaved] = useState(false);
  useEffect(() => {
    if (!onRelay) return;
    let cancelled = false;
    (async () => {
      try {
        const { handleGraphQL } = await import('@/server/local-graphql');
        // handleGraphQL is typed Promise<unknown> — it answers every operation,
        // so it has no single return shape. Narrow at the call site.
        const res = await handleGraphQL({ operationName: 'GetRelayName', variables: {}, local: true }) as
          { data?: { relayName?: string } } | null;
        if (!cancelled) setRelayName(res?.data?.relayName || '');
      } catch { /* leave blank; the relay falls back to its hostname */ }
    })();
    return () => { cancelled = true; };
  }, [onRelay]);

  const saveRelayName = async (value: string) => {
    const trimmed = value.trim();
    try {
      // Through the resolver, not straight to IndexedDB: it re-advertises for
      // us, so Bonjour TXT and /health change without a restart. A rename
      // nobody else can see is worse than no rename at all.
      const { handleGraphQL } = await import('@/server/local-graphql');
      await handleGraphQL({ operationName: 'SetRelayName', variables: { name: trimmed }, local: true });
      setRelayNameSaved(true);
      setTimeout(() => setRelayNameSaved(false), 2000);
    } catch { /* the field keeps what was typed; nothing else to undo */ }
  };

  const connectedAddress = isClientMode() ? getRelayAddress() : null;

  return (
    <div className="space-y-6" data-testid="community-relay-settings">
      <SettingsPageHeader
        title={settingsPageLabel('self-hosted-relay', { isCommunity: true, relayMac: onRelay })}
        description={onRelay
          ? 'This Mac is the relay: it serves your Apple Home to your other devices.'
          : 'The relay this device is connected to, and how.'}
      />

      {!onRelay && (
        <SettingsGroup title="Connected relay" id="connected-relay">
          <div className="p-3"><RelayInfoCard /></div>
          {connectedAddress && (
            <SettingsRow
              title="Address"
              control={<span className="font-mono text-xs text-muted-foreground">{connectedAddress}</span>}
            />
          )}
        </SettingsGroup>
      )}

      {(onRelay || portalUrl) && (
        <SettingsGroup title={onRelay ? 'This relay' : 'Open on another device'} id="this-relay">
          {onRelay && (
            <SettingsRow
              title={(
                <span className="flex items-center gap-2">
                  Relay name
                  {relayNameSaved && <span className="text-xs font-normal text-muted-foreground">Saved</span>}
                </span>
              )}
              info="What this Mac is called on your other devices. Leave it blank to use the computer's name."
              control={(
                <Input
                  value={relayName}
                  onChange={(e) => setRelayName(e.target.value)}
                  onBlur={(e) => saveRelayName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  placeholder={(window as Window & { homecastHostName?: string }).homecastHostName || 'This Mac'}
                  aria-label="Relay name"
                  className="h-8 w-44 text-sm"
                  maxLength={60}
                />
              )}
            />
          )}
          {portalUrl && (
            <SettingsRow
              title="Local portal"
              info="Open Homecast from any device on your network at this address."
            >
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <ExternalAnchor href={portalUrl} className="inline-flex min-w-0 items-center gap-1.5 font-mono text-xs font-medium">
                  <span className="truncate">{portalUrl}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </ExternalAnchor>
                <button
                  type="button"
                  onClick={() => copyToClipboard(portalUrl)}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  aria-label="Copy local portal URL"
                >
                  <Copy className="h-3 w-3" />
                  Copy
                </button>
              </div>
            </SettingsRow>
          )}
        </SettingsGroup>
      )}
    </div>
  );
}
