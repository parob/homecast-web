// The editor's header gives way in order of importance as it runs out of
// room: the last run first, then Delete into ⋯, then words, then History and Test into ⋯, then the
// Homecast label, Save's word, and undo and redo. Close, the name, Outline/Flow,
// ⋯ and Save never go. Which step it takes is measured (useToolbarFit).
import { describe, it, expect } from 'vitest';
import { toolbarAtTier, TOOLBAR_TIERS } from '../toolbar-layout';

describe('toolbarAtTier', () => {
  it('shows everything at the first step', () => {
    expect(Object.values(toolbarAtTier(0)).every(Boolean)).toBe(true);
  });

  it('gives way one thing at a time, in order', () => {
    const order: (keyof ReturnType<typeof toolbarAtTier>)[] = ['status', 'deleteInline', 'labels', 'historyInline', 'testInline', 'engineLabel', 'saveLabel', 'undoInline'];
    order.forEach((key, i) => {
      expect(toolbarAtTier(i)[key]).toBe(true);
      expect(toolbarAtTier(i + 1)[key]).toBe(false);
      // And never comes back further down.
      for (let t = i + 1; t <= TOOLBAR_TIERS; t++) expect(toolbarAtTier(t)[key]).toBe(false);
    });
  });

  it('stays within its steps', () => {
    expect(toolbarAtTier(-3)).toEqual(toolbarAtTier(0));
    expect(toolbarAtTier(99)).toEqual(toolbarAtTier(TOOLBAR_TIERS));
    expect(toolbarAtTier(Number.NaN)).toEqual(toolbarAtTier(0));
  });
});
