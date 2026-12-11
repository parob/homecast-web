# The tile engine

A tile is a small screen with a small program behind it. This folder runs that
program and draws what it returns. It knows nothing about Homecast.

```
draw(program, input, size)  ->  { picture, problems }
check(program)              ->  { manifest, problems }

input = { home, sources, settings, now }   // plain data only
```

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

## Pressing and remembering

A tile has no buttons and keeps nothing between pictures. Where one needs
either, it reads a virtual accessory (a switch, a counter, a mode, a timer)
that is in the home in its own right, as it reads any other accessory. The
test for making one is whether it is worth having without the tile.

## Not built yet

`sources` is in the contract and always empty: fetching for a program is the
host's to do. Only Latin text has a font.
