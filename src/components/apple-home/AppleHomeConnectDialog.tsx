import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, CircleAlert, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { InfoButton } from '@/components/settings/kit';
import { readinessVerdict } from '@/lib/apple-home/info';
import type { AppleHomeInfo, AppleHomeReadiness } from '@/lib/apple-home/types';
import { HomeKit } from '@/native/homekit-bridge';
import { ANNOUNCE_SECONDS, canAddFromThisDevice } from './useAppleHome';

/**
 * Adding a home to Apple Home.
 *
 * Four of Homecast's own screens around Apple's: what is needed, the code,
 * (Apple's Add Accessory sheet), finishing, done. Nothing is chosen here: the
 * home is added empty, and what appears in Apple Home is whatever is switched
 * on to show there, before or after.
 *
 * It can only be done from the Homecast app on an iPhone or iPad, on the
 * home's own Wi-Fi: Apple Home adds accessories from nowhere else, and for a
 * home whose relay is not in the house this device is also what tells the
 * home's hub where to look. Apple does not let an app hand the code to its
 * screens, so the person types it; the steps are spelled out on the code
 * screen because Homecast is hidden while Apple's sheet is open.
 */

type Step = 'checks' | 'code' | 'finishing' | 'done';

/** How long the home's hub is waited for before saying it has not come. */
const HUB_WAIT_MS = 60_000;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  info: AppleHomeInfo;
  /** Start adding, or get a new code. Resolves with why not, or null. */
  begin: () => Promise<string | null>;
  /** The HomeKit home to add it to, so Apple's sheet opens on the right one. */
  homeKitHomeId?: string;
  /** Open the chooser, from the last screen. */
  onChoose?: () => void;
  /**
   * The thing whose "Show in Apple Home" brought the person here, when that is
   * how they arrived: the first screen then says it is saved and waiting, and
   * the last one says it is in Apple Home. The home's name is for that screen.
   */
  thing?: { name: string; picture?: ReactNode };
  homeName?: string;
}

function Tick({ state, title, detail }: { state: 'done' | 'waiting' | 'problem' | 'ask'; title: string; detail?: string }) {
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-2">
      <span
        aria-hidden="true"
        className={
          state === 'done'
            ? 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white'
            : state === 'problem'
              ? 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-600 text-white'
              : state === 'ask'
                ? 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-sm font-semibold text-white'
                : 'flex h-6 w-6 shrink-0 items-center justify-center text-muted-foreground'
        }
      >
        {state === 'done' && <Check className="h-3.5 w-3.5" />}
        {state === 'problem' && <CircleAlert className="h-3.5 w-3.5" />}
        {state === 'waiting' && <Loader2 className="h-5 w-5 animate-spin" />}
        {state === 'ask' && '?'}
      </span>
      <div className="min-w-0">
        <div className="text-sm font-medium">{title}</div>
        {detail && <div className="text-xs text-muted-foreground">{detail}</div>}
      </div>
    </div>
  );
}

const CARD = 'divide-y divide-border/70 overflow-hidden rounded-xl border bg-card';
const STEPS = ['More options…', 'Homecast', 'Add Anyway', 'Enter this code'];

export function AppleHomeConnectDialog({ open, onOpenChange, info, begin, homeKitHomeId, onChoose, thing, homeName }: Props) {
  const [step, setStep] = useState<Step>('checks');
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [waitedTooLong, setWaitedTooLong] = useState(false);
  const here = canAddFromThisDevice();
  // Before anything is made: does this home have a hub, and is this the
  // network that hub is on? Null until asked, and where it cannot be asked.
  const [readiness, setReadiness] = useState<AppleHomeReadiness | null>(null);
  const [checking, setChecking] = useState(false);
  const check = useCallback(async () => {
    setChecking(true);
    setReadiness(await HomeKit.appleHomeReadiness(homeKitHomeId));
    setChecking(false);
  }, [homeKitHomeId]);
  const verdict = readinessVerdict(readiness);
  const frontDoor = info.hosted === 'front_door';
  const announcement = info.announcement;
  const announcing = useRef<ReturnType<typeof setInterval> | null>(null);

  // Where the flow stands follows what the server says, so reopening the
  // dialog part-way, or the code running out, lands on the right screen.
  useEffect(() => {
    if (!open) return;
    if (info.state === 'connected') setStep('done');
    else if (info.state === 'waiting_for_hub') setStep('finishing');
    else if (info.state === 'adding') setStep((current) => (current === 'checks' ? 'code' : current));
    else if (info.state === 'not_added') setStep((current) => (current === 'finishing' ? 'code' : current));
  }, [open, info.state]);

  useEffect(() => {
    if (open && step === 'checks' && here) void check();
  }, [open, step, here, check]);

  const stopAnnouncing = useCallback(() => {
    if (announcing.current) clearInterval(announcing.current);
    announcing.current = null;
    void HomeKit.appleHomeStopAnnouncing();
  }, []);

  // A home whose relay is not in the house is announced from this device for
  // as long as it is being added and its hub awaited: the phone's own Home
  // app and the hub both find it by that.
  const startAnnouncing = useCallback(() => {
    if (!frontDoor || !announcement || announcing.current) return;
    const say = () => void HomeKit.appleHomeAnnounce(announcement, ANNOUNCE_SECONDS + 10);
    say();
    announcing.current = setInterval(say, ANNOUNCE_SECONDS * 1000);
  }, [frontDoor, announcement]);

  useEffect(() => {
    if (!open || step === 'checks' || step === 'done') stopAnnouncing();
    else startAnnouncing();
  }, [open, step, startAnnouncing, stopAnnouncing]);
  useEffect(() => stopAnnouncing, [stopAnnouncing]);

  useEffect(() => {
    setWaitedTooLong(false);
    if (!open || step !== 'finishing' || info.state !== 'waiting_for_hub') return undefined;
    const timer = setTimeout(() => setWaitedTooLong(true), HUB_WAIT_MS);
    return () => clearTimeout(timer);
  }, [open, step, info.state]);

  const start = async () => {
    setWorking(true);
    setProblem(null);
    const whyNot = await begin();
    setWorking(false);
    if (whyNot) setProblem(whyNot);
    else setStep('code');
  };

  const openAppleSheet = async () => {
    setProblem(null);
    setStep('finishing');
    const result = await HomeKit.appleHomeAddAccessory(homeKitHomeId);
    if (!result.added && !result.cancelled && result.error) setProblem(result.error);
    // Closed without adding: back to the code, which is still good.
    if (!result.added) setStep((current) => (current === 'finishing' && info.state !== 'waiting_for_hub' ? 'code' : current));
  };

  const copy = async () => {
    if (!info.setupCode) return;
    try {
      await navigator.clipboard.writeText(info.setupCode);
      toast.success('Code copied');
    } catch {
      // No clipboard here: the code is on screen to be read.
    }
  };

  const expired = step === 'code' && info.state === 'not_added' && !working;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm gap-4" data-testid="apple-home-connect">
        {step === 'checks' && (
          <>
            <div className="flex items-center gap-1.5">
              <DialogTitle>{thing ? 'Show in Apple Home' : 'Before you add it'}</DialogTitle>
              <InfoButton label="About what is needed">
                Apple Home shows Homecast through a home hub: an Apple TV or a HomePod. Adding it is done once, from
                your iPhone or iPad, on the same Wi-Fi as that hub. Nothing appears in Apple Home until you choose
                what to show.
              </InfoButton>
            </div>
            <DialogDescription className="sr-only">What is needed to add this home to Apple Home.</DialogDescription>
            {thing && (
              // Met where it is first wanted: the thing is already saved, and
              // this is the one step between it and Apple Home.
              <div className="flex flex-col items-center gap-2 text-center" data-testid="apple-home-first-show">
                {thing.picture && <div className="w-3/5">{thing.picture}</div>}
                <div className="text-base font-semibold leading-snug">
                  Add {homeName ?? 'this home'} to Apple Home first
                </div>
                <div className="text-xs text-muted-foreground">
                  {here ? 'Once, from this device, at home. About a minute.' : 'Once, from the Homecast app on your iPhone, at home.'}
                </div>
              </div>
            )}
            <div className={CARD} data-testid="apple-home-readiness">
              {[verdict.hub, verdict.wifi].map((line, index) => (
                checking
                  ? <Tick key={index} state="waiting" title={index === 0 ? 'Home hub' : 'Your home Wi-Fi'} detail="Checking" />
                  : line.state === 'plain'
                    ? (
                      <div key={index} className="px-4 py-3">
                        <div className="text-sm font-medium">{line.title}</div>
                        <div className="text-xs text-muted-foreground">{line.detail}</div>
                      </div>
                    )
                    : <Tick key={index} state={line.state === 'ok' ? 'done' : line.state === 'stop' ? 'problem' : 'ask'} title={line.title} detail={line.detail} />
              ))}
              {!here && (
                <Tick state="problem" title="Your iPhone or iPad" detail="Open Homecast there to add it" />
              )}
            </div>
            {problem && <p className="text-xs text-red-500" role="alert">{problem}</p>}
            {verdict.blocked && !checking ? (
              // Known to be wrong: adding now would make a bridge nothing can reach.
              <Button className="w-full" onClick={() => void check()}>Check again</Button>
            ) : (
              <Button className="w-full" disabled={!here || working || checking || !info.canManage} onClick={() => void start()}>
                {working ? 'Getting ready…' : verdict.unsure ? 'Continue anyway' : thing ? 'Add to Apple Home' : 'Continue'}
              </Button>
            )}
            {thing && (
              <>
                <Button variant="ghost" className="w-full" onClick={() => onOpenChange(false)}>Not now</Button>
                <p className="text-center text-xs text-muted-foreground">
                  {thing.name} is saved either way, and appears once the home is added.
                </p>
              </>
            )}
            {verdict.unsure && !checking && (
              <button type="button" className="mx-auto text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={() => void check()}>
                Check again
              </button>
            )}
          </>
        )}

        {step === 'code' && (
          <>
            <div className="flex items-center gap-1.5">
              <DialogTitle>Your code</DialogTitle>
              <InfoButton label="About the code">
                Apple asks for this code to add Homecast. It is good for ten minutes and is never shown anywhere else.
                Apple will also say the accessory is not certified. That is expected: tap Add Anyway.
              </InfoButton>
            </div>
            <DialogDescription className="sr-only">The setup code to type into Apple&apos;s screens.</DialogDescription>
            {expired ? (
              <div className="rounded-xl border bg-card px-4 py-6 text-center">
                <div className="text-sm font-semibold">That code has expired</div>
                <div className="mt-1 text-xs text-muted-foreground">Nothing was added</div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-3 py-4">
                <div className="font-mono text-2xl font-bold tracking-widest" data-testid="apple-home-code" aria-label="Setup code">
                  {info.setupCode ?? '··· ·· ···'}
                </div>
                <div className="flex items-center gap-3">
                  <Button variant="outline" size="sm" onClick={() => void copy()} disabled={!info.setupCode}>Copy</Button>
                  <span className="text-xs text-muted-foreground">Good for 10 minutes</span>
                </div>
              </div>
            )}
            {!expired && (
              <section className="space-y-2">
                <h3 className="px-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">On Apple&apos;s screens</h3>
                <ol className={CARD}>
                  {STEPS.map((text, index) => (
                    <li key={text} className="flex min-h-11 items-center gap-3 px-4 py-2 text-sm font-medium">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-bold">{index + 1}</span>
                      {text}
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {problem && <p className="text-xs text-red-500" role="alert">{problem}</p>}
            {expired ? (
              <Button className="w-full" disabled={working} onClick={() => void start()}>Get a new code</Button>
            ) : (
              <Button className="w-full" disabled={!info.setupCode} onClick={() => void openAppleSheet()}>Continue</Button>
            )}
          </>
        )}

        {step === 'finishing' && (
          <>
            <DialogTitle>{waitedTooLong ? 'Almost there' : 'Finishing'}</DialogTitle>
            <DialogDescription className="sr-only">Waiting for your home hub to connect.</DialogDescription>
            <div className={CARD}>
              <Tick
                state={info.state === 'waiting_for_hub' || info.state === 'connected' ? 'done' : 'waiting'}
                title={info.state === 'waiting_for_hub' || info.state === 'connected' ? 'Added to Apple Home' : 'Adding to Apple Home'}
              />
              {waitedTooLong ? (
                <Tick state="problem" title="Your home hub hasn’t connected" detail="No answer after a minute" />
              ) : (
                <Tick state="waiting" title="Waiting for your home hub" detail="Usually a few seconds" />
              )}
            </div>
            {waitedTooLong && (
              <div className={CARD}>
                <div className="px-4 py-3 text-sm font-medium">Is your Apple TV or HomePod on?</div>
                <div className="px-4 py-3 text-sm font-medium">Same Wi-Fi as this device?</div>
              </div>
            )}
            {problem && <p className="text-xs text-red-500" role="alert">{problem}</p>}
            {waitedTooLong ? (
              <div className="space-y-1">
                <Button className="w-full" onClick={() => { setWaitedTooLong(false); stopAnnouncing(); startAnnouncing(); }}>Try again</Button>
                <Button variant="ghost" className="w-full" onClick={() => onOpenChange(false)}>Finish later</Button>
              </div>
            ) : (
              <p className="text-center text-xs text-muted-foreground">Keep Homecast open</p>
            )}
          </>
        )}

        {step === 'done' && (
          <>
            <DialogTitle>Added to Apple Home</DialogTitle>
            <DialogDescription className="sr-only">This home is connected to Apple Home.</DialogDescription>
            <div className={CARD}>
              <Tick state="done" title="Connected" detail="Through your home hub" />
            </div>
            {thing ? (
              <>
                <div className="rounded-xl border bg-card px-4 py-4 text-sm">
                  <span className="font-medium">{thing.name}</span>
                  <span className="text-muted-foreground"> is in Apple Home. Move it to its room in the Home app.</span>
                </div>
                <Button className="w-full" onClick={() => onOpenChange(false)}>Done</Button>
              </>
            ) : (
              <>
                <div className="rounded-xl border bg-card px-4 py-4 text-sm text-muted-foreground">Nothing is shown yet</div>
                <Button className="w-full" onClick={() => { onOpenChange(false); onChoose?.(); }}>Choose what to show</Button>
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
