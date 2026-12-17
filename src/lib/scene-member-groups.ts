/**
 * A scene's accessories, arranged under the home's accessory groups.
 *
 * All lights listed every light flat, and a home with "Kitchen Lights" and
 * "Bedroom Lamps" groups lost the shape it already has (Rob, 2026-12-04:
 * "group by accessory groups and then individual lights within each"). So a
 * sheet shows each group that holds any of the scene's members, with those
 * members under it, and then the members no group holds.
 *
 * Pure, so the arrangement is tested without a sheet.
 */

export interface MemberGroupRef {
  id: string;
  name: string;
  accessoryIds: string[];
}

export interface GroupedMembers<M> {
  /** Groups holding at least one of the members, by name; each member once. */
  sections: Array<{ group: { id: string; name: string }; members: M[] }>;
  /** Members no group holds, in the order they came in. */
  loose: M[];
}

/**
 * Arrange members under the groups that hold them.
 *
 * A member in two groups is listed once, under the first by name: a light
 * shown twice would read as two lights, and each row is a control. Ids are
 * matched case-insensitively — sources disagree on UUID case (see CLAUDE.md,
 * "Cloud publish/control behavior").
 */
export function groupSceneMembers<M extends { accessoryId: string }>(
  members: M[],
  groups: MemberGroupRef[] | null | undefined,
): GroupedMembers<M> {
  const sorted = [...(groups ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const placed = new Set<string>();
  const sections: GroupedMembers<M>['sections'] = [];

  for (const group of sorted) {
    const ids = new Set(group.accessoryIds.map(id => id.toLowerCase()));
    const inGroup = members.filter(m => {
      const id = m.accessoryId.toLowerCase();
      return ids.has(id) && !placed.has(id);
    });
    if (inGroup.length === 0) continue;
    inGroup.forEach(m => placed.add(m.accessoryId.toLowerCase()));
    sections.push({ group: { id: group.id, name: group.name }, members: inGroup });
  }

  return { sections, loose: members.filter(m => !placed.has(m.accessoryId.toLowerCase())) };
}
