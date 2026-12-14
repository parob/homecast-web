# The tile engine

A tile is a small screen with a small program behind it. This folder runs that
program and draws what it returns. It knows nothing about Homecast.

```
draw(program, input, size)  ->  { picture, problems }
check(program)              ->  { manifest, problems }

input = { home, history, sources, settings, now }   // plain data only
```

## Appearance

The optional `appearance` object on a tile travels with its source to the
renderer. It is independent of the program's settings and has no effect on
what data the program can request. `appearance.ts` defines the built-in
palettes, artwork and validated overrides. The builder and Agent save Ember
on new tiles unless another style is chosen. Existing tiles without a saved
choice still use their ready-made theme or Daybreak. On the dashboard, Auto
shows a caption for a renamed preset. Custom programs can opt in with
`caption: 'show'` and always keep the tile name in accessible text.

A single `graph` returned as the body of `tile` can show an area, bars or a
dial. The two ready-made reading layouts also support this when the source
still matches the preset. Explicit bounds, bands, zones, multiple series
and custom compositions keep their own graph layout. Use `chart: 'original'`
to keep the program's layout in any theme. The Classic theme defaults to
that layout and the original dark colours.

Changes use the nearest sample within five minutes of an hour ago. Target
ranges are optional and use the reading's units. The room, opened picture
and card use the same rendering path unless the program declares separate
views. Alerts, notices and night mode retain their own backgrounds unless
automatic colours are disabled. The note preset uses the selected theme.

## How a tile is drawn

1. **The program runs sealed** (`runner.ts`). It is JavaScript, run in QuickJS
   compiled to WebAssembly. Inside there is no page, no network and no storage.
   The input goes in as JSON and HTML comes out as a string. Each run gets a
   new engine with a limit on its time and its memory.
2. **It returns HTML** built from the house style's ready pieces (`kit/`), or
   written by hand. `html` escapes everything put into it, so words from a home
   or from outside can never become markup.
3. **The HTML is painted with no browser** (`painter.ts`) by Takumi, also
   WebAssembly. That is why a tile is the same picture on the relay, on a phone
   and in a test. What was laid out is measured, so a tile that does not fit,
   is too small to read, or uses a character no font here draws is reported.

In the app all of this happens in one worker (`engine.worker.ts`, reached
through `browser.ts`), started the first time a tile is drawn. A request that
outlasts its watch ends the worker: a program inside a native call cannot be
interrupted from within.

## What keeps it separate

- Nothing in this folder imports from the rest of the app.
- The rest of the app imports only `@/tile-engine` (`index.ts`), never deeper.
- `__tests__/isolation.test.ts` reads every import in the app and fails if
  either stops being true.
- The renderer's own types change React's for everyone, so the app is checked
  against `vendor/takumi.d.ts` instead (`paths` in `tsconfig.app.json`).

Everything that knows both a Homecast tile and this engine is in `src/tiles`.
A new kind of integration is a new field in `TileInput`, filled in there.

## A program

```js
export const settings = { rooms: { kind: 'number', label: 'Rooms', default: 4 } };

export function draw({ home, settings }) {
  const warm = home.rooms
    .map((room) => ({ name: room.name, temp: room.reading('temperature') }))
    .filter((room) => room.temp != null)
    .sort((a, b) => b.temp - a.temp)
    .slice(0, settings.rooms);
  return tile({ title: 'Warmest rooms', body: bars(warm.map((room) => ({ label: room.name, value: room.temp }))) });
}
```

`kit/prelude.js` is everything a program can call. Beyond the pieces above:
`faces([...])` is several pictures in one tile and an order between them (the
first whose `when` holds), `blocks([...])` is a value for each of a few things
as coloured cells, and `accessory.since(name)` is when a state last changed,
or null where nobody was watching when it did. `presets/` are the
ready-made tiles, each a program like any other.

## History

A program says which stretches of a home's recorded history it wants, and is
handed them as plain data: points of `{ t, v }`, never more than 96 to a line.

```js
export const history = {
  temps: { reading: 'temperature', of: 'home', span: '24 h', as: 'average' },
};

export function draw({ history }) {
  return tile({ title: 'Temperature', body: history.temps.missing ? noHistory(history.temps) : graph(history.temps, { unit: '°' }) });
}
```

- `reading` is a reading by the name a home's accessories give it: `temperature`, `humidity`, `on`.
- `of` is `'home'`, `{ room }` or `{ accessory }`: an id, or the name of one of the program's settings.
- `span` is hours or days, thirty days at most: `'36 h'`, `'7 days'`.
- `as` is `average`, `low`, `high`, `total`, or `each` for a line apiece (at most four).

A home is made of its rooms and a room of its accessories, so an average of
several carries the lowest and the highest of them (`low`, `high`) and how
many there were (`count`). At most four stretches are read from a program
(`check` returns them in `manifest.history`, with the span in hours).

The engine fetches nothing. Its host fills `input.history`, and a program is
always handed one of two things for each stretch it named: the lines, or
`missing: true` with a `reason` and no points (`off`: the home records
nothing; `none`: nothing was recorded; `waiting`: still being read, and there
the next time the tile is drawn; `unavailable`: it could not be read).

`graph` draws one line or up to four, the band between a `low` and a `high`
(a stretch's own unless `band: false`), a `zone` a reading should stay in
(`{ from, to }`, or the pair `[from, to]`), what each line ends on, and the
time under it. A line of one's own is `{ name, points }`. `daybars` draws a value for each day (`days` makes a line into those),
`axis` is the row of words under either, `behind` sets a `faint` graph behind
the rest of a tile, and `noHistory` says quietly why there is nothing to
draw. Lines are told apart by four fixed colours that hold on every ground;
the words about them stay in the tile's own ink.

## Pressing and remembering

A tile has no buttons and keeps nothing between pictures. Where one needs
either, it reads a virtual accessory (a switch, a counter, a mode, a timer)
that is in the home in its own right, as it reads any other accessory. The
test for making one is whether it is worth having without the tile.

The host hands a virtual accessory's state over under plain names: `value`
(a number, a count, a mode, words, or a date as it was written), and for a
timer `timer` (`idle`, `active` or `paused`), `ends` and `finished` (moments,
in milliseconds) and `duration`; for a date that names a moment, `at`.

## Not built yet

Words are drawn in Inter. The letters English uses load with the engine; the
rest of Inter (accented Latin, Vietnamese, Cyrillic, Greek) is in parts that
load the first time a tile has a character from one (`kit/fonts.ts`). What
Inter does not draw (Chinese, Japanese, Korean, Arabic, Hebrew, Thai, emoji)
has no font here, and a tile with it says `cannot_draw`.
