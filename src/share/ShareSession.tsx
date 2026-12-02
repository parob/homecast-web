/**
 * What a share link's page knows about itself, and the label that says so.
 *
 * The dashboard on a share link is the real one (see `mode.ts`), so the only
 * thing that tells a visitor they are looking at someone else's home is the
 * label drawn here: "Shared · Can control" in the header capsule, where a
 * signed-in dashboard keeps search and its menu. It opens a card that says
 * what the link is, what it allows and whether it is live. A view-only link
 * that a passcode can upgrade carries Unlock beside it — never inside the
 * card, because it is the one action a visitor can take.
 *
 * The session itself is provided by the page (`SharedEntityPage`), which is
 * the only thing that talks to the server about the share.
 */
import { createContext, useContext, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, Eye, KeyRound, Users, Zap, ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ConnectionQuality } from '@/server/connection-quality';
import { connectionPresentation } from '@/lib/connection-presentation';
import { headerDotClass, headerGlassClass, headerGlassControlClass } from '@/lib/header-chrome';

export interface ShareSession {
  hash: string;
  passcode: string | null;
  /** What the link grants: `home`, `room`, `collection`, … */
  kind: string;
  name: string;
  role: 'view' | 'control';
  /** The one home the dashboard is drawing. */
  homeId: string;
  /** The owner records this home and has opened that to link holders. */
  analyticsEnabled: boolean;
  accessoryCount: number;
  roomCount: number;
  /** The share's own socket. `unknown` until it is actually carrying updates. */
  quality: ConnectionQuality;
  /** A passcode would turn this view-only link into one that can control. */
  canUnlock: boolean;
  /** Try a passcode. */
  unlock: (passcode: string) => Promise<UnlockResult>;
}

/** What a passcode did: opened control, was not the one, or could not be checked. */
export type UnlockResult = 'granted' | 'refused' | 'unreachable';

const ShareSessionContext = createContext<ShareSession | null>(null);

export const ShareSessionProvider = ShareSessionContext.Provider;

/** The share this page is showing, or null on every page that is not a share link's. */
export function useShareSession(): ShareSession | null {
  return useContext(ShareSessionContext);
}

function accessLabel(role: ShareSession['role']): string {
  return role === 'control' ? 'Can control' : 'View only';
}

function countLabel(count: number): string {
  return `${count} ${count === 1 ? 'accessory' : 'accessories'}`;
}

/** The card both triggers open: what the link is, what it allows, whether it is live. */
function ShareDetails({ share }: { share: ShareSession }) {
  const connection = connectionPresentation(share.quality);
  const RoleIcon = share.role === 'control' ? Zap : Eye;
  return (
    <div className="text-sm">
      <div className="px-0.5">
        <div className="truncate text-[15px] font-semibold leading-tight">{share.name}</div>
        <div className="mt-0.5 text-[13px] text-muted-foreground">Shared with you by link</div>
      </div>
      <div className="mt-2.5 border-t pt-1.5">
        <div className="flex items-center gap-2.5 px-0.5 py-1.5">
          <RoleIcon className="h-4 w-4 shrink-0" />
          <span className="flex-1">{accessLabel(share.role)}</span>
          <span className="text-[13px] text-muted-foreground">{countLabel(share.accessoryCount)}</span>
        </div>
        <div className="flex items-center gap-2.5 px-0.5 py-1.5">
          <span className="flex h-4 w-4 shrink-0 items-center justify-center">
            <span className={cn(
              'h-2 w-2 rounded-full',
              share.quality === 'good' ? 'bg-emerald-500' : connection.dotClass,
              connection.pulse && 'motion-safe:animate-pulse',
            )} />
          </span>
          {share.quality === 'good' ? (
            <>
              <span className="flex-1">Live</span>
              <span className="text-[13px] text-muted-foreground">Updates as it changes</span>
            </>
          ) : (
            <span className="flex-1">{connection.headline}</span>
          )}
        </div>
      </div>
      <a
        href="https://homecast.cloud"
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1.5 flex items-center gap-2 border-t px-0.5 pt-2.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
      >
        <span className="flex-1">Shared via Homecast</span>
        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
      </a>
    </div>
  );
}

/**
 * A popover that survives the tap that opened it. Radix closes on pointerdown,
 * which on touch fires before the opening tap has finished.
 */
function useTouchSafePopover() {
  const [open, setOpen] = useState(false);
  const openedAt = useRef(0);
  return {
    open,
    onOpenChange: (next: boolean) => {
      if (next) openedAt.current = Date.now();
      setOpen(next);
    },
    onPointerDownOutside: (event: Event) => {
      if (Date.now() - openedAt.current < 300) event.preventDefault();
    },
  };
}

const CARD_CLASS = 'w-[280px] p-3 window-no-drag max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain';

function UnlockDialog({ share, open, onOpenChange }: { share: ShareSession; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [passcode, setPasscode] = useState('');
  const [answer, setAnswer] = useState<UnlockResult | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!passcode.trim() || busy) return;
    setBusy(true);
    setAnswer(null);
    try {
      const result = await share.unlock(passcode);
      if (result === 'granted') {
        setPasscode('');
        onOpenChange(false);
      } else {
        setAnswer(result);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) { setPasscode(''); setAnswer(null); } onOpenChange(next); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Enter Passcode</DialogTitle>
          <DialogDescription>
            The passcode for {share.name} lets you control it from this link.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-2">
            <Input
              type="password"
              placeholder="Passcode"
              value={passcode}
              onChange={(event) => { setPasscode(event.target.value); setAnswer(null); }}
              autoFocus
            />
            {answer === 'refused' && <p className="text-xs text-destructive">That passcode doesn't unlock control.</p>}
            {/* Not the passcode's fault, and saying it was would send someone back to the owner for a new one. */}
            {answer === 'unreachable' && <p className="text-xs text-destructive">Couldn't check the passcode. Check your connection and try again.</p>}
          </div>
          <Button type="submit" size="sm" className="w-full" disabled={!passcode.trim() || busy}>
            Unlock
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The header capsule on a share link: the label, and Unlock when there is
 * something to unlock. Stands where a signed-in dashboard has search and its
 * menu, neither of which a link holder has.
 */
export function ShareHeaderLabel({ inkIsLight }: { inkIsLight: boolean }) {
  const share = useShareSession();
  const popover = useTouchSafePopover();
  const [unlocking, setUnlocking] = useState(false);
  if (!share) return null;

  return (
    <div data-share-label="" className={cn('flex items-center gap-0.5 p-[2px] transition-colors duration-300 window-no-drag', headerGlassClass(inkIsLight))}>
      <Popover open={popover.open} onOpenChange={popover.onOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Shared with you. ${accessLabel(share.role)}. Details`}
            className={cn(
              'inline-flex h-[max(2.25rem,36px)] items-center gap-[7px] whitespace-nowrap rounded-full pl-3.5 pr-3 text-sm font-medium',
              'transition-colors duration-300 focus-visible:outline-none',
              headerGlassControlClass(inkIsLight),
              popover.open && (inkIsLight ? '!bg-white/15' : '!bg-black/10'),
            )}
          >
            <Users className="h-[15px] w-[15px] shrink-0" />
            <span>Shared</span>
            <span aria-hidden className="opacity-50">·</span>
            <span className="opacity-80">{accessLabel(share.role)}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-80" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" side="bottom" sideOffset={8} className={CARD_CLASS} onPointerDownOutside={popover.onPointerDownOutside}>
          <ShareDetails share={share} />
        </PopoverContent>
      </Popover>
      {share.canUnlock && (
        <>
          <button
            type="button"
            onClick={() => setUnlocking(true)}
            className="inline-flex h-[max(2.25rem,36px)] items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none"
          >
            <KeyRound className="h-3.5 w-3.5 shrink-0" />
            <span>Unlock</span>
          </button>
          <UnlockDialog share={share} open={unlocking} onOpenChange={setUnlocking} />
        </>
      )}
    </div>
  );
}

/**
 * The dot beside the title, on a share link. The dashboard's own dot reports
 * the account's connection to Homecast; a link holder has none, so this one
 * reports the share's socket — the only thing here that can go quiet.
 */
export function ShareStatusDot({ inkIsLight, haloStrong }: { inkIsLight: boolean; haloStrong?: boolean }) {
  const share = useShareSession();
  const popover = useTouchSafePopover();
  if (!share) return null;
  const connection = connectionPresentation(share.quality);

  return (
    <Popover open={popover.open} onOpenChange={popover.onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={connection.srLabel}
          className={cn(
            'flex items-center justify-center rounded-full font-medium transition-all duration-300 window-no-drag',
            connection.label ? 'h-7 gap-1.5 px-2 text-[12px]' : 'h-7 w-7 p-0',
            headerDotClass(inkIsLight, haloStrong),
            connection.label && (inkIsLight ? 'bg-white/15' : 'bg-black/10'),
          )}
        >
          <span className={cn(
            'shrink-0 rounded-full',
            connection.label ? 'h-2 w-2' : 'h-3 w-3 shadow-[0_1px_2px_rgba(0,0,0,0.35)]',
            share.quality === 'good' ? 'bg-emerald-500' : connection.dotClass,
            connection.pulse && 'motion-safe:animate-pulse',
          )} />
          {connection.label}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="bottom" sideOffset={8} className={CARD_CLASS} onPointerDownOutside={popover.onPointerDownOutside}>
        <ShareDetails share={share} />
      </PopoverContent>
    </Popover>
  );
}
