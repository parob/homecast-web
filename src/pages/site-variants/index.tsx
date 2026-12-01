/**
 * The redesigned landing page — dev builds only, at /site, until Agent ships.
 *
 * "The app is the site": the dashboard with Agent open is the whole pitch, and
 * under it only the plans and four questions.
 * It was chosen from four arrangements; the other three were deleted. When it
 * goes live it replaces pages/Index.tsx, its parts move beside the other
 * landing components, and this route goes.
 */
import MarketingHeader from '@/components/marketing/MarketingHeader';
import MarketingFooter from '@/components/marketing/MarketingFooter';
import { AppWithAgent, HeroWords, Plans, Questions } from './parts';

export default function Site() {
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
