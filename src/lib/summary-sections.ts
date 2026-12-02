/**
 * What the home summary row shows, per home.
 *
 * Two sets of flags live here — the section contents (Scenes, Actions,
 * Automations, Status) and the individual actions inside the Scenes pill. They
 * share one mechanic, so they share one module: both are stored as *hidden*
 * arrays in `HomeLayoutData.visibility`, which means an absent key reads as
 * "everything shown". A layout blob written before this feature existed has
 * neither key, so every home defaults to the full row with no migration.
 *
 * **`actions` is a content flag, not a pill.** Scenes and Actions used to be
 * two pills; they are now one section called Scenes holding both kinds of card.
 * The id survives as the switch for the shortcut half, which is what lets a
 * home that had already hidden Actions keep exactly the choice it made — and it
 * must stay in SUMMARY_SECTION_ORDER for that to hold, because every write is
 * normalised through that array.
 *
 * **Only `actions` is still switched here.** Apple Home scenes (`scenes`) always
 * show unless hidden one by one, and Status became an app-wide Display setting
 * (`showHomeStatus`). Both ids stay in SUMMARY_SECTION_ORDER so a normalising
 * write does not discard what older builds stored — they are simply not read.
 *
 * This file is a leaf on purpose: `HomeLayoutData` is declared in two places
 * (`hooks/useEntityLayout.ts` and `lib/graphql/types.ts`) and neither may
 * import the other, so the shared unions cannot live in either.
 */

export type SummarySectionId = 'actions' | 'scenes' | 'automations' | 'status';

export type HomeActionId =
  | 'lights'
  | 'blinds'
  | 'locks'
  | 'fans'
  | 'switches'
  | 'climate-off'
  | 'security'
  | 'everything-off';

/**
 * Canonical order for normalising a stored hidden-list. Every id ever used
 * belongs here, including `actions`, which no longer has a pill of its own —
 * `toggleIn` filters writes through this array, so an id missing from it is
 * quietly erased from the blob the next time anything is toggled.
 */
export const SUMMARY_SECTION_ORDER: SummarySectionId[] = ['actions', 'scenes', 'automations', 'status'];

/** Render order in the summary row. Scenes leads — it's the pill that does something. */
export const SUMMARY_PILL_ORDER: SummarySectionId[] = ['scenes', 'automations', 'status'];

/** The two halves of the Scenes section, in the order the settings page lists them. */
export const SCENES_CONTENT_ORDER: SummarySectionId[] = ['actions', 'scenes'];

/** What each pill is called in the summary row. */
export const SUMMARY_PILL_LABEL: Record<SummarySectionId, string> = {
  actions: 'Scenes',   // folded into Scenes; kept total so the map stays exhaustive
  scenes: 'Scenes',
  automations: 'Automations',
  status: 'Status',
};

export const SUMMARY_SECTION_META: Record<SummarySectionId, { label: string; description: string }> = {
  actions: {
    label: 'Homecast scenes',
    description: 'Scenes Homecast builds from this home\'s accessories, such as All lights and Lock up',
  },
  scenes: {
    label: 'Apple Home scenes',
    description: 'Scenes you and Apple Home have set up for this home',
  },
  automations: {
    label: 'Automations',
    description: 'Automations that run on a trigger or schedule',
  },
  status: {
    label: 'Status',
    description: 'Temperature, humidity and sensor readings across the home',
  },
};

/** The subset of HomeLayoutData these helpers read. Keeps this module free of the full type. */
interface VisibilityCarrier {
  visibility?: {
    hiddenSummarySections?: string[];
    hiddenActions?: string[];
    hiddenScenes?: string[];
  };
}

/**
 * Accessories left out of a Homecast scene, per scene.
 *
 * "All lights" means every light — until there is one it should not mean: the
 * fish tank, the lamp on a timer. Stored as the ones left *out*, like every
 * other flag here, so absent means "everything this home has" and a light
 * added tomorrow joins without anyone touching a setting.
 */
export type HomeActionExclusions = Partial<Record<HomeActionId, string[]>>;

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function isAccessoryExcluded(
  exclusions: HomeActionExclusions | undefined,
  id: HomeActionId,
  accessoryId: string,
): boolean {
  return !!exclusions?.[id]?.some(excluded => sameId(excluded, accessoryId));
}

/**
 * Leave one accessory out of a Homecast scene, or put it back.
 *
 * Sorted for the reason `withSceneVisibility` is: two writes of the same set
 * produce the same JSON. Not filtered through the home's accessory list — that
 * list is empty while the relay is offline, and filtering through it would
 * silently re-include everything the moment someone touched a switch then. An
 * id that no longer resolves is harmless; it excludes nothing.
 */
export function withHomeActionExclusion(
  exclusions: HomeActionExclusions | undefined,
  id: HomeActionId,
  accessoryId: string,
  included: boolean,
): HomeActionExclusions {
  const next: HomeActionExclusions = { ...exclusions };
  const kept = (exclusions?.[id] ?? []).filter(excluded => !sameId(excluded, accessoryId));
  if (!included) kept.push(accessoryId);
  if (kept.length > 0) next[id] = kept.sort();
  else delete next[id];
  return next;
}

export function isSummarySectionVisible(
  layout: VisibilityCarrier | null | undefined,
  id: SummarySectionId,
): boolean {
  return !layout?.visibility?.hiddenSummarySections?.includes(id);
}

/**
 * Is the merged Scenes section worth a pill at all?
 *
 * It holds two kinds of card behind two switches, so it only disappears when
 * both are off. Checking just `scenes` would have thrown away the shortcuts of
 * anyone who had hidden the Apple Home half.
 */
export function isScenesSectionVisible(layout: VisibilityCarrier | null | undefined): boolean {
  return isSummarySectionVisible(layout, 'scenes') || isSummarySectionVisible(layout, 'actions');
}

/** One Apple Home scene. Hidden by id, so a rename does not un-hide it. */
export function isSceneVisible(
  layout: VisibilityCarrier | null | undefined,
  sceneId: string,
): boolean {
  return !layout?.visibility?.hiddenScenes?.includes(sceneId);
}

export function isHomeActionVisible(
  layout: VisibilityCarrier | null | undefined,
  id: HomeActionId,
): boolean {
  return !layout?.visibility?.hiddenActions?.includes(id);
}

/**
 * Filtering the result through a canonical order does three jobs at once:
 * dedupes, stabilises ordering so two writes of the same set produce the same
 * JSON, and drops ids from a future or rolled-back build rather than carrying
 * junk forward.
 */
function toggleIn<T extends string>(order: T[], hidden: string[] | undefined, id: T, visible: boolean): T[] {
  const set = new Set(hidden ?? []);
  if (visible) set.delete(id);
  else set.add(id);
  return order.filter(candidate => set.has(candidate));
}

export function withSummarySectionVisibility(
  hidden: string[] | undefined,
  id: SummarySectionId,
  visible: boolean,
): SummarySectionId[] {
  return toggleIn(SUMMARY_SECTION_ORDER, hidden, id, visible);
}

/**
 * Turn the whole Scenes pill on or off — both halves at once.
 *
 * The Edit Layout row has one eye per pill, so it cannot express "scenes but
 * not shortcuts"; that lives in Settings, which writes the two ids separately.
 * Turning the pill back on restores both, since a pill that reappeared still
 * empty would read as broken.
 */
export function withScenesSectionVisibility(
  hidden: string[] | undefined,
  visible: boolean,
): SummarySectionId[] {
  const afterScenes = toggleIn(SUMMARY_SECTION_ORDER, hidden, 'scenes', visible);
  return toggleIn(SUMMARY_SECTION_ORDER, afterScenes, 'actions', visible);
}

/**
 * Unlike the pills, the action order is the catalog's, not this module's — but
 * the catalog imports from here, so passing it in keeps the dependency one-way.
 */
export function withHomeActionVisibility(
  order: HomeActionId[],
  hidden: string[] | undefined,
  id: HomeActionId,
  visible: boolean,
): HomeActionId[] {
  return toggleIn(order, hidden, id, visible);
}

/**
 * Hide or show one Apple Home scene.
 *
 * Deliberately not `toggleIn`. That normalises through a canonical order, which
 * works for the pills and the shortcuts because both are closed unions this
 * build knows in full. A home's scenes are neither — they come from the relay,
 * and the list is empty while it is offline or still answering. Filtering
 * through it would quietly drop every hidden scene the moment someone toggled
 * anything on a home that had not finished loading.
 *
 * Sorted instead, which is all the canonical order was really buying here: two
 * writes of the same set produce the same JSON. The Set drops any duplicate.
 */
export function withSceneVisibility(
  hidden: string[] | undefined,
  sceneId: string,
  visible: boolean,
): string[] {
  const set = new Set(hidden ?? []);
  if (visible) set.delete(sceneId);
  else set.add(sceneId);
  return Array.from(set).sort();
}
