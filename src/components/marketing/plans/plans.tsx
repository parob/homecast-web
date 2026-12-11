/**
 * What the site sells, said as two things and not three.
 *
 * Homecast only does some of what it does while something is on all the time:
 * automations, Agent, sharing, and every device with no Apple Home access of
 * its own (Android, Windows, a browser) go through a Mac that is on. So the
 * one difference a visitor has to grasp is who hosts that:
 *
 *   Basic      nobody. It works while the app is open, on iPhone and iPad.
 *   Standard   we do. It works all the time.
 *
 * Those are the two cards. Everything else is true and is one step away,
 * behind "More details": a Mac of your own can do the hosting on Basic for
 * free, and Community is the whole of Homecast on that Mac with no account.
 *
 * It has been three cards of four sentences each, a comparison chart, and two
 * relay cards under a "Homecast Cloud" box. Each asked the visitor to
 * understand the whole system before choosing, and Basic had to mean two
 * things at once (with a Mac and without). Seventeen arrangements of the
 * three-plan version were drawn before this one; the fault was in showing
 * three, not in how they were laid out.
 *
 * "Apple Home", "accessory". Plain words: no dashes in anything a visitor
 * reads. The word "relay" is not used: the lines say what it does.
 */
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Pricing as PricingShape } from '@/lib/pricing';
import { subscribePath } from '@/lib/signup-plan';
import { APP_STORE_URL } from '@/components/marketing/landing/features';

export interface Tier {
  id: 'community' | 'basic' | 'standard';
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
    { id: 'basic', name: 'Basic', price: 'Free',
      headline: 'Works while the app is open.',
      body: 'Control your home from your iPhone or iPad.',
      small: 'Up to 10 accessories. Shows ads.' },
    { id: 'standard', name: 'Standard', price: p.standard.formatted, per: '/month',
      headline: 'Works all the time. We host it.',
      body: 'Automations, Agent and sharing keep running when the app is closed. On every device.',
      small: 'Unlimited accessories. No ads.' },
  ];
}

/** What a Mac of your own has to do with it: the line under the cards, and what opens from it. */
export const OWN_MAC = 'Have a Mac you can leave on? It can do the hosting, free.';

/** What has to be hosted somewhere that is always on: what keeps running when the app is closed. */
export const NEEDS_HOSTING = ['Automations', 'Agent', 'Sharing with other people', 'Android, Windows and web', 'Home Assistant and APIs', 'History'];

/** The detail, in words: three short things, each said once. No grid to read across. */
export const DETAIL = {
  hosted: { title: 'What keeps running when the app is closed', after: 'On Standard we host all of it. On Basic none of it runs, unless you host it yourself.' },
  ownMac: { title: 'Host it on your own Mac', body: 'A Mac left switched on at home can do the hosting, free. Everything above then works on Basic, with up to 10 accessories and ads.' },
  community: { title: 'Community', body: 'No account at all. Homecast runs entirely on a Mac of your own, on your home network. Free, unlimited and open source.' },
};

/**
 * What each plan's button does. Signed out, it starts sign-up with that plan
 * already chosen (checkout follows email verification); signed in, it goes
 * straight to that plan's checkout. Community is an app, not an account.
 */
export function tierAction(id: Tier['id'], signedIn: boolean): { label: string; to?: string; href?: string } {
  switch (id) {
    case 'community': return { label: 'Download for Mac', href: APP_STORE_URL };
    case 'basic': return signedIn ? { label: 'Open Homecast', to: '/portal' } : { label: 'Sign up free', to: '/signup' };
    case 'standard': return { label: 'Get Standard', to: signedIn ? subscribePath('standard') : '/signup?plan=standard' };
  }
}

function Action({ id, signedIn, className }: { id: Tier['id']; signedIn: boolean; className: string }) {
  const action = tierAction(id, signedIn);
  return (
    <Button asChild variant={id === 'basic' ? 'outline' : 'default'} className={className}>
      {action.href
        ? <a href={action.href} target="_blank" rel="noopener noreferrer">{action.label}</a>
        : <Link to={action.to!}>{action.label}</Link>}
    </Button>
  );
}

/** One plan. Standard is the one in the brand's colour: it is the offer. */
export function Tile({ tier, signedIn = false }: { tier: Tier; signedIn?: boolean }) {
  const paid = tier.id === 'standard';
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

/**
 * Everything the two cards leave out, in the same plain way they say what they
 * say: what "all the time" covers, that a Mac of your own can do the hosting,
 * and Community. It was a table of ticks with three columns, which put back
 * the very thing the two cards had taken away: a grid to read across before
 * choosing.
 */
export function Details({ signedIn = false }: { signedIn?: boolean }) {
  const card = 'rounded-2xl border border-border/60 bg-slate-50 p-5 sm:p-6 dark:bg-slate-800/30';
  return (
    <div data-testid="plan-details" className="space-y-4">
      <div className={card} data-testid="plan-detail-hosted">
        <h4 className="text-base font-semibold">{DETAIL.hosted.title}</h4>
        <ul className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
          {NEEDS_HOSTING.map((item) => (
            <li key={item} className="flex items-center gap-2.5"><Check className="h-4 w-4 flex-none text-emerald-500" strokeWidth={3} aria-hidden="true" />{item}</li>
          ))}
        </ul>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{DETAIL.hosted.after}</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className={card} data-testid="plan-detail-own-mac">
          <h4 className="text-base font-semibold">{DETAIL.ownMac.title}</h4>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{DETAIL.ownMac.body}</p>
        </div>
        <div className="flex flex-col rounded-2xl bg-zinc-900 p-5 text-zinc-100 sm:p-6" data-testid="plan-community">
          <h4 className="text-base font-semibold">{DETAIL.community.title}</h4>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-zinc-300">{DETAIL.community.body}</p>
          <Action id="community" signedIn={signedIn} className="mt-4 w-full bg-white text-zinc-900 hover:bg-zinc-200" />
        </div>
      </div>
    </div>
  );
}
