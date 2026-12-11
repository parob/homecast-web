/**
 * What the site sells, said as two things and not three.
 *
 * Homecast only does some of what it does while something is on all the time:
 * automations, Agent, sharing, and every device with no Apple Home access of
 * its own (Android, Windows, a browser) go through a Mac that is on. So the
 * one difference a visitor has to grasp is who hosts that:
 *
 *   Standard   nobody. It works while the app is open, on iPhone and iPad.
 *   Cloud      we do. It works all the time.
 *
 * Those are the two cards. Everything else is true and is one step away,
 * behind "More details": a Mac of your own can do the hosting on Standard for
 * free, and Community is the whole of Homecast on that Mac with no account.
 *
 * It has been three cards of four sentences each, a comparison chart, and two
 * relay cards under a "Homecast Cloud" box. Each asked the visitor to
 * understand the whole system before choosing, and the free plan had to mean two
 * things at once (with a Mac and without). Seventeen arrangements of the
 * three-plan version were drawn before this one; the fault was in showing
 * three, not in how they were laid out.
 *
 * The plans are called `free` and `paid` here, never by the words a visitor
 * reads: those were swapped on 2026-12-11 (the free plan was "Basic" and is
 * now "Standard"; the paid plan was "Standard" and is now "Cloud"), and the
 * stored value `standard` still means the paid one. See lib/plan.ts.
 *
 * "Apple Home", "accessory". Plain words: no dashes in anything a visitor
 * reads. The word "relay" is not used: the lines say what it does.
 */
import { Link } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Pricing as PricingShape } from '@/lib/pricing';
import { subscribePath } from '@/lib/signup-plan';
import { APP_STORE_URL } from '@/components/marketing/landing/features';
import { FREE_PLAN_NAME, PAID_PLAN_NAME } from '@/lib/plan';

export interface Tier {
  id: 'community' | 'free' | 'paid';
  name: string;
  price: string;
  per?: string;
  /** The one thing to know about it, large. */
  headline: string;
  /** What that means, in a sentence. */
  body: string;
  /** Its limits, small. */
  small: string;
}

/** The two plans the cards show. */
export function tiers(p: PricingShape): Tier[] {
  return [
    { id: 'free', name: FREE_PLAN_NAME, price: 'Free',
      headline: 'Works while the app is open.',
      body: 'Control your home from your iPhone or iPad.',
      small: 'Up to 10 accessories. Shows ads.' },
    { id: 'paid', name: PAID_PLAN_NAME, price: p.standard.formatted, per: '/month',
      headline: 'Works all the time. We host it.',
      body: 'Automations, Agent and sharing keep running when the app is closed. On every device.',
      small: 'Unlimited accessories. No ads.' },
  ];
}

/** What a Mac of your own has to do with it: the line under the cards, and what opens from it. */
export const OWN_MAC = 'Have a Mac you can leave on? It can do the hosting, free.';

/**
 * Which plan, from where the visitor stands. Someone choosing knows two
 * things: what they have at home, and what they want Homecast for. Neither is
 * a feature of a plan, so a list of features per plan makes them work the
 * answer out. This gives it: the one thing at home that changes the answer (a
 * Mac that can be left on) across the top, what they want down the side, and
 * the plan where the two meet, with the reason in three or four words.
 */
export const AT_HOME = [
  { id: 'none', head: 'No Mac at home' },
  { id: 'mac', head: 'A Mac you can leave on' },
] as const;
export type AtHome = (typeof AT_HOME)[number]['id'];

export interface Fit {
  /** The plan for this, or none where it cannot be had. */
  plan: Tier['id'] | null;
  why: string;
}

export const WHICH: { want: string; fits: Record<AtHome, Fit> }[] = [
  { want: 'Control your home from your iPhone or iPad',
    fits: { none: { plan: 'free', why: 'While the app is open' }, mac: { plan: 'free', why: 'While the app is open' } } },
  { want: 'Automations, Agent or sharing',
    fits: { none: { plan: 'paid', why: 'We host it' }, mac: { plan: 'free', why: 'Your Mac hosts it' } } },
  { want: 'Android, Windows or the web',
    fits: { none: { plan: 'paid', why: 'We host it' }, mac: { plan: 'free', why: 'Your Mac hosts it' } } },
  { want: 'More than 10 accessories, or no ads',
    fits: { none: { plan: 'paid', why: 'We host it' }, mac: { plan: 'paid', why: 'On your Mac, or we host it' } } },
  { want: 'No account, and nothing in the cloud',
    fits: { none: { plan: null, why: 'Needs a Mac' }, mac: { plan: 'community', why: 'On your Mac, at home' } } },
];

/** The three ways it can be hosted, as the columns of the comparison. */
export const HOSTING = [
  { id: 'app', head: 'Just the app', plan: FREE_PLAN_NAME },
  { id: 'mac', head: 'Your own Mac', plan: FREE_PLAN_NAME },
  { id: 'hosted', head: 'We host it', plan: PAID_PLAN_NAME },
] as const;
export type Hosting = (typeof HOSTING)[number]['id'];

export interface DetailRow {
  label: string;
  /** A tick or a cross for each way of hosting, or a few words. */
  is: Record<Hosting, boolean | string>;
}

/** What works with the app alone, then what needs hosting, then the limits. */
export const DETAILS: { heading: string; rows: DetailRow[] }[] = [
  { heading: 'With the app open', rows: [
    { label: 'Control accessories and scenes', is: { app: true, mac: true, hosted: true } },
    { label: 'At home or away', is: { app: true, mac: true, hosted: true } },
  ] },
  { heading: 'When the app is closed', rows: [
    { label: 'Automations', is: { app: false, mac: true, hosted: true } },
    { label: 'Agent', is: { app: false, mac: true, hosted: true } },
    { label: 'Sharing with other people', is: { app: false, mac: true, hosted: true } },
    { label: 'Android, Windows and web', is: { app: false, mac: true, hosted: true } },
    { label: 'Home Assistant and APIs', is: { app: false, mac: true, hosted: true } },
    { label: 'History', is: { app: false, mac: true, hosted: true } },
  ] },
  { heading: 'Limits', rows: [
    { label: 'Accessories', is: { app: '10', mac: '10', hosted: 'Unlimited' } },
    { label: 'Ads', is: { app: 'Yes', mac: 'Yes', hosted: 'None' } },
  ] },
];

/** The third plan, which is not an account: it is the whole of Homecast on a Mac of your own. */
export const COMMUNITY = {
  name: 'Community',
  line: 'No account at all? It runs entirely on a Mac of your own, on your home network. Free, unlimited and open source.',
};

/**
 * What each plan's button does. Signed out, it starts sign-up with that plan
 * already chosen (checkout follows email verification); signed in, it goes
 * straight to that plan's checkout. Community is an app, not an account.
 */
export function tierAction(id: Tier['id'], signedIn: boolean): { label: string; to?: string; href?: string } {
  switch (id) {
    case 'community': return { label: 'Download for Mac', href: APP_STORE_URL };
    case 'free': return signedIn ? { label: 'Open Homecast', to: '/portal' } : { label: 'Sign up free', to: '/signup' };
    case 'paid': return { label: `Get ${PAID_PLAN_NAME}`, to: signedIn ? subscribePath('standard') : '/signup?plan=cloud' };
  }
}

function Action({ id, signedIn, className }: { id: Tier['id']; signedIn: boolean; className: string }) {
  const action = tierAction(id, signedIn);
  return (
    <Button asChild variant={id === 'free' ? 'outline' : 'default'} className={className}>
      {action.href
        ? <a href={action.href} target="_blank" rel="noopener noreferrer">{action.label}</a>
        : <Link to={action.to!}>{action.label}</Link>}
    </Button>
  );
}

/** One plan. The paid one is in the brand's colour: it is the offer. */
export function Tile({ tier, signedIn = false }: { tier: Tier; signedIn?: boolean }) {
  const paid = tier.id === 'paid';
  const soft = paid ? 'opacity-85' : 'text-muted-foreground';
  return (
    <div data-testid={`plan-${tier.id}`}
      className={`flex flex-col rounded-3xl p-6 sm:p-7 ${paid ? 'bg-primary text-primary-foreground' : 'border border-border/60 bg-slate-50 dark:bg-slate-800/30'}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-base font-semibold">{tier.name}</h3>
        <span>
          <span className="text-2xl font-bold">{tier.price}</span>
          {tier.per && <span className={`text-sm ${soft}`}>{tier.per}</span>}
        </span>
      </div>
      <p className="mt-6 text-2xl font-bold leading-tight sm:text-[26px]">{tier.headline}</p>
      <p className={`mt-3 flex-1 text-[15px] leading-relaxed ${soft}`}>{tier.body}</p>
      <p className={`mt-5 text-xs ${soft}`}>{tier.small}</p>
      <Action id={tier.id} signedIn={signedIn}
        className={paid ? 'mt-4 w-full bg-white text-primary hover:bg-white/90' : 'mt-4 w-full'} />
    </div>
  );
}

function Cell({ value }: { value: boolean | string }) {
  if (value === true) return <Check className="mx-auto h-4 w-4 text-emerald-500" strokeWidth={3} aria-label="Yes" />;
  if (value === false) return <X className="mx-auto h-4 w-4 text-slate-300 dark:text-slate-600" strokeWidth={3} aria-label="No" />;
  return <span className="font-semibold">{value}</span>;
}

const PLAN_NAME: Record<Tier['id'], string> = { free: FREE_PLAN_NAME, paid: PAID_PLAN_NAME, community: 'Community' };
const PLAN_PILL: Record<Tier['id'], string> = {
  free: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
  paid: 'bg-primary text-primary-foreground',
  community: 'bg-zinc-900 text-zinc-100',
};

/** Which plan fits: what you have at home across the top, what you want down the side. */
function Which() {
  return (
    <div className="overflow-hidden rounded-2xl border border-border/60" data-testid="plan-which">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-slate-50 dark:bg-slate-800/30">
            <th scope="col" className="w-[40%] px-3 py-3 text-left text-[11px] font-bold uppercase tracking-wide text-muted-foreground sm:px-4">You want</th>
            {AT_HOME.map((have) => <th key={have.id} scope="col" className="px-2 py-3 text-left text-[13px] font-bold leading-tight sm:px-4 sm:text-[15px]">{have.head}</th>)}
          </tr>
        </thead>
        <tbody>
          {WHICH.map((row) => (
            <tr key={row.want} className="border-t border-border/50">
              <th scope="row" className="px-3 py-3 text-left font-normal sm:px-4">{row.want}</th>
              {AT_HOME.map((have) => {
                const fit = row.fits[have.id];
                return (
                  <td key={have.id} className="px-2 py-3 align-top sm:px-4">
                    {fit.plan && <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${PLAN_PILL[fit.plan]}`}>{PLAN_NAME[fit.plan]}</span>}
                    <span className={`block text-xs text-muted-foreground ${fit.plan ? 'mt-1' : ''}`}>{fit.why}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Everything the two cards leave out. First which plan fits, from what the
 * visitor has at home and what they want; then what works on each way of
 * hosting it, side by side; then Community, which is not an account.
 */
export function Details({ pricing, signedIn = false }: { pricing: PricingShape; signedIn?: boolean }) {
  const paid = tiers(pricing).find((tier) => tier.id === 'paid')!;
  return (
    <div data-testid="plan-details">
      <h4 className="mb-3 px-1 text-base font-semibold">Which plan is for you</h4>
      <Which />
      <p className="mt-3 px-1 text-xs leading-relaxed text-muted-foreground">More than one row fits? {PAID_PLAN_NAME} covers them all.</p>
      <h4 className="mb-3 mt-8 px-1 text-base font-semibold">What works on each</h4>
      <div className="overflow-hidden rounded-2xl border border-border/60" data-testid="plan-compare">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="w-[37%] px-3 py-3 sm:px-4" />
              {HOSTING.map((way) => (
                <th key={way.id} scope="col" className={`px-1.5 py-3 text-center align-top sm:px-3 ${way.id === 'hosted' ? 'bg-primary/5' : ''}`}>
                  <div className="text-[13px] font-bold leading-tight sm:text-[15px]">{way.head}</div>
                  <div className="mt-0.5 text-[11px] font-normal text-muted-foreground sm:text-xs">
                    {way.plan}{way.id === 'hosted' ? `, ${paid.price}${paid.per}` : ', free'}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          {DETAILS.map((group) => (
            <tbody key={group.heading}>
              <tr className="border-t border-border/50 bg-slate-50 dark:bg-slate-800/30">
                <th scope="colgroup" colSpan={4} className="px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-muted-foreground sm:px-4">{group.heading}</th>
              </tr>
              {group.rows.map((row) => (
                <tr key={row.label} className="border-t border-border/50">
                  <th scope="row" className="px-3 py-2.5 text-left font-normal sm:px-4">{row.label}</th>
                  {HOSTING.map((way) => (
                    <td key={way.id} className={`px-1.5 py-2.5 text-center sm:px-3 ${way.id === 'hosted' ? 'bg-primary/5' : ''}`}><Cell value={row.is[way.id]} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="mt-3 px-1 text-xs leading-relaxed text-muted-foreground">
        Your own Mac has to stay switched on at home. It is free on {FREE_PLAN_NAME}, and {PAID_PLAN_NAME} lets you use it too.
      </p>
      <div className="mt-5 flex flex-col gap-4 rounded-2xl bg-zinc-900 p-5 text-zinc-100 sm:flex-row sm:items-center sm:gap-6" data-testid="plan-community">
        <p className="flex-1 text-sm leading-relaxed"><span className="font-semibold">{COMMUNITY.name}.</span> {COMMUNITY.line}</p>
        <Action id="community" signedIn={signedIn} className="w-full flex-none bg-white text-zinc-900 hover:bg-zinc-200 sm:w-44" />
      </div>
    </div>
  );
}
