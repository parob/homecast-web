import { lazy } from 'react';

import MarketingHeader from '@/components/marketing/MarketingHeader';
import MarketingFooter from '@/components/marketing/MarketingFooter';
import { AppWithAgent, HeroWords, Plans, Questions } from '@/components/marketing/home/parts';

// The signed-in dashboard, /demo and Community releases keep their own routes.
const Showcase = import.meta.env.VITE_INTERACTIVE_HOME
  ? lazy(() => import('@/components/marketing/showcase/Showcase'))
  : null;

export default function Index() {
  if (Showcase) return <Showcase />;
  return (
    <div className="min-h-screen max-w-[100vw] overflow-x-hidden bg-background">
      <MarketingHeader />
      {/* The app gets the width of the window, less a margin: the more room it
          has, the nearer its own size it is shown at. */}
      <div className="mx-auto max-w-[1480px] px-6 pb-12 pt-24 lg:pb-16 lg:pt-28">
        <div className="mb-10"><AppWithAgent /></div>
        <HeroWords />
      </div>
      <Plans />
      <Questions />
      <MarketingFooter />
    </div>
  );
}
