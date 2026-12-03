import { describe, it, expect } from 'vitest';
import {
  CREATE_OPTION_META,
  CREATE_OPTION_ORDER,
  visibleCreateOptions,
} from '@/lib/create-options';

describe('visibleCreateOptions', () => {
  it('offers everything, in order, to someone who can change the home', () => {
    expect(visibleCreateOptions({ isViewOnly: false })).toEqual([
      'automation',
      'scene',
      'collection',
      'virtual-accessory',
    ]);
  });

  it('offers no room group: a collection holds whole rooms now', () => {
    expect(CREATE_OPTION_ORDER as string[]).not.toContain('room-group');
  });

  it('does not offer a scene to a view-only member', () => {
    const visible = visibleCreateOptions({ isViewOnly: true });
    expect(visible).not.toContain('scene');
    expect(visible).toEqual(['automation', 'collection', 'virtual-accessory']);
  });

  it('has a label and a description for every option', () => {
    for (const id of CREATE_OPTION_ORDER) {
      expect(CREATE_OPTION_META[id].label).toBeTruthy();
      expect(CREATE_OPTION_META[id].description).toBeTruthy();
    }
  });
});
