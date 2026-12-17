/**
 * The plans: three tiles side by side, and nothing else.
 *
 * It has been a comparison chart, then two relay cards with a "Homecast Cloud"
 * box across them and an "Every plan includes" list beneath. Each layer was
 * there to explain a split the line-up no longer has. A list of what all three
 * plans share cannot help anyone choose between them, so it went too.
 */
import type { Pricing as PricingShape } from '@/lib/pricing';
import { tiers, Tile } from './plans';
import { useAuth } from '@/contexts/AuthContext';

export function PlanSection({ pricing }: { pricing: PricingShape }) {
  const { isAuthenticated } = useAuth();
  return (
    <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 md:grid-cols-3">
      {tiers(pricing).map((tier) => <Tile key={tier.id} tier={tier} signedIn={isAuthenticated} />)}
    </div>
  );
}
