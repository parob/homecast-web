import { createContext } from 'react';

/** The home whose automation is being edited. */
export const EditorHomeContext = createContext<string | undefined>(undefined);
