/**
 * Homecast Agent on the demo home.
 *
 * The demo has no server and no model, so the real Agent panel is handed this
 * in their place (the cloud package's `components/agent/demo.ts` is the shape
 * it expects). It offers a short list of requests and answers each one from
 * the sandbox the app in view is showing: what it reads is the demo home as it
 * stands, and what it changes changes the tiles beside it.
 *
 * Requests are chosen by their id. A person presses a button; nothing they
 * type is read, because on the demo the message box is not there to type in.
 *
 * Answers are written in the server's own message shapes, so the panel draws
 * them exactly as it draws a real conversation, and in the order the server
 * writes them: what Agent did, then what it says.
 */

import { mockHistoryData } from '../history/mock';
import { readyMadeTile } from '@/tile-engine';
import { DEMO_GRAPH_TILE, DEMO_HOME_NAME, demoAddHcAutomation, demoDeleteTile, demoSandbox, demoSaveTile, demoTile } from './backend';
import { HOME_ID } from './fixtures';

type Json = Record<string, unknown>;
type Message = { id: string; seq: number; at: string; kind: string } & Json;
type Emit = (event: Json) => void;

interface Conversation {
  id: string;
  messages: Message[];
  /** The ids of what has been asked, in order. */
  asked: string[];
}

/** One thing a turn shows. `apply` is what it does to the home, done as it is shown. */
type Step =
  | { show: 'activity'; body: Json; apply?: () => void; undo?: () => void }
  | { show: 'say'; text: string }
  | { show: 'card'; action: Json; confirmed: () => Step[] }
  | { show: 'resolved'; actionId: string };

interface Request {
  id: string;
  label: string;
  /** One of the panel's own four first-open suggestions. */
  first?: boolean;
  /** What to offer first after this one. */
  then?: string;
  run: () => Step[];
}

// ── The home, read from the sandbox ──────────────────────────────────────────

// The panel turns a key into a name, so this one reads "Demo Home" on a card.
const HOME_KEY = 'demo_home';
const LOCK = 'acc-fd-lock';
const BLINDS = 'acc-br-blinds';
const THERMOSTAT = 'acc-lr-thermo';
const KITCHEN_SENSOR = 'acc-ki-temp';

const isOn = (value: string | null) => value === 'true' || value === '1';
const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const number = (id: string, type: string) => Number(demoSandbox.get(id, type));

interface Accessory {
  id: string;
  name: string;
  roomName: string;
}

function home(): Accessory[] {
  return demoSandbox.accessories().filter((a) => a.homeId === HOME_ID);
}

/** What the panel's change rows call each kind of accessory. */
function typeOf(id: string): string {
  if (demoSandbox.get(id, 'brightness') !== null) return 'light';
  if (demoSandbox.get(id, 'rotation_speed') !== null) return 'fan';
  if (demoSandbox.get(id, 'target_position') !== null) return 'blind';
  if (demoSandbox.get(id, 'lock_target_state') !== null) return 'lock';
  if (demoSandbox.get(id, 'outlet_in_use') !== null) return 'outlet';
  return 'switch';
}

function subject(accessory: Accessory): Json {
  return { home: HOME_KEY, room: key(accessory.roomName), accessory: key(accessory.name), name: accessory.name };
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const count = (n: number) => WORDS[n] ?? String(n);

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const degrees = (value: number) => `${Math.round(value * 10) / 10}°`;
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** The first thing Agent does on most turns: read the home. */
function looked(): Step {
  return { show: 'activity', body: { tool: 'get_state', ok: true, accessories: home().length } };
}

// These blinds report how far down they are. Agent, like Apple Home, talks in
// how far open, so the two are turned round here and nowhere else.
const blindsOpen = () => 100 - number(BLINDS, 'current_position');
function setBlindsOpen(open: number): void {
  demoSandbox.set(BLINDS, 'target_position', 100 - open);
  demoSandbox.set(BLINDS, 'current_position', 100 - open);
}

const locked = () => isOn(demoSandbox.get(LOCK, 'lock_current_state'));
function setLocked(next: boolean): void {
  demoSandbox.set(LOCK, 'lock_target_state', next ? 1 : 0);
  demoSandbox.set(LOCK, 'lock_current_state', next ? 1 : 0);
}

// ── Tiles ────────────────────────────────────────────────────────────────────
//
// A tile Agent makes is a small program, the same one the New tile sheet's
// ready-made tiles are. Here they are those ready-made programs, so what a
// visitor is shown being made is drawn by the real engine from the demo home.

const NEEDS_TILE = 'demo-tile-needs';
// The graph the demo home starts with. "Change that tile" changes this one.
const GRAPH_TILE = DEMO_GRAPH_TILE;
const READING_TILE = 'demo-tile-reading';

function programTile(id: string, name: string, readyMade: string, source?: string): { id: string; name: string } & Json {
  const ready = readyMadeTile(readyMade);
  return {
    id, name, homeId: HOME_ID, kind: 'program', appleHome: true,
    // Altered from a ready-made tile, it says which; unaltered, it is that tile.
    program: source ? { source, basedOn: readyMade } : { source: ready?.source ?? '', readyMade },
  };
}

/** The ready-made graph of a day, asked for over a week: what "change that tile" comes to. */
function weekOfTemperature(): string {
  return (readyMadeTile('home-temperature')?.source ?? '')
    .replace("span: '24 h'", "span: '7 days'")
    .replace("right: '24 hours'", "right: '7 days'");
}

/** The step that makes or changes a tile, as the server writes it: the tile itself on a card, with Undo. */
function tileStep(tile: { id: string; name: string } & Json, did: 'made' | 'changed'): Step {
  const before = demoTile(tile.id);
  return {
    show: 'activity',
    body: {
      tool: did === 'made' ? 'create_tile' : 'update_tile', ok: true,
      thing: { kind: 'tile', id: tile.id, name: tile.name, did, appleHome: 'shown', homeId: HOME_ID, tile },
      undoCall: { tool: did === 'made' ? 'delete_tile' : 'update_tile' }, undone: false,
    },
    apply: () => demoSaveTile(tile),
    undo: () => (before ? demoSaveTile(before as { id: string; name: string } & Json) : demoDeleteTile(tile.id)),
  };
}

// ── What can be asked ────────────────────────────────────────────────────────

const HOUR = 60 * 60 * 1000;
const NIGHTLY_ID = 'demo-nightly-check';

const REQUESTS: Request[] = [
  {
    id: 'whats-on',
    label: "What's on right now?",
    first: true,
    run: () => {
      const on = home().filter((a) => isOn(demoSandbox.get(a.id, 'power_state')) || isOn(demoSandbox.get(a.id, 'active')));
      if (on.length === 0) return [looked(), { show: 'say', text: 'Nothing is on.' }];
      const things = on.length === 1 ? 'One thing is' : `${count(on.length)} things are`;
      return [looked(), { show: 'say', text: `${things} on: ${list(on.map((a) => a.name))}.` }];
    },
  },
  {
    id: 'unlocked',
    label: 'Is anything unlocked or left open?',
    first: true,
    run: () => [looked(), {
      show: 'say',
      text: locked()
        ? 'No. The front door is locked and nothing is open.'
        : 'Yes. The front door is unlocked. Nothing else is open.',
    }],
  },
  {
    id: 'warm',
    label: 'How warm is it at home?',
    first: true,
    then: 'warm-today',
    run: () => [looked(), {
      show: 'say',
      text: `It is ${degrees(number(THERMOSTAT, 'current_temperature'))} in the living room and `
        + `${degrees(number(KITCHEN_SENSOR, 'current_temperature'))} in the kitchen. `
        + `The thermostat is set to ${degrees(number(THERMOSTAT, 'target_temperature'))}.`,
    }],
  },
  {
    id: 'automation',
    label: 'Help me set up an automation',
    first: true,
    then: 'nightly',
    run: () => [{ show: 'say', text: 'Sure. Tell me what should happen, and when or what should set it off.' }],
  },
  {
    id: 'bedtime',
    label: 'Get the house ready for bed',
    run: () => {
      const lights = home().filter((a) => typeOf(a.id) === 'light' && isOn(demoSandbox.get(a.id, 'power_state')));
      const open = blindsOpen();
      const blinds = home().find((a) => a.id === BLINDS);
      const changes: Json[] = lights.map((light) => ({
        ...subject(light), type: 'light',
        before: { on: true, brightness: number(light.id, 'brightness') }, after: { on: false },
      }));
      if (blinds && open > 0) changes.push({ ...subject(blinds), type: 'blind', before: { target: open }, after: { target: 0 } });
      if (changes.length === 0) return [looked(), { show: 'say', text: 'The lights are already off and the blinds are closed.' }];

      const done = [
        lights.length > 0 ? `turned off ${lights.length === 1 ? 'one light' : `${count(lights.length).toLowerCase()} lights`}` : '',
        blinds && open > 0 ? 'closed the bedroom blinds' : '',
      ].filter(Boolean);
      return [
        looked(),
        {
          show: 'activity',
          body: {
            tool: 'set_state', ok: true, updated: changes.length, failed: 0, changes,
            undoUpdates: changes.map((change) => ({ accessory: change.accessory, ...(change.before as Json) })), undone: false,
          },
          apply: () => {
            for (const light of lights) demoSandbox.set(light.id, 'power_state', false);
            if (open > 0) setBlindsOpen(0);
          },
          undo: () => {
            for (const light of lights) demoSandbox.set(light.id, 'power_state', true);
            if (open > 0) setBlindsOpen(open);
          },
        },
        { show: 'say', text: `Done. I ${list(done)}. The front door was ${locked() ? 'already locked' : 'unlocked, and I left it for you'}.` },
      ];
    },
  },
  {
    id: 'tile-needs',
    label: 'Make a tile that shows what needs my attention',
    then: 'unlock',
    run: () => {
      if (demoTile(NEEDS_TILE)) return [{ show: 'say', text: 'You already have that tile. It is on your home, and it changes as things do.' }];
      return [
        looked(),
        tileStep(programTile(NEEDS_TILE, 'What needs me', 'what-needs-me'), 'made'),
        {
          show: 'say',
          text: `Done. It is on your home and in Apple Home. It shows the most pressing thing, so ${locked() ? 'right now it shows the time. Unlock the front door and it will say so' : 'right now it says the front door is unlocked'}.`,
        },
      ];
    },
  },
  {
    id: 'tile-reading',
    label: "Make a tile of the living room's temperature with its day behind it",
    then: 'tile-week',
    run: () => {
      if (demoTile(READING_TILE)) return [{ show: 'say', text: 'You already have that tile. It is in the living room.' }];
      return [
        looked(),
        { show: 'activity', body: { tool: 'get_history', ok: true } },
        tileStep(programTile(READING_TILE, 'Living Room temperature', 'reading-with-its-day'), 'made'),
        { show: 'say', text: 'Done. The number is what it reads now, and the line behind it is the last 24 hours.' },
      ];
    },
  },
  {
    id: 'tile-week',
    label: 'Change the Home temperature tile to show the last week',
    run: () => {
      const week = programTile(GRAPH_TILE, 'Home temperature', 'home-temperature', weekOfTemperature());
      const existing = demoTile(GRAPH_TILE);
      if (!existing) {
        return [looked(), tileStep(week, 'made'), { show: 'say', text: 'There was no temperature tile yet, so I made one. It graphs the last 7 days.' }];
      }
      if ((existing.program as Json | undefined)?.source === (week.program as Json).source) {
        return [{ show: 'say', text: 'It already shows the last 7 days.' }];
      }
      return [
        { show: 'activity', body: { tool: 'get_tiles', ok: true } },
        tileStep(week, 'changed'),
        { show: 'say', text: 'Done. It now graphs the last 7 days, a day at a time. Undo puts the 24 hours back.' },
      ];
    },
  },
  {
    id: 'unlock',
    label: 'Unlock the front door for a delivery',
    run: () => {
      const lock = home().find((a) => a.id === LOCK);
      if (!lock || !locked()) return [looked(), { show: 'say', text: 'The front door is already unlocked.' }];
      const change: Json = { ...subject(lock), type: 'lock', before: { lock_target: true }, after: { lock_target: false } };
      const actionId = nextId('action');
      return [
        looked(),
        { show: 'say', text: 'I can do that. Unlocking needs your OK first.' },
        {
          show: 'card',
          action: {
            id: actionId, status: 'pending', expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
            kind: 'unlock', tool: 'set_state', tools: ['set_state'], subjects: [subject(lock)],
          },
          confirmed: () => [
            {
              show: 'activity',
              body: {
                tool: 'set_state', ok: true, updated: 1, failed: 0, changes: [change],
                undoUpdates: [{ accessory: change.accessory, lock_target: true }], undone: false,
              },
              apply: () => setLocked(false),
              undo: () => setLocked(true),
            },
            { show: 'resolved', actionId },
            { show: 'say', text: 'The front door is unlocked. Undo locks it again.' },
          ],
        },
      ];
    },
  },
  {
    id: 'warm-today',
    label: 'How has the living room temperature changed today?',
    run: () => {
      const now = Date.now();
      const midnight = new Date(now).setHours(0, 0, 0, 0);
      // Early in the day there is too little of today to draw, so it is the last day instead.
      const today = now - midnight >= 3 * HOUR;
      const from = today ? midnight : now - 24 * HOUR;
      const [series] = mockHistoryData([{ accessoryId: THERMOSTAT, characteristicType: 'current_temperature' }], from, now, 48);
      const points = (series?.points ?? []).map((p) => [p.ts, Math.round(p.avg * 10) / 10] as [number, number]);
      if (points.length < 2) return [looked(), { show: 'say', text: 'There is not enough recorded yet to say.' }];
      const low = points.reduce((a, b) => (b[1] < a[1] ? b : a));
      const high = points.reduce((a, b) => (b[1] > a[1] ? b : a));
      return [
        {
          show: 'activity',
          body: {
            tool: 'get_history', ok: true,
            chart: {
              name: 'Living Room', characteristic: 'current_temperature', unit: '°', points,
              low: { at: low[0], value: low[1] }, high: { at: high[0], value: high[1] },
            },
          },
        },
        {
          show: 'say',
          text: `${today ? 'Today' : 'Over the last day'} it has been between ${degrees(low[1])} and ${degrees(high[1])}. `
            + `It was coolest at ${clock(low[0])} and warmest at ${clock(high[0])}.`,
        },
      ];
    },
  },
  {
    id: 'nightly',
    label: 'Every night at 11, check nothing is left on or open and tell me if it is',
    run: () => {
      const actionId = nextId('action');
      return [
        { show: 'say', text: 'Here is that as an automation. I run the check each night, and you only hear from me if something is on or open.' },
        {
          show: 'card',
          action: {
            id: actionId, status: 'pending', expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
            kind: 'save', tool: 'create_hc_automation', tools: ['create_hc_automation'],
            subjects: [{ home: HOME_KEY, name: 'Nightly check' }],
          },
          confirmed: () => [
            {
              show: 'activity',
              body: { tool: 'create_hc_automation', ok: true },
              apply: () => demoAddHcAutomation({
                id: NIGHTLY_ID,
                name: 'Nightly check',
                enabled: true,
                mode: 'single',
                triggers: [{ type: 'time', id: 'trigger-1', at: '23:00' }],
                conditions: { operator: 'and', conditions: [] },
                actions: [
                  {
                    type: 'agent', id: 'agent-1', access: 'read',
                    prompt: 'Check whether anything has been left on, unlocked or open. Answer in one sentence, or say that all is well.',
                  },
                  { type: 'notify', id: 'notify-1', title: 'Nightly check', message: '{{ nodes[\'agent-1\'].data.text }}' },
                ],
              }),
            },
            { show: 'resolved', actionId },
            { show: 'say', text: 'It runs at 23:00 every night. You can find it under Automations.' },
          ],
        },
      ];
    },
  },
];

// ── Agent's settings ─────────────────────────────────────────────────────────

const preferences: Json = { background: true, suggestions: true, web_search: true, cameras: false };
let homeHasLocation = false;

/**
 * The calls Settings › Agent makes to `/agent/*`, answered from here. They are
 * the server's routes and answers; `path` is what follows `/agent`.
 * `undefined` means this is not one of them.
 */
export function demoAgentRest(method: string, path: string, body: Json): Json | undefined {
  if (path === '/status') return { enabled: true };
  if (path === '/preferences') {
    if (method === 'PUT') Object.assign(preferences, body);
    // A copy, as an answer from a server is: the next change must not reach back into this one.
    return { preferences: { ...preferences } };
  }
  if (path === '/homes') return { homes: [{ key: HOME_KEY, name: DEMO_HOME_NAME, owner: true, hasLocation: homeHasLocation }] };
  if (path.startsWith('/homes/') && path.endsWith('/location')) {
    homeHasLocation = method === 'PUT';
    return { hasLocation: homeHasLocation };
  }
  // Nothing is kept on the demo: no notes, no past conversations, no background runs.
  if (path === '/notes') return { notes: [] };
  if (path.startsWith('/notes/')) return { deleted: 0 };
  if (path === '/conversations') return method === 'DELETE' ? { deleted: 0 } : { conversations: [] };
  if (path === '/background') return { runs: [] };
  if (path === '/suggestions') return { latest: null };
  return undefined;
}

/** How many requests are offered once a conversation is under way. */
const OFFERED = 3;

// ── The conversation ─────────────────────────────────────────────────────────

const conversations = new Map<string, Conversation>();
/** A card that is waiting: what runs if it is confirmed, and the conversation it is in. */
const waiting = new Map<string, { conversation: Conversation; card: Message; confirmed: () => Step[] }>();
/** How to put back each change that can be undone, by the message that reported it. */
const undos = new Map<string, () => void>();
let serial = 0;

function nextId(kind: string): string {
  serial += 1;
  return `demo-${kind}-${serial}`;
}

// A turn is paced so it reads as one: a moment's work, then the reply written
// out. Tests set this to 0.
let pace = 1;
export function setDemoAgentPace(next: number): void {
  pace = next;
}
const pause = (ms: number) => (pace > 0 ? new Promise<void>((done) => { setTimeout(done, ms * pace); }) : Promise.resolve());

function write(conversation: Conversation, kind: string, body: Json, emit: Emit): Message {
  const message: Message = { ...body, id: nextId(kind), seq: 0, at: new Date().toISOString(), kind };
  message.seq = serial;
  conversation.messages.push(message);
  emit({ type: 'message', message });
  return message;
}

async function play(conversation: Conversation, steps: Step[], emit: Emit): Promise<void> {
  for (const step of steps) {
    if (step.show === 'activity') {
      await pause(550);
      step.apply?.();
      const message = write(conversation, 'activity', step.body, emit);
      if (step.undo) undos.set(message.id, step.undo);
    } else if (step.show === 'say') {
      await pause(350);
      for (const word of step.text.match(/\S+\s*/g) ?? []) {
        emit({ type: 'delta', text: word });
        await pause(26);
      }
      write(conversation, 'assistant', { text: step.text }, emit);
    } else if (step.show === 'card') {
      await pause(250);
      const card = write(conversation, 'confirm', { action: step.action }, emit);
      waiting.set(String(step.action.id), { conversation, card, confirmed: step.confirmed });
    } else {
      write(conversation, 'resolved', { actionId: step.actionId, outcome: 'confirmed', ok: true }, emit);
    }
  }
}

function cardWaiting(conversation: Conversation): boolean {
  for (const entry of waiting.values()) {
    const expires = Date.parse(String((entry.card.action as Json).expiresAt));
    if (entry.conversation === conversation && expires > Date.now()) return true;
  }
  return false;
}

function summary(conversation: Conversation) {
  return { id: conversation.id, kind: 'chat', title: null, updatedAt: new Date().toISOString() };
}

export const demoAgent = {
  // `/login` is where an account is made as well as signed in to.
  signUpHref: '/login',

  requests(conversationId: string | null): { id: string; label: string }[] {
    const conversation = conversationId ? conversations.get(conversationId) : undefined;
    const asked = conversation?.asked ?? [];
    const offer = (list: Request[]) => list.map(({ id, label }) => ({ id, label }));
    if (asked.length === 0) return offer(REQUESTS.filter((r) => r.first));
    if (conversation && cardWaiting(conversation)) return [];
    const left = REQUESTS.filter((r) => !asked.includes(r.id));
    const led = REQUESTS.find((r) => r.id === asked[asked.length - 1])?.then;
    // What the last answer leads to, then what shows Agent doing something, then the rest.
    const rank = (r: Request) => (r.id === led ? 0 : r.first ? 2 : 1);
    return offer([...left].sort((a, b) => rank(a) - rank(b)).slice(0, OFFERED));
  },

  async createConversation() {
    const conversation: Conversation = { id: nextId('conversation'), messages: [], asked: [] };
    conversations.set(conversation.id, conversation);
    return summary(conversation);
  },

  async conversation(id: string) {
    const conversation = conversations.get(id);
    if (!conversation) throw new Error('not_found');
    // Copies, as a server's answer is: the panel must see an undone change as a new message.
    return { ...summary(conversation), messages: conversation.messages.map((m) => ({ ...m })), pending: [] };
  },

  async ask(conversationId: string, requestId: string, onEvent: Emit): Promise<void> {
    const conversation = conversations.get(conversationId);
    const request = REQUESTS.find((r) => r.id === requestId);
    if (!conversation || !request) throw new Error('not_found');
    conversation.asked.push(request.id);
    write(conversation, 'user', { text: request.label }, onEvent);
    await play(conversation, request.run(), onEvent);
    onEvent({ type: 'done' });
  },

  async resolve(actionId: string, outcome: 'confirm' | 'cancel', onEvent: Emit): Promise<void> {
    const entry = waiting.get(actionId);
    if (!entry) throw new Error('not_found');
    waiting.delete(actionId);
    const action = entry.card.action as Json;
    if (outcome === 'cancel') {
      entry.card.action = { ...action, status: 'cancelled' };
      write(entry.conversation, 'resolved', { actionId, outcome: 'cancelled' }, onEvent);
    } else {
      entry.card.action = { ...action, status: 'confirmed' };
      await play(entry.conversation, entry.confirmed(), onEvent);
    }
    onEvent({ type: 'done' });
  },

  async undo(conversationId: string, messageId: string, onEvent: Emit): Promise<void> {
    const conversation = conversations.get(conversationId);
    const message = conversation?.messages.find((m) => m.id === messageId);
    const putBack = undos.get(messageId);
    if (!message || !putBack || message.undone) throw new Error('not_found');
    await pause(300);
    undos.delete(messageId);
    putBack();
    message.undone = true;
    onEvent({ type: 'message', message: { ...message } });
    onEvent({ type: 'done' });
  },
};
