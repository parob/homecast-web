import { describe, it, expect } from 'vitest';
import {
  NEUTRAL_SCENE_STYLE, hasStoredSceneStyle, resolveSceneStyle, withSceneStyle,
} from '../scene-style';

describe('resolveSceneStyle', () => {
  it('falls back when nothing has been picked', () => {
    expect(resolveSceneStyle(undefined, 'S1')).toEqual(NEUTRAL_SCENE_STYLE);
    expect(resolveSceneStyle({}, 'S1', { icon: 'moon', color: 'indigo' })).toEqual({ icon: 'moon', color: 'indigo' });
  });

  it('takes each piece separately, so a colour-only choice keeps the default icon', () => {
    const stored = { S1: { color: 'rose' } };
    expect(resolveSceneStyle(stored, 'S1', { icon: 'lightbulb', color: 'yellow' }))
      .toEqual({ icon: 'lightbulb', color: 'rose' });
  });

  it('matches the scene id whatever its case', () => {
    expect(resolveSceneStyle({ 'abc-1': { icon: 'film' } }, 'ABC-1').icon).toBe('film');
  });

  it('ignores an id this build does not know rather than drawing nothing', () => {
    const stored = { S1: { icon: 'hologram', color: 'ultraviolet' } };
    expect(resolveSceneStyle(stored, 'S1')).toEqual(NEUTRAL_SCENE_STYLE);
  });
});

describe('withSceneStyle', () => {
  it('stores only what differs from the default', () => {
    const fallback = { icon: 'lightbulb', color: 'yellow' } as const;
    expect(withSceneStyle({}, 'S1', { icon: 'lightbulb', color: 'rose' }, fallback)).toEqual({ S1: { color: 'rose' } });
  });

  it('stores nothing when the choice is the default, so the default can still follow the scene', () => {
    const fallback = { icon: 'lightbulb', color: 'yellow' } as const;
    expect(withSceneStyle({ S1: { color: 'rose' } }, 'S1', { ...fallback }, fallback)).toEqual({});
  });

  it('forgets a choice, and leaves other scenes alone', () => {
    const stored = { S1: { icon: 'film' }, S2: { color: 'teal' } };
    expect(withSceneStyle(stored, 's1', undefined)).toEqual({ S2: { color: 'teal' } });
  });

  it('replaces an entry written under a different case instead of adding a twin', () => {
    const next = withSceneStyle({ 'abc-1': { icon: 'film' } }, 'ABC-1', { icon: 'moon', color: 'amber' });
    expect(next).toEqual({ 'ABC-1': { icon: 'moon' } });
  });
});

describe('hasStoredSceneStyle', () => {
  it('is true only when something was picked', () => {
    expect(hasStoredSceneStyle({ S1: { icon: 'film' } }, 's1')).toBe(true);
    expect(hasStoredSceneStyle({ S1: {} }, 'S1')).toBe(false);
    expect(hasStoredSceneStyle(undefined, 'S1')).toBe(false);
  });
});
