import { useMemo } from 'react';
import { useAppleHome } from '@/components/apple-home/useAppleHome';
import { homeSettingsPages, type HomePageId } from '@/lib/home-settings-sections';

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
  hasShareLinks: boolean,
): HomePageId[] {
  const appleHomeListed = sections.includes('appleHome');
  const { info } = useAppleHome(home?.id, { skip: !home || !appleHomeListed });
  const appleHomeOffered = appleHomeListed && info.available;
  return useMemo(
    () => homeSettingsPages(sections, { appleHomeOffered, hasShareLinks }),
    [sections, appleHomeOffered, hasShareLinks],
  );
}
