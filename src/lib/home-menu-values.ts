/**
 * The few words beside a row of a home's menu, where they take any working
 * out. Pure, so the wording can be tested without a server.
 */

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Sharing: "3 people · 2 links".
 *
 * `people` counts everyone with the home, the signed-in person included, and
 * is null when this person is not given the list (only owners and admins
 * are) or it has not arrived. One person is "Only you" rather than
 * "1 person" — and says nothing at all beside a count of links, which is
 * the news on that row.
 */
export function homeMenuSharingValue(people: number | null, links: number): string | null {
  const parts: string[] = [];
  if (people != null && people > 1) parts.push(count(people, 'person', 'people'));
  if (links > 0) parts.push(count(links, 'link', 'links'));
  if (parts.length > 0) return parts.join(' · ');
  return people === 1 ? 'Only you' : null;
}
