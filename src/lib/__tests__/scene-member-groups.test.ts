import { describe, it, expect } from 'vitest';
import { groupSceneMembers } from '../scene-member-groups';

const m = (accessoryId: string) => ({ accessoryId });

describe('groupSceneMembers', () => {
  it('puts each member under the group that holds it, groups by name, the rest after', () => {
    const { sections, loose } = groupSceneMembers(
      [m('ceiling'), m('lamp'), m('pendant'), m('garden')],
      [
        { id: 'g-living', name: 'Living Room Lights', accessoryIds: ['lamp', 'ceiling'] },
        { id: 'g-kitchen', name: 'Kitchen Lights', accessoryIds: ['pendant'] },
      ],
    );
    expect(sections.map(s => [s.group.name, s.members.map(x => x.accessoryId)])).toEqual([
      ['Kitchen Lights', ['pendant']],
      // In the members' own order, not the group's.
      ['Living Room Lights', ['ceiling', 'lamp']],
    ]);
    expect(loose.map(x => x.accessoryId)).toEqual(['garden']);
  });

  it('lists a member in two groups once, under the first by name', () => {
    const { sections } = groupSceneMembers(
      [m('lamp')],
      [
        { id: 'b', name: 'Bedroom', accessoryIds: ['lamp'] },
        { id: 'a', name: 'All Lamps', accessoryIds: ['lamp'] },
      ],
    );
    expect(sections.map(s => s.group.name)).toEqual(['All Lamps']);
  });

  it('leaves out a group holding none of the members', () => {
    const { sections, loose } = groupSceneMembers([m('lamp')], [{ id: 'g', name: 'Fans', accessoryIds: ['fan'] }]);
    expect(sections).toEqual([]);
    expect(loose).toHaveLength(1);
  });

  it('matches ids whatever their case', () => {
    const { sections } = groupSceneMembers([m('ABC-1')], [{ id: 'g', name: 'G', accessoryIds: ['abc-1'] }]);
    expect(sections[0].members).toHaveLength(1);
  });

  it('is every member loose when there are no groups', () => {
    expect(groupSceneMembers([m('a'), m('b')], undefined).loose).toHaveLength(2);
  });
});
