/**
 * The pieces the redesigned landing page is assembled from. Copy lives in
 * content.ts; the app is the real one (RealApp) and Agent beside it is AgentDemo.
 */
import { useEffect, useRef, useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import { HeroCtas } from '@/components/marketing/landing/HeroCtas';
import { PlanSection } from '@/components/marketing/plans/PlanSection';
import { FAQ, FAQItem } from '@/components/FAQ';
import { getPricing, usePricing } from '@/lib/pricing';
import { Wallpaper } from '@/components/marketing/landing/demos/scaled';
import { AgentFrame } from './AgentDemo';
import { RealApp } from './RealApp';
import { useSandboxHome } from './useSandboxHome';
import { FORMS, HERO, QUESTIONS, type Form } from './content';

/** Whether there is room for the app's desktop layout beside Agent. */
function useIsWide(): boolean {
  const query = '(min-width: 1024px)';
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setWide(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return wide;
}

/** Where the selected shape runs: a quiet line of names, swapped with a fade. */
function Platforms({ form, all = false }: { form: Form; all?: boolean }) {
  const names = all ? [...FORMS.mobile.platforms, ...FORMS.desktop.platforms] : FORMS[form].platforms;
  return (
    // Keyed by what it shows, so a switch replaces it and the fade plays again.
    <p key={names.join()} aria-live="polite" className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-muted-foreground animate-in fade-in duration-500">
      {names.map((name, index) => (
        <span key={name} className="flex items-center gap-2">
          {index > 0 && <span aria-hidden="true" className="h-0.5 w-0.5 rounded-full bg-muted-foreground/60" />}
          {name}
        </span>
      ))}
    </p>
  );
}

/** Desktop or mobile: the same running app, in its other layout. */
function FormSwitch({ form, onChange }: { form: Form; onChange: (form: Form) => void }) {
  const icons = { desktop: Monitor, mobile: Smartphone } as const;
  return (
    <div role="group" aria-label="Show the app as" className="inline-flex rounded-full bg-muted p-1">
      {(Object.keys(FORMS) as Form[]).map((id) => {
        const Icon = icons[id];
        return (
          <button key={id} type="button" aria-pressed={form === id} onClick={() => onChange(id)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${form === id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />{FORMS[id].label}
          </button>
        );
      })}
    </div>
  );
}

/** How long the app is out of sight while it re-lays itself out for the other shape. */
const SWITCH_OUT_MS = 180;
const SWITCH_IN_MS = 420;

/**
 * The app, with Agent open — the whole pitch.
 *
 * The app is the real one, in a frame, on a sandbox household (RealApp). It
 * shows off what Homecast does the way the product itself does: its own
 * sidebar, its Automations page, its ⋯ menu and Settings, sharing, deals —
 * nothing here points at any of it.
 *
 * Agent is beside it, acting on the same household: what it changes, the app
 * shows. It is a replica for now, because the real panel is not in this build.
 *
 * On a wide screen it is one window, and a switch beneath it shows the app as
 * it is on a desktop or on a phone. It is one frame throughout — the switch
 * only changes the room the app is given, and the app answers with its own
 * other layout — so the home, and the conversation, carry across. The app is
 * taken out of sight for the moment it spends rearranging itself.
 *
 * On a narrow screen there is only the phone shape, stacked, and no switch.
 */
export function AppWithAgent() {
  const frame = useRef<HTMLIFrameElement>(null);
  const home = useSandboxHome(frame);
  const wide = useIsWide();
  const [form, setForm] = useState<Form>('desktop');
  const [switching, setSwitching] = useState(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const change = (next: Form) => {
    if (next === form || switching) return;
    setSwitching(true);
    timers.current.push(
      window.setTimeout(() => setForm(next), SWITCH_OUT_MS),
      window.setTimeout(() => setSwitching(false), SWITCH_OUT_MS + SWITCH_IN_MS),
    );
  };

  if (!wide) {
    return (
      <div className="flex flex-col items-center gap-6">
        <AgentFrame home={home} phone className="h-[660px] w-full max-w-[390px]" />
        <div className="relative h-[740px] w-full max-w-[390px] overflow-hidden rounded-[36px] border border-border/50 shadow-lg">
          <Wallpaper />
          <RealApp ref={frame} minWidth={320} className="h-full w-full" />
        </div>
        <Platforms form="mobile" all />
      </div>
    );
  }

  const phone = form === 'mobile';
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative w-full overflow-hidden rounded-xl border border-border/50 shadow-lg">
        <Wallpaper />
        {/* Side by side with no gap as one app on a desktop; two phones apart on mobile. */}
        <div className={`relative flex h-[700px] items-center justify-center ${phone ? 'gap-8' : ''}`}>
          <div className={`relative transition-opacity ${switching ? 'opacity-0 duration-150' : 'opacity-100 duration-300'} ${phone ? 'h-[660px] w-[390px] flex-none overflow-hidden rounded-[36px] border border-white/20 shadow-2xl' : 'h-full min-w-0 flex-1'}`}>
            <RealApp ref={frame} minWidth={phone ? 320 : 1040} className="h-full w-full" />
          </div>
          <AgentFrame home={home} phone={phone}
            className={phone ? 'h-[660px] w-[390px] flex-none !border-white/20 !shadow-2xl' : 'h-full w-[22rem] flex-none py-3 pr-3 xl:w-[25.25rem]'} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        <FormSwitch form={form} onChange={change} />
        <Platforms form={form} />
      </div>
    </div>
  );
}

/** Headline, one line, and the calls to action. */
export function HeroWords() {
  return (
    <div className="text-center">
      <h1 className="mb-4 font-bold tracking-tight text-4xl sm:text-5xl lg:text-6xl" style={{ fontFamily: "'Outfit', sans-serif" }}>
        {HERO.title}
      </h1>
      <p className="mx-auto mb-8 max-w-lg text-lg text-muted-foreground">{HERO.subtitle}</p>
      <HeroCtas className="justify-center" />
    </div>
  );
}

/** The three plans, on the page rather than behind a link. */
export function Plans() {
  const pricing = usePricing() ?? getPricing();
  return (
    <section id="plans" className="border-t border-border/50 px-6 py-16">
      <div className="mx-auto max-w-6xl">
        <h2 className="mb-10 text-center text-3xl font-bold">Plans</h2>
        <PlanSection pricing={pricing} />
      </div>
    </section>
  );
}

export function Questions() {
  return (
    <section className="border-t border-border/50 px-6 py-16">
      <div className="mx-auto max-w-3xl">
        <FAQ title="Questions">
          {QUESTIONS.map((item) => <FAQItem key={item.q} question={item.q}>{item.a}</FAQItem>)}
        </FAQ>
      </div>
    </section>
  );
}
