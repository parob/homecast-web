// @vitest-environment jsdom
//
// The tree is the page's one navigation: homes are headers in it (they used to
// be a strip of chips above it), and each kind of row has one thing a click on
// it does. A header that toggles must not also select; a status that opens the
// home's details must not also fold the home away under the pointer.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { TreePane, type TreeHome } from '../TreePane';
import { StateSummary } from '../helpers';
import { buildTopicTree, type TopicMessage } from '../topic-tree';

const LAMP = 'homecast/beach-1111/kitchen-aaaa/lamp-a1b2';
const GROUP = 'homecast/beach-1111/kitchen-aaaa/lights-9f00';
const MEMBER = 'homecast/beach-1111/kitchen-aaaa/spot-3c4d';

const msg = (payload: object, updates = 1): TopicMessage => ({ payload: JSON.stringify(payload), timestamp: 0, updates });
const messages: Record<string, TopicMessage> = {
  [LAMP]: msg({ on: true, brightness: 72 }, 14),
  [GROUP]: msg({ on: true }),
  [MEMBER]: msg({ on: false }),
};
const groupMembers = { [GROUP]: ['spot-3c4d'] };
const slugToTopic = new Map(Object.keys(messages).map(t => [t.split('/').pop()!, t]));
const relay = (label: string, dotClass = 'bg-green-500') => ({ label, tone: 'ok', dotClass, pulse: false });
const homes: TreeHome[] = [
  { id: 'BEACH', name: 'Beach House', slug: 'beach-1111', mqttEnabled: true, relay: relay('Online') },
  { id: 'CABIN', name: 'Lake Cabin', slug: 'lake-cabin-3333', mqttEnabled: false, relay: relay('Online') },
];

function show(over: Partial<Parameters<typeof TreePane>[0]> = {}) {
  const topics = Object.entries(messages).filter(([t]) => t !== MEMBER).sort(([a], [b]) => a.localeCompare(b));
  const tree = buildTopicTree(topics, groupMembers, slugToTopic, messages, { groupByHome: true, groupByRoom: true, groupByGroup: true });
  const spies = { onToggleHome: vi.fn(), onToggleRoom: vi.fn(), onToggleGroup: vi.fn(), onSelect: vi.fn(), onSelectHome: vi.fn() };
  render(
    <TreePane
      tree={tree}
      groupByHome
      groupByRoom
      homes={homes}
      openHomes={new Set(['beach-1111'])}
      openRooms={new Set(['beach-1111/kitchen-aaaa'])}
      openGroups={new Set()}
      selectedTopic={null}
      availability={{ [LAMP]: 'online', [MEMBER]: 'offline' }}
      deviceInfo={{}}
      groupMembers={groupMembers}
      getEffectivePayload={(_t, p) => p}
      {...spies}
      {...over}
    />,
  );
  return spies;
}
const homeRow = (slug: string) => document.querySelector(`[data-mqtt-home="${slug}"]`) as HTMLElement;

describe('MQTT tree: homes are headers', () => {
  afterEach(cleanup);

  it('a home with MQTT off has a header that says so and cannot be opened', () => {
    show();
    const row = homeRow('lake-cabin-3333');
    expect(row.textContent).toContain('Lake Cabin');
    expect(within(row).getByRole('button', { name: 'Lake Cabin: MQTT off' })).toBeTruthy();
    // Nothing to expand, so nothing offers to — and its relay is not painted
    // as a live route for a home that publishes nothing.
    expect(row.querySelector('[aria-expanded]')).toBeNull();
    expect(row.querySelector('.bg-green-500')).toBeNull();
  });

  it('the header says what the home holds, counting a group member as an accessory', () => {
    show();
    expect(homeRow('beach-1111').textContent).toContain('1 room · 2 accessories · 1 group');
  });

  it('the status opens the home’s details without folding the home away', () => {
    const spies = show();
    fireEvent.click(screen.getByRole('button', { name: 'Beach House: Online' }));
    expect(spies.onSelectHome).toHaveBeenCalledWith('BEACH');
    expect(spies.onToggleHome).not.toHaveBeenCalled();
  });

  it('the rest of the header folds the home, and selects nothing', () => {
    const spies = show();
    fireEvent.click(within(homeRow('beach-1111')).getByRole('button', { expanded: true }));
    expect(spies.onToggleHome).toHaveBeenCalledTimes(1);
    expect(spies.onToggleHome).toHaveBeenCalledWith('beach-1111');
    expect(spies.onSelectHome).not.toHaveBeenCalled();
  });

  it('a home that has published nothing is left out while a search narrows the list', () => {
    show({ filtering: true });
    expect(homeRow('lake-cabin-3333')).toBeNull();
    expect(homeRow('beach-1111')).toBeTruthy();
  });
});

describe('MQTT tree: one click, one meaning', () => {
  afterEach(cleanup);

  it('a row selects its topic once, from its name or anywhere on it', () => {
    const spies = show();
    const name = screen.getByRole('button', { name: 'lamp-a1b2' });
    fireEvent.click(name);
    expect(spies.onSelect).toHaveBeenCalledTimes(1);
    fireEvent.click(name.closest('[data-mqtt-row]')!);
    expect(spies.onSelect).toHaveBeenCalledTimes(2);
    expect(spies.onSelect).toHaveBeenLastCalledWith(LAMP);
  });

  it('a group’s chevron shows its members without selecting the group', () => {
    const spies = show();
    fireEvent.click(screen.getByRole('button', { name: 'Show members of lights-9f00' }));
    expect(spies.onToggleGroup).toHaveBeenCalledWith(GROUP);
    expect(spies.onSelect).not.toHaveBeenCalled();
  });

  it('marks the selected row for assistive tech, not by colour alone', () => {
    show({ selectedTopic: LAMP });
    expect(screen.getByRole('button', { name: 'lamp-a1b2' }).getAttribute('aria-current')).toBe('true');
  });

  it('shows how many updates a topic has had in its own column', () => {
    show();
    const row = screen.getByRole('button', { name: 'lamp-a1b2' }).closest('[data-mqtt-row]') as HTMLElement;
    expect(row.textContent).toContain('14');
  });

  it('names an offline accessory as offline in words', () => {
    show({ openGroups: new Set([GROUP]) });
    const row = screen.getByRole('button', { name: 'spot-3c4d' }).closest('[data-mqtt-row]') as HTMLElement;
    expect(row.textContent).toContain('offline');
    expect(within(row).getByRole('img', { name: 'Offline' })).toBeTruthy();
  });
});

describe('MQTT state summary', () => {
  afterEach(cleanup);

  it('prints the values a subscriber gets, not a paraphrase of them', () => {
    const { container } = render(<StateSummary payload={JSON.stringify({ on: false, locked: 1, hvac_mode: 'heat', nested: { a: 1 } })} />);
    expect(container.textContent).toBe('on falselocked 1hvac_mode heatnested {"a":1}');
  });

  it('shows a payload that is not a JSON object as the text it is', () => {
    expect(render(<StateSummary payload="online" />).container.textContent).toBe('online');
    cleanup();
    expect(render(<StateSummary payload="{}" />).container.textContent).toBe('');
  });
});
