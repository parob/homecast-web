import { createContext } from 'react';

/**
 * How something deep inside the automation editor asks for the editor to
 * close. The editor is a dialog, and Agent's pane belongs to the dashboard
 * underneath it, so anything in here that opens Agent has to get the editor
 * out of the way or its answer arrives where nobody can see it.
 *
 * Null outside an editor (the same panels render in tests and on their own).
 */
export const EditorCloseContext = createContext<(() => void) | null>(null);
