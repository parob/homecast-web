/*
 * What every tile program can use. This file is evaluated inside the sealed
 * engine before the program; it is read as text (`?raw`) and never runs in the
 * app.
 *
 * Three things: `html`, which escapes whatever is put into it, so words that
 * came from a home or from outside can never become markup; the house style's
 * ready pieces, each of which hands back HTML; and helpers for the home and
 * for time.
 */
'use strict';
(() => {
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);
  class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
  const safe = (s) => new Safe(s);
  const out = (v) => v == null || v === false || v === true ? '' : Array.isArray(v) ? v.map(out).join('') : v instanceof Safe ? v.s : esc(v);
  const html = (strings, ...values) => safe(strings.reduce((acc, s, i) => acc + out(values[i - 1]) + s));
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // ── the house style's pieces
  const TONES = ['calm', 'active', 'notice', 'alert', 'done', 'night'];
  const tile = ({ title = '', right = '', tone = 'calm', body = '' } = {}) => html`<div class="hc-tile hc-${TONES.includes(tone) ? tone : 'calm'}"><div class="hc-head"><span>${title}</span><span class="hc-right">${right}</span></div><div class="hc-body">${body}</div></div>`;
  // A figure and a few words are the largest things on a tile, so they are sized to what they
  // say: a long reading or a long name is drawn smaller, never off the edge.
  const length = (v) => (v == null ? 0 : String(v instanceof Safe ? v.s.replace(/<[^>]+>/g, '') : v).length);
  const figure = (value, unit = '') => {
    const long = length(value) + length(unit) * 0.45;
    const size = long > 11 ? ' hc-figure-s' : long > 7 ? ' hc-figure-m' : '';
    return html`<div class="hc-figure${size}"><span>${value}</span><span class="hc-unit">${unit}</span></div>`;
  };
  const words = (text) => {
    const long = length(text);
    const size = long > 44 ? ' hc-words-s' : long > 24 ? ' hc-words-m' : '';
    return html`<div class="hc-words${size}">${text}</div>`;
  };
  const line = (text, options = {}) => html`<div class="hc-line${options.quiet ? ' hc-quiet' : ''}">${text}</div>`;
  const MARKS = {
    ok: safe('<svg viewBox="0 0 24 24" style="width: 5em; height: 5em; flex: none"><circle cx="12" cy="12" r="12" fill="#5fe0a0"></circle><path d="M6.5 12.5l3.6 3.6 7.4-8" fill="none" stroke="#0c2a1c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"></path></svg>'),
    warn: safe('<svg viewBox="0 0 24 24" style="width: 5em; height: 5em; flex: none"><circle cx="12" cy="12" r="12" fill="#ffc24a"></circle><path d="M12 6v7.5" fill="none" stroke="#2e2103" stroke-width="2.8" stroke-linecap="round"></path><circle cx="12" cy="17.6" r="1.6" fill="#2e2103"></circle></svg>'),
    dot: safe('<span class="hc-row-dot"></span>'),
  };
  const rows = (items = []) => html`<div class="hc-rows">${items.map((item) => html`<div class="hc-row">${MARKS[item.mark] ?? (item.mark != null && item.mark !== '' ? html`<span class="hc-row-lead">${item.mark}</span>` : '')}<span class="hc-row-name">${item.name ?? ''}</span><span class="hc-row-state${item.tone === 'warn' ? ' hc-warn' : item.tone === 'ok' ? ' hc-ok' : ''}">${item.state ?? ''}</span></div>`)}</div>`;
  const bars = (items = [], options = {}) => {
    const top = Math.max(options.max ?? 0, ...items.map((item) => num(item.value) ?? 0)) || 1;
    // The names share one width, as wide as the longest needs, so the bars start in a line.
    const wide = clamp(Math.max(0, ...items.map((item) => length(item.label))) * 0.56 + 0.4, 3, 8.4).toFixed(1);
    return html`<div class="hc-bars">${items.map((item) => html`<div class="hc-bar"><span class="hc-bar-label" style="width: ${wide}em">${item.label ?? ''}</span><span class="hc-bar-track"><span class="hc-bar-fill" style="width: ${Math.round(clamp((num(item.value) ?? 0) / top, 0, 1) * 100)}%"></span></span><span class="hc-bar-text">${item.text ?? (num(item.value) == null ? '' : item.value)}</span></div>`)}</div>`;
  };
  const columns = (values = [], options = {}) => {
    const top = Math.max(...values.map((v) => num(v) ?? 0)) || 1;
    return html`<div class="hc-columns">${values.map((v, i) => html`<span class="hc-column${i === options.now ? ' hc-column-now' : ''}" style="height: ${Math.max(6, Math.round((num(v) ?? 0) / top * 100))}%"></span>`)}</div>`;
  };
  const ring = (fraction, beside = '') => {
    const around = 2 * Math.PI * 42;
    const part = clamp(num(fraction) ?? 0, 0, 1) * around;
    return html`<div class="hc-side"><svg viewBox="0 0 100 100" style="width: 30em; height: 30em; flex: none"><circle cx="50" cy="50" r="42" fill="none" stroke="#ffffff" stroke-opacity="0.14" stroke-width="9"></circle><circle cx="50" cy="50" r="42" fill="none" stroke="#7db4ff" stroke-width="9" stroke-linecap="round" stroke-dasharray="${part.toFixed(1)} ${around.toFixed(1)}" transform="rotate(-90 50 50)"></circle></svg><div class="hc-stack">${beside}</div></div>`;
  };
  const cells = (items = []) => html`<div class="hc-cells">${items.map((item) => html`<div class="hc-cell"><span class="hc-cell-value">${item.value ?? ''}</span><span class="hc-cell-label">${item.label ?? ''}</span></div>`)}</div>`;
  const dots = (on, of) => html`<div class="hc-dots">${Array.from({ length: clamp(Math.round(num(of) ?? 0), 0, 12) }, (_, i) => html`<span class="hc-dot${i < on ? ' hc-dot-on' : ''}"></span>`)}</div>`;
  // Several faces and an order between them: the first whose `when` holds is the tile. A face
  // with no `when` always holds, so it goes last, as what shows when nothing else does.
  const faces = (list = []) => {
    const face = list.find((entry) => entry && (!('when' in entry) || entry.when)) ?? {};
    return tile(face);
  };
  // A value for each of a few things, as coloured cells: rooms by how warm they are.
  const COOL = [39, 69, 107], WARM = [168, 96, 31];
  const blocks = (items = [], options = {}) => {
    const values = items.map((item) => num(item.value)).filter((v) => v != null);
    const low = options.low ?? Math.min(...values), high = options.high ?? Math.max(...values);
    const shade = (v) => {
      if (num(v) == null) return 'rgba(255, 255, 255, 0.08)';
      const at = high > low ? clamp((v - low) / (high - low), 0, 1) : 0.5;
      return 'rgb(' + COOL.map((c, i) => Math.round(c + (WARM[i] - c) * at)).join(', ') + ')';
    };
    const shown = items.slice(0, 8);
    // Two, three or four to a row, whichever leaves each a name's width: four things are two rows of two.
    const across = shown.length <= 3 ? Math.max(1, shown.length) : shown.length === 4 ? 2 : shown.length <= 6 ? 3 : 4;
    const share = (100 / across - 1.6).toFixed(1);
    return html`<div class="hc-blocks">${shown.map((item) => html`<div class="hc-block" style="flex: 0 0 ${share}%; background: ${shade(item.value)}"><span class="hc-block-name">${item.label ?? ''}</span><span class="hc-block-value">${item.text ?? item.value ?? ''}</span></div>`)}</div>`;
  };
  const side = (...children) => html`<div class="hc-side">${children}</div>`;
  const stack = (...children) => html`<div class="hc-stack">${children}</div>`;

  // ── time, in the time of the place the tile is shown
  let offset = 0;
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const two = (n) => String(n).padStart(2, '0');
  const at = (ms) => {
    const d = new Date(ms + offset * 60000);
    const hour = d.getUTCHours(), minute = d.getUTCMinutes();
    return {
      ms, hour, minute, second: d.getUTCSeconds(), weekday: d.getUTCDay(), day: d.getUTCDate(), month: d.getUTCMonth() + 1, year: d.getUTCFullYear(),
      time: two(hour) + ':' + two(minute),
      date: DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()],
    };
  };
  const clock = (ms) => (num(ms) == null ? '' : at(ms).time);
  const span = (ms) => {
    const minutes = Math.max(0, Math.round(Math.abs(ms) / 60000));
    if (minutes < 60) return minutes + ' min';
    const hours = Math.floor(minutes / 60);
    if (hours < 48) return hours + ' h' + (minutes % 60 ? ' ' + (minutes % 60) + ' min' : '');
    return Math.round(hours / 24) + ' days';
  };
  const round = (v, places = 0) => (num(v) == null ? '' : v.toFixed(places));

  // ── the home, with a few ways to ask it things
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const prepare = (input) => {
    const home = input.home ?? { name: '', rooms: [], accessories: [] };
    home.rooms ??= []; home.accessories ??= [];
    const withAsks = (list) => {
      list.where = (name, value = true) => withAsks(list.filter((a) => a.readings?.[name] === value));
      list.count = (name, value = true) => list.filter((a) => a.readings?.[name] === value).length;
      list.reading = (name) => {
        const values = list.map((a) => num(a.readings?.[name])).filter((v) => v != null);
        return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
      };
      return list;
    };
    for (const accessory of home.accessories) {
      accessory.readings ??= {};
      accessory.changed ??= {};
      accessory.reading = (name) => accessory.readings[name] ?? null;
      // When a state last changed, or null where nobody was watching when it did.
      accessory.since = (name) => num(accessory.changed[name]);
    }
    withAsks(home.accessories);
    for (const room of home.rooms) {
      room.accessories = withAsks(home.accessories.filter((a) => a.roomId === room.id));
      room.reading = (name) => room.accessories.reading(name);
      room.count = (name, value) => room.accessories.count(name, value);
    }
    home.room = (name) => home.rooms.find((r) => r.id === name || same(r.name, name)) ?? null;
    home.accessory = (name) => home.accessories.find((a) => a.id === name || same(a.name, name)) ?? null;
    home.count = (name, value) => home.accessories.count(name, value);
    home.where = (name, value) => home.accessories.where(name, value);
    offset = num(input.now?.offsetMinutes) ?? 0;
    input.home = home;
    input.now = at(num(input.now?.ms) ?? Date.now());
    input.settings ??= {}; input.sources ??= {};
    return input;
  };

  Object.assign(globalThis, { html, esc, tile, faces, figure, words, line, rows, bars, columns, ring, cells, blocks, dots, side, stack, clock, span, round });
  globalThis.__tile = { prepare, text: (v) => (v instanceof Safe ? v.s : v == null ? '' : esc(v)) };
})();
