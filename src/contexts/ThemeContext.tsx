import { createContext, useContext } from 'react';
import { DEFAULT_APP_THEME, type AppTheme } from '@/lib/app-theme';

/**
 * The look tiles draw themselves in. The value is a string, so a provider that
 * re-renders does not re-render the tiles under it unless the theme changed.
 *
 * With no provider (a share link, the MQTT browser) it is Homecast's own.
 */
export const ThemeContext = createContext<AppTheme>(DEFAULT_APP_THEME);

export const useAppTheme = () => useContext(ThemeContext);
