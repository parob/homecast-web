/**
 * The website inside the web app.
 *
 * These paths render the marketing site — the landing page, the legal
 * copy, MarketingHeader/MarketingFooter — rather than any part of the product.
 * Two places have to agree on that list: the staging badge, which stays off the
 * public site, and the route table, which collapses them to the dashboard
 * inside the native app (see App.tsx).
 *
 * It is a leaf on purpose — no React, no Apollo, no `window` — so the gate is
 * testable without a DOM.
 *
 * `/delete-account` is deliberately absent. It wears the same chrome, but
 * `resetAndUninstall` is Community-only (AccountSection.tsx, Dashboard.tsx both
 * gate on isCommunity), so for a cloud account this page is the only deletion
 * route the product has — it is what Apple 5.1.1(v) and Google's data-deletion
 * URL point at. It stays reachable everywhere.
 *
 * `/support` is absent for the same reason: it is what the App Store and Play
 * "Support URL" point at, and a link to it from inside an app must land on it.
 *
 * `/features`, `/how-it-works` and `/pricing` are absent too: each only ever
 * redirects (the second was a page until its content moved onto the plans,
 * and the third is the plans page's old address), so none has a page of its
 * own to suppress a badge on or to collapse.
 *
 * The blog is a section rather than a page — /blog and every /blog/<slug> —
 * so it is matched by prefix. A prefix claims the path itself and anything
 * below it, never a sibling that merely starts with the same letters.
 */

export const MARKETING_PATHS: readonly string[] = [
  '/', '/plans', '/terms', '/privacy', '/cookies',
];

export const MARKETING_PREFIXES: readonly string[] = ['/blog'];

/** Is this pathname a page of the website rather than a screen of the app? */
export function isMarketingPath(pathname: string): boolean {
  return MARKETING_PATHS.includes(pathname)
    || MARKETING_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
