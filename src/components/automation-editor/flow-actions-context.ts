import { createContext, useContext } from 'react';

/**
 * Adding a step from the canvas itself: on a connector, or after the last step
 * of a path.
 *
 * The palette down the side used to be the only way to add anything, and it
 * left the new node somewhere on the canvas for you to wire in. These say
 * where the step goes first, so it arrives already connected. A context
 * because React Flow renders nodes and edges, not the editor.
 */
export interface FlowActions {
  /** Put a new step in the middle of this connection. */
  insertOnEdge?: (edgeId: string) => void;
  /** Put a new step after this node, on this output where it has two. */
  appendAfter?: (nodeId: string, handle: string) => void;
}

export const FlowActionsContext = createContext<FlowActions>({});

export function useFlowActions(): FlowActions {
  return useContext(FlowActionsContext);
}
