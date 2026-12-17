import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { StagingSyncLabel } from '@/components/layout/StagingBanner';
import { HomecastMark } from '@/components/HomecastMark';

const DOCS_URL = 'https://docs.homecast.cloud';
const GITHUB_URL = 'https://github.com/parob/homecast';
const quiet = 'inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:text-foreground sm:px-3';

/**
 * The site's header: the name, and three ways on — the docs, the source, and
 * in. It used to carry a row of pages as well (Home, Plans, Blog, Docs). The
 * home page now holds the plans, the name already goes home, and the rest are
 * in the footer, so the row went and Docs moved beside GitHub. With nothing
 * left to collapse there is no menu on a phone either: the same three fit.
 */
const MarketingHeader = () => {
  const { isAuthenticated } = useAuth();
  return (
    <>
      {/* The page runs edge to edge (`viewport-fit=cover`), so inside the apps
          the bar starts underneath the status bar. Support and Delete Account
          are reachable there, and their logo was drawn through the clock. The
          bar grows by the inset — 0 in a browser, where nothing overlaps it —
          and the spacer moves the page down to match, so no page that sits
          below this header has to know the inset exists. */}
      <nav className="fixed top-0 left-0 right-0 z-50 bg-background/80 backdrop-blur-xl safe-area-top safe-area-x" data-testid="marketing-header">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6">
          <Link to="/" className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className="flex h-8 w-8 sm:h-10 sm:w-10 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/80 shadow-lg shadow-primary/25">
              <HomecastMark className="h-4 w-4 sm:h-5 sm:w-5 text-primary-foreground" />
            </div>
            <span className="text-sm sm:text-xl font-bold tracking-tight whitespace-nowrap">Homecast</span>
          </Link>

          <div className="flex items-center gap-0.5 sm:gap-2">
            <StagingSyncLabel />
            <a href={DOCS_URL} className={quiet}>Docs</a>
            <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" aria-label="GitHub" className={quiet}>
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z"/></svg>
              {/* The mark says it on a phone; the word needs the room of a wider bar. */}
              <span className="hidden sm:inline">GitHub</span>
            </a>
            <Button size="sm" className="ml-1 h-8 px-2.5 text-[15px] sm:px-3 sm:text-sm" asChild>
              {isAuthenticated ? <Link to="/portal">Portal</Link> : <Link to="/login">Sign In</Link>}
            </Button>
          </div>
        </div>
      </nav>
      <div aria-hidden="true" data-testid="marketing-header-spacer" style={{ height: 'var(--safe-area-top, 0px)' }} />
    </>
  );
};

export default MarketingHeader;
