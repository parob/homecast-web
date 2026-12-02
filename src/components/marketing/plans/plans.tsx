/**
 * What the site sells: three plans, each said in the same four lines, so they
 * can be compared by reading across: where you can use it, whether a Mac has
 * to be left on at home, how many accessories, and what sets it apart.
 *
 * The first two are the two questions a visitor has, in their words. They were
 * "Runs on your own Mac or our cloud relay" and "Works at home and away",
 * which described where Homecast runs and read as the same thing twice.
 *
 * Community and Basic both involve a Mac left on at home, so the second line
 * says what that Mac is for, which is the difference between them. On
 * Community it is the server: everything runs on it. On Basic an iPhone, iPad
 * or Mac reaches Apple Home by itself (Local Mode), and the Mac left on is
 * what automations, sharing, the integrations and every device without Apple
 * Home access (Android, Windows, a browser) go through. Standard is the same
 * list with our cloud doing it. The word "relay" is not used: the lines say
 * what it does instead.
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
  /** Where you can use it, whether it needs a Mac, how many accessories, and what sets it apart. */
  lines: [usedFrom: string, mac: string, accessories: string, apart: string];
  /** A condition on the plan, said small beneath its lines. */
  footnote?: string;
}

export function tiers(p: PricingShape): Tier[] {
  return [
    { id: 'community', name: 'Community', price: 'Free',
      lines: ['Use it from any device on your home network', 'A Mac left on at home runs everything, with no account and no cloud', 'Unlimited accessories', 'Open source'] },
    { id: 'basic', name: 'Basic', price: 'Free',
      lines: ['Use it from anywhere, at home or away', 'Works by itself on iPhone and iPad. A Mac left on at home adds automations, sharing, integrations, and Android, Windows and web access.', '10 accessories', 'Ad-supported'] },
    { id: 'standard', name: 'Standard', price: p.standard.formatted, per: '/month',
      lines: ['Use it from anywhere, at home or away', 'No Mac needed: our cloud adds all of that for you', 'Unlimited accessories', 'No ads'],
      footnote: 'Connecting without a Mac needs an Apple TV or HomePod at home, and homes connected this way are subject to fair use. You can use your own Mac instead.' },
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
