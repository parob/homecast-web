import { createContext, useContext } from 'react';

/**
 * Whether Developer Mode is on, for the things that show more with it.
 *
 * A context rather than a prop because the first reader is the tile's
 * right-click menu, and a prop would thread through all thirty widgets to get
 * there. Off by default, so anything rendered outside the dashboard — a share
 * link, the MQTT browser — gets the plain version without being told to.
 */
const DeveloperModeContext = createContext(false);

export const DeveloperModeProvider = DeveloperModeContext.Provider;

export function useDeveloperMode(): boolean {
  return useContext(DeveloperModeContext);
}
