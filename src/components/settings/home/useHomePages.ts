import { useMemo } from 'react';
import { useAppleHome } from '@/components/apple-home/useAppleHome';
import { homeSettingsPages, type HomePageId } from '@/lib/home-settings-sections';
import { useShareLinks } from '../ShareLinks';
import { sharingLinkCount } from '../sharing-list';

/**
 * The pages one home has, for the menu that lists them and the page that
 * shows one.
 *
 * Both ask here so they cannot disagree: a row in the menu always has a page
 * behind it, and a page asked for that the home does not offer falls back the
 * same way in both. The two server answers are read from the caches the pages
 * themselves fill (`useAppleHome`, `useShareLinks`), so listing a home's pages
 * costs nothing the page would not have asked anyway.
 */
export function useHomePages(
  home: { id: string; name: string } | null | undefined,
  sections: readonly string[],
): HomePageId[] {
  const appleHomeListed = sections.includes('appleHome');
  const { info } = useAppleHome(home?.id, { skip: !home || !appleHomeListed });
  // No home open (another page of Settings is showing): nothing to ask.
  const { groups } = useShareLinks({ skip: !home });
  const hasShareLinks = !!home && sharingLinkCount(groups, home.name) > 0;
  const appleHomeOffered = appleHomeListed && info.available;
  return useMemo(
    () => homeSettingsPages(sections, { appleHomeOffered, hasShareLinks }),
    [sections, appleHomeOffered, hasShareLinks],
  );
}
