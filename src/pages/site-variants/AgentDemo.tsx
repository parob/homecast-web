/**
 * The Agent pane, replicated from the real one — the same idea as the
 * dashboard demos: what the screenshot would show, but pressable.
 *
 * The look is `AgentPanel.tsx` and `AgentHost.tsx` in the cloud UI, class for
 * class: fills with no outlines, one line for a run of things Agent did, the
 * changes as rows of "59% → off" in a single block with a quiet Undo beneath,
 * and an edge only on a card that is waiting for a tap. The wording follows
 * that panel's own copy rules (`model.ts`). When the panel changes, this
 * changes with it — it is a copy, not a design of its own.
 *
 * It reads and writes the demo home the dashboards share, so asking it to
 * make the bedroom ready for sleep changes the bedroom on the dashboard
 * beside it.
 *
 * There is no model here and nothing interprets text. Each request is a fixed
 * script reached by a button — a suggestion on the first screen, then Send on
 * a message the demo has already written into the box. The box takes no
 * typing, because a box that pretended to understand would have to match
 * words, and this product never decides what someone meant that way.
 */
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight, ArrowUp, Blinds, Check, ChevronRight, Fan, FileText, History, Lightbulb, Loader2, Lock, Plus, Sparkles,
  Undo2, X,
} from 'lucide-react';
import { cx } from '@/components/marketing/landing/demos/util';
import { Wallpaper } from '@/components/marketing/landing/demos/scaled';
import type { Home, HomeState } from '@/components/marketing/landing/demos/home-state';

// ── What a conversation is made of ─────────────────────────────────────────

/** Coloured the way the dashboard colours a tile: only while the thing is on. */
type Tone = 'light' | 'fan' | 'plain';
type RowIcon = 'light' | 'fan' | 'blind';

interface ChangeRow {
  icon: RowIcon;
  tone: Tone;
  name: string;
  place: string;
  from: string;
  to: string;
}

type Turn =
  | { id: number; kind: 'user'; text: string }
  | { id: number; kind: 'say'; text: string }
  /** A run of things Agent did, as one line, with whatever they changed beneath it. */
  | { id: number; kind: 'steps'; lines: string[]; changes?: { rows: ChangeRow[]; restore: Partial<HomeState>; undone: boolean } }
  | {
    id: number; kind: 'card';
    /** Risky now (amber), or a plan to look over (the app's blue). */
    tone: 'caution' | 'plain';
    title: string; detail: string; confirm: string; done: string;
    /** Said once it has gone through. */
    after: string; apply: Partial<HomeState>; state: 'pending' | 'confirmed' | 'cancelled';
  };

/** Turns without their ids, as a request describes them. */
type Draft = Turn extends infer T ? (T extends { id: number } ? Omit<T, 'id'> : never) : never;

/**
 * The home the pane talks about. On the public page that is the sandbox the
 * real app in the frame is showing, which can be asked about as a whole.
 */
export interface AgentHome extends Home {
  /** Everything that is on, by name, when the whole household can be asked. */
  whatsOn?: () => string[];
  accessoryCount?: number;
}

interface Request {
  id: string;
  ask: string;
  /** Offered on the first-open screen. The rest are reached from the message box. */
  suggested?: boolean;
  /** The request the box should hold next, when this one leads somewhere. */
  then?: string;
  /** What Agent comes back with, given the home as it is now — and what it changes on the way. */
  run: (home: AgentHome) => Draft[];
}

const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const list = (names: string[]) => (names.length <= 1 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const looked = (home: AgentHome): Draft => ({ kind: 'steps', lines: [`Looked at ${home.accessoryCount ?? 9} accessories`] });

// The first four are the panel's own suggestions, in its order.
const REQUESTS: Request[] = [
  {
    id: 'whats-on',
    ask: "What's on right now?",
    suggested: true,
    run: (home) => {
      const { s } = home;
      let on: string[];
      if (home.whatsOn) {
        on = home.whatsOn();
      } else {
        on = [];
        if (s.lights.on) on.push(`the bedroom lights at ${s.lights.brightness}%`);
        if (s.fan.on) on.push(`the ceiling fan at ${s.fan.speed}%`);
        if (s.kitchenLights) on.push('the counter lights');
        if (s.gardenLights) on.push('the garden lights');
      }
      if (on.length === 0) return [looked(home), { kind: 'say', text: 'Nothing is on.' }];
      const count = on.length === 1 ? 'One thing is on' : `${COUNT_WORDS[on.length] ?? on.length} things are on`;
      return [looked(home), { kind: 'say', text: `${count}: ${list(on)}.` }];
    },
  },
  {
    id: 'unlocked',
    ask: 'Is anything unlocked or left open?',
    suggested: true,
    run: (home) => [looked(home), {
      kind: 'say',
      text: home.s.locked ? 'No. The front door is locked and nothing is open.' : 'The front door is unlocked. Nothing else is open.',
    }],
  },
  {
    id: 'warm',
    ask: 'How warm is it at home?',
    suggested: true,
    run: (home) => [looked(home), { kind: 'say', text: 'Between 20.5° and 22.3°, depending on the room.' }],
  },
  {
    id: 'help-automation',
    ask: 'Help me set up an automation',
    suggested: true,
    then: 'nightly',
    run: () => [{ kind: 'say', text: 'Sure. Tell me what should happen, and when or what should set it off.' }],
  },
  {
    id: 'sleep',
    ask: 'Make the bedroom ready for sleep',
    run: ({ s, patch }) => {
      const restore: Partial<HomeState> = { lights: s.lights, blinds: s.blinds, fan: s.fan };
      patch({ lights: { ...s.lights, on: false }, blinds: 0, fan: { on: true, speed: 25 } });
      return [
        {
          kind: 'steps',
          lines: ['Looked at 5 accessories', 'Changed 3 accessories'],
          changes: {
            restore,
            undone: false,
            rows: [
              { icon: 'light', tone: 'plain', name: 'All Lights', place: 'Bedroom', from: s.lights.on ? `${s.lights.brightness}%` : 'off', to: 'off' },
              { icon: 'blind', tone: 'plain', name: 'Blinds', place: 'Bedroom', from: s.blinds === 0 ? 'closed' : s.blinds === 100 ? 'open' : `${s.blinds}% open`, to: 'closed' },
              { icon: 'fan', tone: 'fan', name: 'Ceiling Fan', place: 'Bedroom', from: s.fan.on ? `${s.fan.speed}%` : 'off', to: '25%' },
            ],
          },
        },
        {
          kind: 'say',
          text: `Bedroom is set: lights off, blinds closed, fan down to 25%.${s.guest ? ' Guest Staying is on, so I left everything outside the room alone.' : ''}`,
        },
      ];
    },
  },
  {
    id: 'unlock',
    ask: 'Unlock the front door for the delivery',
    run: ({ s }) => s.locked
      ? [
        { kind: 'say', text: 'I can do that. Unlocking needs your OK first.' },
        {
          kind: 'card', tone: 'caution', title: 'Unlock Lock?', detail: 'Demo Home · Front Door', confirm: 'Unlock',
          done: 'Unlocked Lock', after: 'The front door is unlocked.', apply: { locked: false }, state: 'pending',
        },
      ]
      : [{ kind: 'say', text: 'The front door is already unlocked.' }],
  },
  {
    id: 'nightly',
    ask: "Every night at 11, check nothing's been left on or open and tell me if it has",
    run: () => [
      { kind: 'say', text: "Here's that as an automation. I run the check myself each night, and you only hear from me if something is on or open." },
      {
        kind: 'card', tone: 'plain', title: 'Create automation “Nightly check”?', detail: 'Demo Home', confirm: 'Create',
        done: 'Created automation “Nightly check”', after: 'Done. It runs at 23:00 every night.', apply: {}, state: 'pending',
      },
    ],
  },
];

// ── The pieces, as the panel draws them ────────────────────────────────────
// Lengths are the panel's own pixels. It is always on the wallpaper here, so
// it is the dark glass, and its ink is white at the panel's opacities.

const T_HERO = 'text-[26px] leading-[1.2]';
const T_TITLE = 'text-[17px] leading-[1.3]';
const T_BODY = 'text-[15px] leading-[1.4]';
const T_CONTROL = 'text-[14.5px] leading-[1.3]';
const T_TILE = 'text-[14px] leading-[1.3]';
const T_SMALL = 'text-[12.5px] leading-[1.45]';
const T_LABEL = 'text-[11.5px] leading-[1.4]';
const MUTED = 'text-white/[0.72]';
const DIM = 'text-white/[0.58]';
// Blocks are a fill and nothing else; only a card waiting on the person gets an edge.
const SURFACE = 'bg-white/[0.07]';
const HAIRLINE = 'border-white/[0.08]';
const BLUE = 'bg-[hsl(217,91%,51%)] text-white';
const AMBER = 'bg-[#f2b63a] text-[#241a00]';
const PILL = `inline-flex h-[44px] flex-1 items-center justify-center gap-[8px] rounded-full px-[18px] font-semibold transition-[filter,background-color] ${T_CONTROL}`;

const ROW_ICONS = { light: Lightbulb, fan: Fan, blind: Blinds } as const;
const ROW_TONES: Record<Tone, string> = { light: 'text-[#e8b923]', fan: 'text-[#35c3d6]', plain: DIM };

function AgentMark() {
  return (
    <span className={cx('flex h-[26px] w-[26px] flex-none items-center justify-center rounded-[9px]', BLUE)}>
      <Sparkles className="h-[15px] w-[15px]" aria-hidden="true" />
    </span>
  );
}

/** A header button. Drawn, as the rest of the app's chrome is in these demos, unless given something to do. */
function IconButton({ icon: Icon, label, onClick }: { icon: typeof Plus; label: string; onClick?: () => void }) {
  const className = 'flex h-[44px] w-[44px] flex-none items-center justify-center rounded-full';
  return onClick
    ? <button type="button" aria-label={label} onClick={onClick} className={cx(className, 'transition-colors hover:bg-white/10')}><Icon className="h-[20px] w-[20px]" aria-hidden="true" /></button>
    : <span aria-hidden="true" className={className}><Icon className="h-[20px] w-[20px]" /></span>;
}

function Dot() {
  return (
    <span className="flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full bg-emerald-500/20 text-[#45d39a]">
      <Check className="h-[11px] w-[11px]" strokeWidth={2.5} aria-hidden="true" />
    </span>
  );
}

/** One line for a run of things Agent did: "Looked at 5 accessories · Changed 3 accessories". */
function StepsLine({ lines }: { lines: string[] }) {
  return (
    <div className={cx('flex items-start gap-[8px]', T_SMALL, MUTED)}>
      <Dot />
      <span className="min-w-0">
        {lines.map((line, index) => (
          <span key={line}>{index > 0 && <span aria-hidden="true"> · </span>}{line}</span>
        ))}
      </span>
    </div>
  );
}

// ── The pane ───────────────────────────────────────────────────────────────

export function AgentPane({ home, className, roomy = false }: {
  home: AgentHome;
  className?: string;
  /** Beside the dashboard there is room to say more in the message box. */
  roomy?: boolean;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [asked, setAsked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const nextId = useRef(1);
  const scroller = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  // The reply is written against the home as it is when the reply lands, not
  // as it was when the button was pressed — the dashboard can change in between.
  const homeRef = useRef(home);
  homeRef.current = home;

  useEffect(() => () => window.clearTimeout(timer.current), []);
  // Keep the newest turn in view. Scrolls the pane only — never the page.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, busy]);

  const withIds = (drafts: Draft[]): Turn[] => drafts.map((d) => ({ ...d, id: nextId.current++ }) as Turn);
  const append = (drafts: Draft[]) => setTurns((t) => [...t, ...withIds(drafts)]);

  const ask = (request: Request) => {
    if (busy) return;
    append([{ kind: 'user', text: request.ask }]);
    setAsked((a) => [...a, request.id]);
    setBusy(true);
    timer.current = window.setTimeout(() => {
      append(request.run(homeRef.current));
      setBusy(false);
    }, 700);
  };

  const startNew = () => {
    window.clearTimeout(timer.current);
    setBusy(false);
    setTurns([]);
    setAsked([]);
  };

  const undo = (turn: Extract<Turn, { kind: 'steps' }>) => {
    if (!turn.changes) return;
    home.patch(turn.changes.restore);
    setTurns((t) => t.map((x) => (x.id === turn.id && x.kind === 'steps' && x.changes ? { ...x, changes: { ...x.changes, undone: true } } : x)));
  };

  const settle = (turn: Extract<Turn, { kind: 'card' }>, state: 'confirmed' | 'cancelled') => {
    if (state === 'confirmed') home.patch(turn.apply);
    setTurns((t) => [
      ...t.map((x) => (x.id === turn.id && x.kind === 'card' ? { ...x, state } : x)),
      ...(state === 'confirmed' ? withIds([{ kind: 'say', text: turn.after }]) : []),
    ]);
  };

  // A card that is waiting for a tap keeps the floor: in the app, saying
  // something else would dismiss it, and the demo should not do that by itself.
  const waiting = turns.some((t) => t.kind === 'card' && t.state === 'pending');
  // The message the box already holds: where the last request leads, or the
  // next thing this demo can do that is not a first-open suggestion.
  const unasked = (r: Request) => !asked.includes(r.id);
  const led = REQUESTS.find((r) => r.id === asked[asked.length - 1])?.then;
  const next = turns.length > 0 && !waiting
    ? REQUESTS.find((r) => r.id === led && unasked(r)) ?? REQUESTS.find((r) => !r.suggested && unasked(r))
    : undefined;
  const canSend = !!next && !busy;
  const left = Math.max(0, 100 - asked.length * 6);

  return (
    <div className={cx('flex min-h-0 flex-col text-left text-white antialiased', T_BODY, className)}>
      <div className="flex items-center gap-[6px] pb-[8px] pl-[18px] pr-[10px] pt-[12px]">
        <h2 className={cx('flex flex-1 items-center gap-[8px] font-semibold', T_TITLE)}><AgentMark />Agent</h2>
        <IconButton icon={Plus} label="New conversation" onClick={startNew} />
        <IconButton icon={History} label="Past conversations and background activity" />
        <IconButton icon={X} label="Close Agent" />
      </div>

      <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-[18px] pb-[12px] pt-[8px] [scrollbar-width:none]">
        {turns.length === 0 ? (
          <div className="flex flex-1 flex-col justify-end gap-[18px]">
            <div className="flex flex-col gap-[8px]">
              <p className={cx('font-bold tracking-[-0.01em]', T_HERO)}>Ask about your home, or tell it what to do.</p>
              <p className={cx(T_TILE, MUTED)}>Agent sees and controls the homes you can. It asks before unlocking, opening or deleting anything.</p>
            </div>
            <div className="flex flex-col gap-[8px]">
              <div className={cx('font-semibold uppercase tracking-[0.06em]', T_LABEL, DIM)}>Try</div>
              {REQUESTS.filter((r) => r.suggested).map((request) => (
                <button key={request.id} type="button" disabled={busy} onClick={() => ask(request)}
                  className={cx('flex min-h-[48px] w-full items-center justify-between gap-[10px] rounded-[16px] px-[14px] py-[10px] text-left transition-colors hover:bg-white/[0.12]', SURFACE, T_CONTROL)}>
                  {request.ask}
                  <ChevronRight className={cx('h-[15px] w-[15px] flex-none', MUTED)} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-[12px]">
            {turns.map((turn, index) => {
              switch (turn.kind) {
                case 'user':
                  // Room above each thing asked: a conversation reads as turns, not as one column of blocks.
                  return <div key={turn.id} className={cx('max-w-[84%] self-end whitespace-pre-wrap rounded-[20px] rounded-br-[6px] px-[14px] py-[10px]', index > 0 && 'mt-[10px]', BLUE)}>{turn.text}</div>;
                case 'say':
                  return <div key={turn.id} className="max-w-[94%] whitespace-pre-wrap">{turn.text}</div>;
                case 'steps': {
                  const changes = turn.changes;
                  return (
                    <div key={turn.id} className="flex flex-col gap-[8px]">
                      <StepsLine lines={turn.lines} />
                      {changes && (
                        <div className={cx('overflow-hidden rounded-[16px]', SURFACE)}>
                          <ul>
                            {changes.rows.map((row, i) => {
                              const Icon = ROW_ICONS[row.icon];
                              return (
                                <li key={row.name} className={cx('flex min-h-[44px] items-center gap-[10px] px-[14px] py-[8px]', i > 0 && 'border-t', HAIRLINE)}>
                                  <Icon className={cx('h-[18px] w-[18px] flex-none', ROW_TONES[row.tone])} aria-hidden="true" />
                                  <span className={cx('min-w-0 truncate font-semibold', T_TILE)}>{row.name}</span>
                                  <span className={cx('min-w-0 flex-1 truncate', T_SMALL, MUTED)}>{row.place}</span>
                                  <span className={cx('ml-auto flex flex-none items-center gap-[6px] whitespace-nowrap', T_SMALL)}>
                                    <span className="sr-only">Was {row.from}, now {row.to}</span>
                                    <span aria-hidden="true" className={MUTED}>{row.from}</span>
                                    <ArrowRight className={cx('h-[12px] w-[12px]', DIM)} aria-hidden="true" />
                                    <span aria-hidden="true" className="font-semibold">{row.to}</span>
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                          <div className={cx('flex min-h-[44px] items-center justify-between gap-[10px] border-t pl-[14px] pr-[4px]', HAIRLINE, T_SMALL, MUTED)}>
                            {changes.undone ? <span>Put back as it was</span> : (
                              <>
                                <span>Puts all {changes.rows.length} back as they were</span>
                                <button type="button" onClick={() => undo(turn)}
                                  className="inline-flex h-[44px] flex-none items-center gap-[6px] rounded-full px-[10px] font-semibold text-white hover:bg-white/10">
                                  <Undo2 className="h-[14px] w-[14px]" aria-hidden="true" />Undo
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                }
                case 'card': {
                  const caution = turn.tone === 'caution';
                  // Once it is over, a card is one more thing that happened: a line, like the rest.
                  if (turn.state !== 'pending') {
                    const confirmed = turn.state === 'confirmed';
                    return (
                      <div key={turn.id} className={cx('flex items-center gap-[8px]', T_SMALL)}>
                        {confirmed ? <Dot /> : (
                          <span className="flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full bg-white/10">
                            <X className={cx('h-[11px] w-[11px]', MUTED)} strokeWidth={2.5} aria-hidden="true" />
                          </span>
                        )}
                        <span className={confirmed ? 'font-semibold' : MUTED}>{confirmed ? turn.done : 'Cancelled. Nothing was changed.'}</span>
                      </div>
                    );
                  }
                  const Icon = caution ? Lock : FileText;
                  return (
                    <div key={turn.id} role="group" aria-label={turn.title}
                      className={cx('flex flex-col gap-[14px] rounded-[20px] border p-[14px]', SURFACE, caution ? 'border-[rgba(242,182,58,0.55)]' : 'border-white/10')}>
                      <div className="flex items-start gap-[12px]">
                        <span className={cx('flex h-[44px] w-[44px] flex-none items-center justify-center rounded-full', caution ? AMBER : BLUE)}>
                          <Icon className="h-[20px] w-[20px]" aria-hidden="true" />
                        </span>
                        <div className="flex min-w-0 flex-col gap-[2px]">
                          <h4 className={cx('font-semibold', T_TITLE)}>{turn.title}</h4>
                          <span className={cx(T_SMALL, MUTED)}>{turn.detail}</span>
                        </div>
                      </div>
                      <div className="flex gap-[10px]">
                        <button type="button" onClick={() => settle(turn, 'cancelled')} className={cx(PILL, 'bg-white/[0.12] hover:bg-white/[0.18]')}>{caution ? 'Cancel' : 'Not now'}</button>
                        <button type="button" onClick={() => settle(turn, 'confirmed')} className={cx(PILL, caution ? `${AMBER} hover:brightness-105` : `${BLUE} hover:brightness-110`)}>{turn.confirm}</button>
                      </div>
                      <span className={cx(T_SMALL, MUTED)}>Nothing happens until you tap {turn.confirm}. This request expires in 5 minutes.</span>
                    </div>
                  );
                }
              }
            })}
            {busy && (
              <div className={cx('flex items-center gap-[8px]', T_SMALL, MUTED)}>
                <Loader2 className="h-[15px] w-[15px] animate-spin" aria-hidden="true" />Working on it
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-[10px] px-[18px] pb-[18px] pt-[8px]">
        <div className="flex min-h-[52px] items-center gap-[8px] rounded-full border border-white/10 bg-white/[0.09] py-[6px] pl-[16px] pr-[6px]">
          <input
            type="text"
            readOnly
            aria-label="Message Agent"
            value={canSend ? next.ask : ''}
            placeholder={roomy ? 'Ask about your home, or tell it what to do' : 'Message Agent'}
            className={cx('min-w-0 flex-1 cursor-default truncate bg-transparent text-white outline-none placeholder:text-white/[0.58]', T_BODY)}
          />
          <button type="button" aria-label="Send" disabled={!canSend} onClick={() => next && ask(next)}
            className={cx('flex h-[40px] w-[40px] flex-none items-center justify-center rounded-full transition-[filter,background-color]', canSend ? `${BLUE} hover:brightness-110` : 'bg-white/[0.12] text-white/[0.58]')}>
            {busy ? <Loader2 className="h-[20px] w-[20px] animate-spin" aria-hidden="true" /> : <ArrowUp className="h-[20px] w-[20px]" aria-hidden="true" />}
          </button>
        </div>
        <div className={cx('flex items-center gap-[10px]', T_LABEL, MUTED)}>
          <span>Today's allowance</span>
          <span role="img" aria-label={`${left} percent of today's allowance left`} className="flex h-[4px] flex-1 overflow-hidden rounded-full bg-white/[0.14]">
            <i className="block h-full bg-white/[0.85] transition-[width] duration-500" style={{ width: `${left}%` }} />
          </span>
          <span>{left}% left</span>
        </div>
      </div>
    </div>
  );
}

/**
 * The host's dark glass (`GLASS_DARK`), without its backdrop blur: the wallpaper
 * here is already a blurred file, and a runtime blur over it stalled Chrome.
 */
const glass = 'border border-white/10 bg-[rgba(14,19,18,0.86)]';

/**
 * The pane in its place: a column of its own beside the app where the window
 * has room, as the sidebar is; on a phone, a sheet from the bottom that stops
 * short of the top so the page behind still shows.
 *
 * One component for both, with the same shape of tree, so switching between
 * them keeps the conversation: it is the same pane in a different frame.
 */
export function AgentFrame({ home, phone = false, className }: { home: AgentHome; phone?: boolean; className?: string }) {
  return (
    <div className={cx('relative', phone && 'overflow-hidden rounded-[36px] border border-border/50 shadow-lg', className)}>
      {phone && <Wallpaper />}
      <section aria-label="Agent"
        className={cx('flex flex-col overflow-hidden', glass, phone ? 'absolute inset-x-0 bottom-0 top-[14px] rounded-t-[28px] border-b-0' : 'h-full rounded-[28px]')}>
        <AgentPane home={home} className="flex-1" roomy={!phone} />
      </section>
    </div>
  );
}
