import { useEffect, useState } from 'react';
import { useAppTheme } from '@/contexts/ThemeContext';
import { MOUSE_QUERY, type AppTheme } from '@/lib/app-theme';

/** Whether a media query holds, kept up to date. False where there are none. */
export function useMediaMatch(media: string): boolean {
  const [matches, setMatches] = useState(() => typeof window.matchMedia === 'function' && !!window.matchMedia(media)?.matches);
  useEffect(() => {
    const query = window.matchMedia?.(media);
    if (!query) return;
    const update = () => setMatches(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, [media]);
  return matches;
}

/**
 * The Apple Home theme worked with a mouse. The Home app on a Mac keeps one
 * design at every window width (only its side menu gives way, to a tab bar), so
 * a narrow window there is not a phone. index.css asks the same question.
 */
export function useAppleMac(theme?: AppTheme): boolean {
  const inherited = useAppTheme();
  const mouse = useMediaMatch(MOUSE_QUERY);
  return mouse && (theme ?? inherited) === 'apple-home';
}
