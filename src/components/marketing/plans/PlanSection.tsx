/**
 * The plans: two cards, one line about a Mac of your own, and the rest behind
 * "More details".
 *
 * The home page opens it closed: two things to choose between and nothing
 * else. The Plans page, which someone goes to for the detail, opens it open.
 */
import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Pricing as PricingShape } from '@/lib/pricing';
import { Details, OWN_MAC, Tile, tiers } from './plans';
import { useAuth } from '@/contexts/AuthContext';

export function PlanSection({ pricing, detailsOpen = false }: { pricing: PricingShape; detailsOpen?: boolean }) {
  const { isAuthenticated } = useAuth();
  const [open, setOpen] = useState(detailsOpen);
  const details = useId();
  return (
    <div className="mx-auto max-w-3xl">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {tiers(pricing).map((tier) => <Tile key={tier.id} tier={tier} signedIn={isAuthenticated} />)}
      </div>
      <div className="mt-6 flex flex-col items-center gap-3 text-center">
        <p className="text-sm leading-relaxed text-muted-foreground">{OWN_MAC}</p>
        <button type="button" aria-expanded={open} aria-controls={details} onClick={() => setOpen((was) => !was)} data-testid="plan-details-toggle"
          className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-4 py-1.5 text-sm font-medium hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-slate-800/40">
          {open ? 'Fewer details' : 'More details'}
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      </div>
      <div id={details} hidden={!open} className="mt-6">
        {open && <Details pricing={pricing} signedIn={isAuthenticated} />}
      </div>
    </div>
  );
}
