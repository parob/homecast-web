/**
 * The home page.
 *
 * "The app is the site": the real app, with Agent open, running on a demo
 * home, is the whole pitch. Under it there are only the plans and four
 * questions. Nothing on the page is a screenshot or a drawing of the app; see
 * components/marketing/home, and src/demo for the sandbox the app runs on.
 */
import MarketingHeader from '@/components/marketing/MarketingHeader';
import MarketingFooter from '@/components/marketing/MarketingFooter';
import { AppWithAgent, HeroWords, Plans, Questions } from '@/components/marketing/home/parts';

export default function Index() {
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
