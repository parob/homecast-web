/**
 * What the site sells: three plans, each said in the same four lines, so they
 * can be compared by reading across: where you can use it, whether a Mac has
 * to be left on at home, how many accessories, and what sets it apart.
 *
 * The first two lines were "Runs on your own Mac or our cloud relay" and "Works
 * at home and away", which described where Homecast runs and read as the same
 * thing twice. They now say what you can control it from, and what a Mac has
 * to do with it.
 *
 * On an account the Mac is an addition, not a requirement, and the cards say
 * it that way. An iPhone or iPad reaches Apple Home by itself (Local Mode), so
 * that is what Basic starts as. A Mac left on at home is what Agent (an MCP
 * client of the server, like any integration), automations, sharing, the
 * integrations and every device without Apple Home access of its own
 * (Android, Windows, a browser) go through, so Basic offers it as the thing
 * to add, and Standard includes all of it from our cloud. Community is the one
 * place the Mac is the product: it is the server. The word "relay" is not
 * used: the lines say what it does instead.
 *
 * A tile lists nothing the plans share (automations, sharing, the APIs and
 * the rest come with all three), and nothing the server does not actually hold
 * back for a plan.
 */
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { WEB_TRIAL_DAYS, type Pricing as PricingShape } from '@/lib/pricing';
import { isNativePurchaseAvailable } from '@/lib/platform';
import { subscribePath } from '@/lib/signup-plan';
import { APP_STORE_URL } from '@/components/marketing/landing/features';

export interface Tier {
  id: 'community' | 'basic' | 'standard';
  name: string;
  price: string;
  per?: string;
  /** What you control it from, what a Mac has to do with it, how many accessories, and what sets it apart. */
  lines: [controlFrom: string, mac: string, accessories: string, apart: string];
  /** A condition on the plan, said small beneath its lines. */
  footnote?: string;
}

export function tiers(p: PricingShape): Tier[] {
  return [
    { id: 'community', name: 'Community', price: 'Free',
      lines: ['Control your home from any device on your home network', 'Runs on a Mac left on at home, with no account and no cloud', 'Unlimited accessories', 'Open source'] },
    { id: 'basic', name: 'Basic', price: 'Free',
      lines: ['Control your home from iPhone and iPad, at home or away', 'Add a Mac left on at home for Agent, automations, sharing, integrations, and Android, Windows and web access', '10 accessories', 'Ad-supported'] },
    { id: 'standard', name: 'Standard', price: p.standard.formatted, per: '/month',
      lines: ['Control your home from any device, at home or away', 'Agent, automations, sharing and integrations included, with no Mac needed', 'Unlimited accessories', 'No ads. Get 5× the daily Agent allowance of Basic and over 3× the monthly allowance.'],
      footnote: (isNativePurchaseAvailable() ? '' : `Your first subscription starts with ${WEB_TRIAL_DAYS} days free. A card is needed, and is charged when they end unless you cancel. `)
        + 'Going without a Mac needs an Apple TV or HomePod at home, and homes connected this way are subject to fair use. You can use your own Mac instead.' },
  ];
}

/**
 * What each tile's button does. Signed out, it starts sign-up with that plan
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

/** One plan. Community keeps the dark identity it has always had. */
export function Tile({ tier, signedIn = false }: { tier: Tier; signedIn?: boolean }) {
  const dark = tier.id === 'community';
  const action = tierAction(tier.id, signedIn);
  const soft = dark ? 'text-zinc-400' : 'text-muted-foreground';
  return (
    <div className={`flex flex-col rounded-2xl p-5 sm:p-6 ${dark ? 'bg-zinc-900 text-zinc-100' : 'border border-border/60 bg-slate-50 dark:bg-slate-800/30'}`}>
      <h3 className="mb-1 text-base font-semibold">{tier.name}</h3>
      <div className="mb-5 flex items-baseline gap-1">
        <span className="text-3xl font-bold">{tier.price}</span>
        {tier.per && <span className={`text-sm ${soft}`}>{tier.per}</span>}
      </div>
      <ul className="flex-1 space-y-2 text-sm">
        {tier.lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
      {tier.footnote && <p className={`mt-4 text-xs leading-relaxed ${soft}`}>{tier.footnote}</p>}
      <Button asChild variant={dark || tier.id === 'standard' ? 'default' : 'outline'}
        className={dark ? 'mt-5 w-full bg-white text-zinc-900 hover:bg-zinc-200' : 'mt-5 w-full'}>
        {action.href
          ? <a href={action.href} target="_blank" rel="noopener noreferrer">{action.label}</a>
          : <Link to={action.to!}>{action.label}</Link>}
      </Button>
    </div>
  );
}
