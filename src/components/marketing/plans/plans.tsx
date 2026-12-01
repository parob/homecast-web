/**
 * What the site sells: three plans, each said in the same four lines — what it
 * runs on, where it works, how many accessories, and the one thing that sets
 * it apart — so they can be compared by reading across.
 *
 * A tile lists nothing the plans share (automations, sharing, the APIs and
 * the rest come with all three), and nothing the server does not actually hold
 * back for a plan.
 */
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import type { Pricing as PricingShape } from '@/lib/pricing';
import { subscribePath } from '@/lib/signup-plan';
import { APP_STORE_URL } from '@/components/marketing/landing/features';

export interface Tier {
  id: 'community' | 'basic' | 'standard';
  name: string;
  price: string;
  per?: string;
  /** What it runs on, where it works, how many accessories, and what sets it apart. */
  lines: [runsOn: string, worksWhere: string, accessories: string, apart: string];
  /** A condition on the plan, said small beneath its lines. */
  footnote?: string;
}

export function tiers(p: PricingShape): Tier[] {
  return [
    { id: 'community', name: 'Community', price: 'Free',
      lines: ['Runs on your own Mac', 'Works at home, on your own network', 'Unlimited accessories', 'Open source'] },
    { id: 'basic', name: 'Basic', price: 'Free',
      lines: ['Runs on your own Mac', 'Works at home and away', '10 accessories', 'Ad-supported'] },
    { id: 'standard', name: 'Standard', price: p.standard.formatted, per: '/month',
      lines: ['Runs on your own Mac or our cloud relay', 'Works at home and away', 'Unlimited accessories', 'No ads'],
      footnote: 'The cloud relay needs an Apple TV or HomePod at home. Homes on it are subject to fair use.' },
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
