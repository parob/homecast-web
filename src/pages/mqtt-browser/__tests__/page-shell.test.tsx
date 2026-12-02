// @vitest-environment jsdom
//
// The page is one frame: topics on the left, and an inspector that always
// shows something — the selected topic, a home, or with neither, this
// browser's session. On a narrow screen there is no pane, so the same three
// things open as a sheet. Driven through `?mock=1`, which needs no broker.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

// config.ts reads localStorage while its module body runs, which is before
// jsdom's copy is reachable from here. Hoisted so it exists first.
const media = vi.hoisted(() => {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  };
  const state = { wide: true };
  // The only query the page itself asks is the `lg` breakpoint; everything
  // else (the widget chrome) is answered "no".
  (globalThis as Record<string, unknown>).matchMedia = (query: string) => ({
    get matches() { return state.wide && query.includes('min-width: 1024px'); },
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  });
  return state;
});
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import MQTTBrowser from '../../MQTTBrowser';
import { resetHomeServing } from '@/server/home-serving';

const client = new ApolloClient({ cache: new InMemoryCache(), link: ApolloLink.empty() });
function show(query = '') {
  return render(
    <ApolloProvider client={client}>
      <MemoryRouter initialEntries={[`/mqtt?mock=1${query}`]}><MQTTBrowser /></MemoryRouter>
    </ApolloProvider>,
  );
}
const one = (selector: string) => document.querySelector(selector) as HTMLElement | null;
const pane = () => screen.getByRole('complementary', { name: 'Inspector' });
const openBeachKitchen = () => {
  fireEvent.click(within(one('[data-mqtt-home="beach-house-1111"]')!).getByRole('button', { expanded: false }));
  fireEvent.click(screen.getByRole('button', { name: 'kitchen-aaaa' }));
};

beforeEach(() => { resetHomeServing(); media.wide = true; });
afterEach(cleanup);

describe('MQTT browser: a wide screen', () => {
  it('shows the session beside the topics when nothing is selected', () => {
    show();
    expect(within(pane()).getByText('Session')).toBeTruthy();
    expect(within(pane()).getByText('mock-client-id')).toBeTruthy();
    // Every home is in it, including the one that publishes nothing.
    expect(within(pane()).getByRole('button', { name: /Lake Cabin/ }).textContent).toContain('MQTT off');
  });

  it('swaps the session for a topic, and back when the topic is closed', () => {
    show();
    openBeachKitchen();
    fireEvent.click(screen.getByRole('button', { name: 'outlet-77b1' }));
    expect(one('[data-mqtt-session]')).toBeNull();
    expect(within(one('[data-mqtt-inspector]')!).getByText('homecast/beach-house-1111/kitchen-aaaa/')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close inspector' }));
    expect(one('[data-mqtt-session]')).toBeTruthy();
  });

  it('opens a home’s details from its status in the tree', () => {
    show();
    fireEvent.click(within(one('[data-mqtt-home="county-hall-2222"]')!).getByRole('button', { name: 'County Hall: Relay offline' }));
    const panel = one('[data-mqtt-home-panel]')!;
    expect(within(panel).getByText('county-hall-2222')).toBeTruthy();
    expect(within(panel).getByText('Relay offline')).toBeTruthy();
  });

  it('lists a publish under the topic it went to, and in the session', () => {
    show();
    openBeachKitchen();
    fireEvent.click(screen.getByRole('button', { name: 'outlet-77b1' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Payload to publish' }), { target: { value: '{"on":true}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(within(one('[data-mqtt-inspector]')!).getByText('Published from here')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publish {"on":true} again' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close inspector' }));
    expect(within(one('[data-mqtt-session]')!).getByText('beach-house-1111/kitchen-aaaa/outlet-77b1/set')).toBeTruthy();
    expect(screen.getByRole('contentinfo').textContent).toContain('1 published');
  });
});

describe('MQTT browser: searching', () => {
  it('counts every topic, and says "n of m" only while a search is narrowing them', () => {
    show();
    expect(screen.getByText('13 under homecast/#')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter topics' }), { target: { value: 'lamp' } });
    expect(screen.getByText('3 of 13 under homecast/#')).toBeTruthy();
  });

  it('opens what it finds — a lamp inside a group is on screen without unfolding anything', () => {
    show();
    expect(screen.queryByRole('button', { name: 'bedroom-bbbb/lamp-77a2' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter topics' }), { target: { value: 'lamp-77a2' } });
    expect(screen.getByRole('button', { name: 'bedroom-bbbb/lamp-77a2' })).toBeTruthy();
    // A home with no match is not a result.
    expect(one('[data-mqtt-home="county-hall-2222"]')).toBeNull();
    // A header found by the search still folds.
    fireEvent.click(screen.getByRole('button', { name: 'Hide members of lights-group' }));
    expect(screen.queryByRole('button', { name: 'bedroom-bbbb/lamp-77a2' })).toBeNull();
  });

  it('puts the tree back as it was when the search is cleared', () => {
    show();
    const search = screen.getByRole('searchbox', { name: 'Filter topics' });
    fireEvent.change(search, { target: { value: 'lamp' } });
    fireEvent.change(search, { target: { value: '' } });
    expect(within(one('[data-mqtt-home="beach-house-1111"]')!).getByRole('button', { expanded: false })).toBeTruthy();
  });
});

describe('MQTT browser: a narrow screen', () => {
  beforeEach(() => { media.wide = false; });

  it('has no pane, and nothing open until something is asked for', () => {
    show();
    expect(screen.queryByRole('complementary', { name: 'Inspector' })).toBeNull();
    expect(one('[data-mqtt-session]')).toBeNull();
  });

  it('opens the session as a sheet from the status bar', () => {
    show();
    fireEvent.click(within(screen.getByRole('contentinfo')).getByRole('button', { name: /13 topics/ }));
    expect(within(screen.getByRole('dialog')).getByText('mock-client-id')).toBeTruthy();
  });

  it('opens a topic as a sheet with one section at a time', () => {
    show();
    openBeachKitchen();
    fireEvent.click(screen.getByRole('button', { name: 'outlet-77b1' }));
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByRole('tab', { name: 'Control' }).getAttribute('aria-selected')).toBe('true');
    expect(within(sheet).queryByRole('textbox', { name: 'Payload to publish' })).toBeNull();
    fireEvent.click(within(sheet).getByRole('tab', { name: 'Payload' }));
    expect(within(sheet).getByRole('textbox', { name: 'Payload to publish' })).toBeTruthy();
  });
});
