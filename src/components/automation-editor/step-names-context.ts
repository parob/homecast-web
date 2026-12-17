import { createContext, useContext } from 'react';
import type { StepNames } from './step-text';

/**
 * The names a step's sentence is written with: the home's accessories, groups,
 * scenes and virtual accessories.
 *
 * A context because React Flow renders the nodes, not the editor, so there is
 * no prop to hand them through. A saved automation holds ids only; looking the
 * name up at render time keeps a step right after its accessory is renamed.
 */
export const StepNamesContext = createContext<StepNames>({});

export function useStepNames(): StepNames {
  return useContext(StepNamesContext);
}
