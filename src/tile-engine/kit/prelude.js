/*
 * What every tile program can use. This file is evaluated inside the sealed
 * engine before the program; it is read as text (`?raw`) and never runs in the
 * app.
 *
 * Three things: `html`, which escapes whatever is put into it, so words that
 * came from a home or from outside can never become markup; the house style's
 * ready pieces, each of which hands back HTML; and helpers for the home, for
 * what it recorded and for time.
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
  const tile = ({ title = '', right = '', tone = 'calm', body = '' } = {}) => {
    // A note always uses notice for decoration. Other notice, night and alert
    // tones describe a state and take priority unless the user opts out.
    if (palette && (!palette.automaticTones || (palette.preset === 'note' && !palette.classic))) tone = 'calm';
    const plot = plots.get(body) ?? builtInPlot;
    const styled = tone === 'calm' ? detailed(plot) : null;
    const sunset = styled && isDaybreak();
    const landscape = styled && usesLandscape();
    const backdrop = sunset ? daybreakSky() : palette?.art?.length && ['calm','active','done'].includes(tone)
      ? html`<svg viewBox="0 0 960 540" preserveAspectRatio="none" style="position:absolute;left:0;top:0;width:100%;height:100%">${palette.art.map(({ d, color, opacity, stroke }) => stroke
        ? html`<path d="${d}" fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="${stroke}" stroke-linecap="round"></path>`
        : html`<path d="${d}" fill="${color}" fill-opacity="${opacity}"></path>`)}</svg>` : '';
    const hours = styled && (plot.to - plot.from) / 3600000;
    const duration = hours && Number.isInteger(hours) && hours <= 48 ? 'Last ' + hours + (hours === 1 ? ' hour' : ' hours') : '';
    return html`<div class="hc-tile hc-${TONES.includes(tone) ? tone : 'calm'}${landscape ? ' hc-landscape' : ''}">${backdrop}<div class="hc-head"><span class="hc-title">${styled && averageCaption ? averageCaption : title}</span><span class="hc-right">${right === '' ? duration : right}</span></div><div class="hc-body">${styled ?? body}</div></div>`;
  };
  // A figure and a few words are the largest things on a tile, so they are sized to what they
  // say: a long reading or a long name is drawn smaller, never off the edge.
  const length = (v) => (v == null ? 0 : String(v instanceof Safe ? v.s.replace(/<[^>]+>/g, '') : v).length);
  const figure = (value, unit = '') => {
    if (palette?.preset === 'reading-with-its-day' && unit && Number.isFinite(Number(value))) { liveValue = Number(value); liveUnit = unit; }
    // A sign that belongs to the number (21.4°, 48%) is drawn with it, at its size: as a small
    // unit beside it, a degree sign is a speck.
    if (length(unit) === 1 && /[°%′″]/.test(String(unit))) return figure(String(value ?? '') + unit);
    const long = length(value) + length(unit) * 0.45;
    const size = long > 11 ? ' hc-figure-s' : long > 7 ? ' hc-figure-m' : '';
    return html`<div class="hc-figure${size}"><span>${value}</span><span class="hc-unit">${unit}</span></div>`;
  };
  const words = (text) => {
    const long = length(text);
    const size = long > 44 ? ' hc-words-s' : long > 24 ? ' hc-words-m' : '';
    return html`<div class="hc-words${size}">${text}</div>`;
  };
  // `spare` marks a line a small card may leave out, so the rest can be read.
  const line = (text, options = {}) => {
    if (palette?.preset === 'home-temperature') averageCaption = text;
    return html`<div class="hc-line${options.quiet ? ' hc-quiet' : ''}${options.spare ? ' hc-spare' : ''}">${text}</div>`;
  };
  const MARKS = {
    ok: safe('<svg viewBox="0 0 24 24" style="width: 5em; height: 5em; flex: none"><circle cx="12" cy="12" r="12" fill="#5fe0a0"></circle><path d="M6.5 12.5l3.6 3.6 7.4-8" fill="none" stroke="#0c2a1c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"></path></svg>'),
    warn: safe('<svg viewBox="0 0 24 24" style="width: 5em; height: 5em; flex: none"><circle cx="12" cy="12" r="12" fill="#ffc24a"></circle><path d="M12 6v7.5" fill="none" stroke="#2e2103" stroke-width="2.8" stroke-linecap="round"></path><circle cx="12" cy="17.6" r="1.6" fill="#2e2103"></circle></svg>'),
    dot: safe('<span class="hc-row-dot"></span>'),
  };
  const rows = (items = []) => html`<div class="hc-rows">${items.map((item) => html`<div class="hc-row">${MARKS[item.mark] ?? (item.mark != null && item.mark !== '' ? html`<span class="hc-row-lead">${item.mark}</span>` : '')}<span class="hc-row-name">${item.name ?? ''}</span><span class="hc-row-state${item.tone === 'warn' ? ' hc-warn' : item.tone === 'ok' ? ' hc-ok' : ''}">${item.state ?? ''}</span></div>`)}</div>`;
  const bars = (items = [], options = {}) => {
    const top = Math.max(options.max ?? 0, ...items.map((item) => num(item.value) ?? 0)) || 1;
    // The names share one width, as wide as the longest needs, so the bars start in a line. A real
    // home's names are long ("Bedroom 2 Ensuite Heating"): they get up to half the tile, and give
    // way to the bar only where the tile is narrow.
    const wide = clamp(Math.max(0, ...items.map((item) => length(item.label))) * 0.56 + 0.4, 3, 12).toFixed(1);
    return html`<div class="hc-bars">${items.map((item) => html`<div class="hc-bar"><span class="hc-bar-label" style="width: ${wide}em">${item.label ?? ''}</span><span class="hc-bar-track"><span class="hc-bar-fill" style="width: ${Math.round(clamp((num(item.value) ?? 0) / top, 0, 1) * 100)}%"></span></span><span class="hc-bar-text">${item.text ?? (num(item.value) == null ? '' : item.value)}</span></div>`)}</div>`;
  };
  const columns = (values = [], options = {}) => {
    const top = Math.max(...values.map((v) => num(v) ?? 0)) || 1;
    return html`<div class="hc-columns">${values.map((v, i) => html`<span class="hc-column${i === options.now ? ' hc-column-now' : ''}" style="height: ${Math.max(6, Math.round((num(v) ?? 0) / top * 100))}%"></span>`)}</div>`;
  };
  const ring = (fraction, beside = '') => {
    const around = 2 * Math.PI * 42;
    const part = clamp(num(fraction) ?? 0, 0, 1) * around;
    return html`<div class="hc-side"><svg viewBox="0 0 100 100" style="width: 30em; height: 30em; flex: none"><circle cx="50" cy="50" r="42" fill="none" stroke="${INK}" stroke-opacity="0.14" stroke-width="9"></circle><circle cx="50" cy="50" r="42" fill="none" stroke="${palette?.accent ?? '#7db4ff'}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${part.toFixed(1)} ${around.toFixed(1)}" transform="rotate(-90 50 50)"></circle></svg><div class="hc-stack">${beside}</div></div>`;
  };
  const cells = (items = []) => {
    if (palette?.preset === 'home-temperature' && items.length === 1) liveValue = num(parseFloat(items[0].value));
    return html`<div class="hc-cells">${items.map((item) => html`<div class="hc-cell"><span class="hc-cell-value">${item.value ?? ''}</span><span class="hc-cell-label">${item.label ?? ''}</span></div>`)}</div>`;
  };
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
  // Something drawn faintly, with the rest of the tile in front of it.
  const behind = (back, ...front) => html`<div class="hc-behind"><div class="hc-behind-back">${back}</div>${front}</div>`;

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

  // ── graphs of what a home recorded
  // Lines are told apart by colour, in this order and never another. Words about them stay in the tile's own ink.
  const LINES = ['#338ced', '#e76624', '#00a888', '#d28e05'];
  let INK = '#ffffff';
  /** The height of a line of the small words a graph carries, in em. */
  const SMALL = 4.4;
  let nowMs = 0;
  const pointsOf = (list) => (Array.isArray(list) ? list.filter((p) => p && num(p.t) != null && num(p.v) != null) : []);
  // What is to be drawn, as lines: a list of points, a list of lines, or a stretch of history as it was handed over.
  const linesOf = (what) => {
    if (Array.isArray(what)) {
      const first = what[0];
      return first && (Array.isArray(first) || Array.isArray(first.points)) ? what.map((one) => (Array.isArray(one) ? { points: one } : one)) : [{ points: what }];
    }
    if (what && typeof what === 'object') return Array.isArray(what.each) && what.each.length ? what.each : [{ points: what.points, name: what.name }];
    return [];
  };
  // Words under a graph. Spread from end to end, or with `between`, each in the middle of its share of the width.
  const axis = (labels = [], options = {}) => html`<div class="hc-axis">${labels.map((one) => {
    const item = one && typeof one === 'object' ? one : { label: one };
    return options.between ? html`<span class="hc-axis-cell" style="flex: ${Math.max(0.01, num(item.share) ?? 1).toFixed(3)} 1 0">${item.label ?? ''}</span>` : html`<span>${item.label ?? ''}</span>`;
  })}</div>`;
  const timeAxis = (from, to, now = true) => {
    const hours = (to - from) / 3600000;
    // A graph that runs up to this moment ends on "Now", or on the time itself where that is asked for (`now: false`).
    const ends = now !== false && Math.abs(nowMs - to) <= Math.max(20 * 60000, (to - from) / 40) ? 'Now' : null;
    const spread = (say) => axis([0, 1, 2, 3].map((i) => (i === 3 && ends) || say(from + (to - from) * i / 3)));
    if (hours <= 48) return spread(clock);
    if (hours > 10 * 24) return spread((ms) => at(ms).day + ' ' + MONTHS[at(ms).month - 1].slice(0, 3));
    // A day at a time: each day is as wide as the part of it that is in the stretch.
    const cells = [];
    for (let start = from; start < to;) {
      const into = (((start + offset * 60000) % 86400000) + 86400000) % 86400000;
      const end = Math.min(to, start + 86400000 - into);
      const share = (end - start) / 86400000;
      cells.push({ share, label: share >= 0.6 ? DAYS[at(start).weekday].slice(0, hours <= 5 * 24 ? 3 : 1) : '' });
      start = end;
    }
    return axis(cells, { between: true });
  };
  // Only a graph on its own, or the matching built-in reading composition,
  // can change layout. Preserve arbitrary code, multiple series and empty states.
  const plots = new WeakMap();
  const temperatures = new WeakSet();
  let palette, liveValue, liveUnit, builtInPlot, averageCaption;
  const isDaybreak = () => palette.theme === 'daybreak' && palette.background === 'art' && palette.artwork === 'sunrise' && palette.chart === 'area';
  const usesLandscape = () => isDaybreak() || (palette.theme === 'ember' && palette.chart === 'area');
  // The sky covers the frame. The measured ridge below it follows the width
  // available to the words so the whole line survives Apple Home's crop.
  const daybreakSky = () => html`<svg viewBox="0 0 960 540" preserveAspectRatio="none" style="position:absolute;left:0;top:0;width:100%;height:100%">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${palette.start}"/><stop offset="0.65" stop-color="${palette.end}"/></linearGradient>
      <radialGradient id="glow"><stop stop-color="#fff7c1"/><stop offset="1" stop-color="#fff7c1" stop-opacity="0"/></radialGradient>
      <radialGradient id="haze"><stop stop-color="#fce4d5"/><stop offset="1" stop-color="#fce4d5" stop-opacity="0"/></radialGradient>
      <linearGradient id="disc" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff9dc"/><stop offset="1" stop-color="#ffe6ae"/></linearGradient>
    </defs>
    <rect width="960" height="540" fill="url(#sky)"/>
    <circle cx="746" cy="124" r="386" fill="url(#glow)"/>
    <circle cx="42" cy="82" r="380" fill="url(#haze)" opacity=".5"/>
    <circle cx="733" cy="68" r="142" fill="url(#disc)" opacity=".78"/>
    ${[155,171,187].map(r => html`<circle cx="733" cy="68" r="${r}" fill="none" stroke="#fff7dc" stroke-opacity=".42" stroke-width="1.5"/>`)}
    <path d="M0 259 Q40 250 92 277 Q154 304 195 300 T330 298 T464 324 T579 314 Q660 270 711 290 T843 260 Q903 227 960 233 V540 H0Z" fill="#ed775e" opacity=".43"/>
    <path d="M0 298 Q63 263 152 318 T279 326 T423 346 T594 338 T763 324 Q882 254 960 281 V540 H0Z" fill="#db575e" opacity=".57"/>
  </svg>`;

  // Three round values, with half degrees for a quiet day. Allow readings
  // to extend 20% of a step past the outside rules, inside the plot.
  const degreeScale = (minimum, maximum) => {
    const span = maximum - minimum;
    const quantum = span < 2 ? .5 : span < 20 ? 1 : 5;
    const middle = Math.round((minimum + span / 2) / quantum) * quantum;
    const radius = Math.max(maximum - middle, middle - minimum);
    const step = Math.max(1, Math.ceil(radius / (1.2 * quantum) - 1e-9)) * quantum;
    const y = value => 56 - 40 * (value - middle) / step;
    const ticks = [middle + step, middle, middle - step].map(v => ({ label: v + '°', y: y(v) }));
    const length = Math.max(...ticks.map(t => t.label.length));
    if (length > 7 || !Number.isFinite(step)) return null;
    return { ticks, y, left: 77 + (length - 3) * 16 };
  };

  const landscapeChart = (points, x, fraction, guides, scale) => {
    const ember = palette.theme === 'ember';
    const left = scale?.left ?? 8;
    const px = p => left + x(p.t) * (638 - left);
    const py = p => scale ? scale.y(p.v) : 91 - fraction(p.v) * 83;
    const first = points[0], last = points[points.length - 1];
    // Horizontal tangents pass through each sample without overshooting it.
    // Dense histories already read as a curve and need a compact path.
    const trace = points.map((p,i) => {
      const end = px(p).toFixed(2) + ' ' + py(p).toFixed(2);
      if (!i) return 'M' + end;
      if (points.length > 96) return 'L' + end;
      const prior = points[i-1], mid = ((px(prior) + px(p)) / 2).toFixed(2);
      return 'C' + mid + ' ' + py(prior).toFixed(2) + ' ' + mid + ' ' + py(p).toFixed(2) + ' ' + end;
    }).join(' ');
    // Keep the horizon between the dark and light labels regardless of
    // the first reading. Only the cream line represents measured samples.
    const slope = scale ? `Q-55 17 ${left-38} 35 C${left-12} 40 ${left-20} ${py(first)}` : 'Q-81 29';
    const ridge = trace + ' Q694 14 850 78 V400 H-204 V142 ' + slope + ' ' + px(first) + ' ' + py(first) + 'Z';
    const times = guides ? [0,1,2,3].map(i => 'M' + (left + i * (638-left) / 3) + ' 8v101').join(' ') : '';
    // The 646-unit plot sits inside a wider landscape. HTML labels use
    // the same vertical scale as its SVG (54 em / 400 units).
    const labels = scale?.ticks.map(({ label, y }, i) => html`<div class="hc-degree-tick" style="position:absolute;display:flex;justify-content:center;align-items:center;left:0;top:${(y-16)*.135}em;width:${(left-23)*100/646}%;height:4.32em">
      <span style="line-height:1;font-size:3.51em;font-weight:600;letter-spacing:-.035em;color:${!ember && i ? '#fff9e6' : palette.ink}">${label}</span></div>`);
    return html`<div style="position:relative;width:100%;height:15em;flex:none">
      <svg viewBox="-204 0 1054 400" preserveAspectRatio="none" style="position:absolute;left:-31.58%;top:0;width:163.16%;height:54em">
        ${ember ? html`
        <defs><linearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
          <stop stop-color="${palette.accent}" stop-opacity=".27"/><stop offset="1" stop-color="${palette.accent}" stop-opacity="0"/>
        </linearGradient></defs>
        ${scale?.ticks.map(({ y }) => html`<path d="M${left-14} ${y}H638" stroke="${palette.ink}" stroke-width="1.55" stroke-opacity=".3"/>`)}
        <path d="${trace} V116 H${px(first)} Z" fill="url(#wash)"/>
        <path d="${trace}" fill="none" stroke="${palette.accent}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>
        <circle cx="${px(last)}" cy="${py(last)}" r="15" fill="${palette.accent}" opacity=".3"/>
        <circle cx="${px(last)}" cy="${py(last)}" r="8" fill="${palette.accent}" stroke="${palette.ink}" stroke-width="3"/>` : html`
        <defs><linearGradient id="ridge" x1="0" y1="0" x2="0" y2="264" gradientUnits="userSpaceOnUse">
          <stop stop-color="#c34854"/><stop offset=".5" stop-color="${palette.accent}"/><stop offset="1" stop-color="#59244e"/>
        </linearGradient></defs>
        <path d="${ridge}" fill="url(#ridge)"/>
        ${times ? html`<path d="${times}" stroke="#fff6e4" stroke-width="1.1" stroke-opacity="${scale ? .24 : .36}" fill="none"/>` : ''}
        ${scale?.ticks.map(({ y }, i) => html`<path d="M${left-14} ${y}H638" stroke="#fff9e6" stroke-width="1.55" stroke-opacity="${i === 1 ? .62 : .4}"/>
          <path d="M${left-17} ${y}h11" stroke="#fff9e6" stroke-width="2.4" stroke-linecap="round" stroke-opacity=".88"/>`)}
        <path d="${trace}" fill="none" stroke="#fff9de" stroke-width="5.6" stroke-linejoin="round" stroke-linecap="round"/>
        <circle cx="${px(last)}" cy="${py(last)}" r="19" fill="#fffaed" opacity=".36"/>
        <circle cx="${px(last)}" cy="${py(last)}" r="10" fill="#fffaed"/>
        <circle cx="${px(last)}" cy="${py(last)}" r="5.5" fill="${palette.accent}"/>`}
      </svg>${labels}</div>`;
  };

  const detailed = (plot) => {
    if (!plot || !palette || palette.chart === 'original') return null;
    const { points, from, to, places, axisLabels } = plot;
    const unit = liveUnit ?? plot.unit;
    if (points.length < 2 || !(to > from)) return null;
    const { chart, detail, ink, accent } = palette;
    const target = detail === 'all' ? palette.target : undefined;
    const last = points[points.length - 1];
    const current = liveValue ?? last.v;
    const values = points.map(p => p.v);
    const low = Math.min(...values), high = Math.max(...values);
    const say = v => round(v, places) + unit;
    const reading = say(current);
    if (reading.length > 10 || say(low).length > 9 || say(high).length > 9) return null;
    const minimum = Math.min(low, current), maximum = Math.max(high, current);
    const fraction = v => maximum === minimum ? .5 : clamp((v - minimum) / (maximum - minimum), 0, 1);
    const x = t => clamp((t - from) / (to - from), 0, 1);
    const y = v => 89 - fraction(v) * 78;
    const trace = points.map((p,i) => (i ? 'L' : 'M') + (x(p.t)*98+1).toFixed(2) + ' ' + y(p.v).toFixed(2)).join(' ');
    const distance = p => Math.abs(p.t - (to - 3600000));
    const prior = points.reduce((best,p) => distance(p) <= 300000 && (!best || distance(p) < distance(best)) ? p : best, null);
    const fresh = liveValue != null || Math.abs(last.t - to) <= 600000;
    const delta = prior && fresh ? round(current - prior.v, places) : null;
    const signed = delta == null ? '' : (Number(delta) > 0 ? '+' : '') + delta + unit;
    const trend = signed ? signed + ' in 1 h' : '';
    const range = detail === 'simple' ? '' : 'Low ' + say(low) + ' · High ' + say(high);
    const status = target ? (current < target[0] ? 'Below target' : current > target[1] ? 'Above target' : 'Within target') : trend;
    const targetLabel = target ? 'Target ' + target[0] + '–' + target[1] + unit : '';
    const size = reading.length > 7 ? 7 : reading.length > 5 ? 10 : 14;
    const value = html`<span style="font-size: ${size}em; line-height: 1.05; font-weight: ${palette.weight}; letter-spacing: -0.045em">${reading}</span>`;
    const note = s => s ? html`<span class="hc-reading-note">${s}</span>` : '';
    const spark = html`<path d="${trace}" fill="none" stroke="${accent}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"></path>`;
    const marks = (content, height) => html`<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="width: 100%; height: ${height}em; flex: none">${content}</svg>`;
    const focus = detail === 'all' ? status : '';
    if (chart === 'area') {
      // Carry the landscape through to the bottom of the frame. The line itself
      // starts and ends at measured points, inside the room's safe crop.
      if (usesLandscape()) {
        const suffix = unit === '°' && plot.temperature ? (plot.historyUnit === '°F' ? '°F' : '°C') : unit;
        const digits = round(current, places);
        const large = /^(°[CF]|%)$/.test(suffix) && digits.length <= 5;
        const hero = large ? html`<div class="hc-number"><span style="font-size:${digits.length > 4 ? 13 : 16.3}em">${digits}</span><span class="hc-degrees">${suffix}</span></div>` : value;
        const change = detail === 'all' && !target && delta != null && trend.length <= 14;
        const arrow = Number(delta) === 0 ? 'M2 10H18 M11 3L18 10L11 17' : Number(delta) > 0 ? 'M3 17L17 3 M3 3H17V17' : 'M3 3L17 17 M3 17H17V3';
        const icon = palette.theme === 'ember' ? '' : html`<svg viewBox="0 0 20 20" style="height:.76em;width:.76em"><path d="${arrow}" stroke="${palette.muted}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
        const trendLine = change ? html`<div class="hc-trend">${icon}<span>${signed} in 1 hour</span></div>` : note(focus);
        const labels = detail === 'simple' ? '' : axisLabels;
        const scale = labels && /^°[CF]?$/.test(suffix) ? degreeScale(minimum, maximum) : null;
        const inset = scale ? (scale.left - 8) * 100 / 646 : 0;
        return html`<div class="hc-reading hc-area"><div class="hc-measure">${hero}<div class="hc-aside">${trendLine}${note(targetLabel || range)}</div></div>${landscapeChart(points,x,fraction,labels && plot.guides,scale)}<div style="position:relative;margin-left:${inset}%">${labels}</div></div>`;
      }
      const area = html`<path d="${trace} V100 H${(x(points[0].t)*98+1).toFixed(2)} Z" fill="${accent}" fill-opacity="0.25"></path>`;
      return html`<div class="hc-reading hc-area"><div class="hc-measure">${value}<div class="hc-aside">${note(focus)}${note(targetLabel || range)}</div></div>${marks([area,spark],12)}${detail === 'simple' ? '' : axisLabels}</div>`;
    }
    let visual;
    if (chart === 'bars') {
      // Equal time bins. A missing interval is a gap, never a zero.
      const bins = Array.from({ length: 24 }, () => ({ sum: 0, n: 0 }));
      for (const p of points) {
        const slot = bins[Math.min(23, Math.floor(x(p.t) * 24))];
        slot.sum += p.v;
        slot.n++;
      }
      const highlight = palette.theme === 'blue' ? '#ffe992' : ink;
      const guides = html`<path d="M0 12H100 M0 41H100 M0 70H100 M0 99H100" stroke="${ink}" stroke-opacity=".2" stroke-width=".7"></path>`;
      visual = marks([guides, bins.map(({sum,n},i) => {
        if (!n) return '';
        const top = y(sum/n);
        return html`<rect x="${(i*100/24+.6).toFixed(2)}" y="${top.toFixed(2)}" width="2.9" height="${(100-top).toFixed(2)}" rx="1.45" fill="${i === 23 ? highlight : accent}"></rect>`;
      })], 23);
    } else {
      const radial = (t,r) => {
        const a = (205 - t*230)*Math.PI/180;
        return [50+r*Math.cos(a),64-r*Math.sin(a)].map(v=>v.toFixed(2));
      };
      const ticks = Array.from({ length: 41 }, (_,i) => {
        const t = i / 40, v = minimum + (maximum - minimum) * t;
        const [a,b]=radial(t,i%5 ? 39 : 35),[c,d]=radial(t,46);
        const outside = target && (v < target[0] || v > target[1]);
        const tick = outside && palette.theme === 'garden' ? (v < target[0] ? '#338199' : '#de7138') : accent;
        return html`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="${tick}" stroke-opacity="${outside && tick === accent ? .35 : 1}" stroke-width="1.9" stroke-linecap="round"></line>`;
      });
      const [a,b] = radial(fraction(current),42);
      visual = html`<svg viewBox="0 14 100 74" style="width:100%; height:25em; flex:none">${ticks}<circle cx="${a}" cy="${b}" r="4.3" fill="${ink}" stroke="${palette.start}" stroke-width="1.8"></circle><g transform="translate(21 45) scale(.58 .23)">${spark}</g></svg>`;
    }
    const labels = !axisLabels || chart === 'dial' || detail === 'simple' ? '' : axis([clock(from),plot.now !== false && Math.abs(nowMs-to) <= 1200000 ? 'Now' : clock(to)]);
    const limits = detail === 'simple' ? '' : axis([say(minimum),say(maximum)]);
    const bounds = chart === 'bars' && range ? html`<div class="hc-bounds"><div>${note('Low')}${note(say(low))}</div><div>${note('High')}${note(say(high))}</div></div>` : '';
    return html`<div class="hc-reading hc-split"><div class="hc-stat">${value}${focus ? html`<div style="color:${accent}">${note(focus)}</div>` : ''}${note(targetLabel)}${bounds}</div><div class="hc-plot">${visual}${chart === 'dial' ? limits : labels}</div></div>`;
  };
  const graph = (what, options = {}) => {
    const lines = linesOf(what).map((one) => ({ name: one?.name ?? '', points: pointsOf(one?.points) })).filter((one) => one.points.length).slice(0, LINES.length);
    if (!lines.length) return safe('');
    const history = !Array.isArray(what) && what && typeof what === 'object' ? what : {};
    // The band is the stretch's own lowest and highest unless told otherwise: `band: false` leaves it out,
    // `band: true` says what is already so, and `band: { low, high }` gives two lines of one's own.
    const own = history.low && history.high ? history : null;
    const band = options.band === false ? null : options.band && typeof options.band === 'object' ? options.band : own;
    const low = pointsOf(band?.low), high = pointsOf(band?.high);
    const banded = low.length > 1 && high.length > 1;
    // A range a reading should stay in, as `{ from, to }` or as the pair `[from, to]`.
    const asked = Array.isArray(options.zone) ? { from: options.zone[0], to: options.zone[1] } : options.zone;
    const zone = num(asked?.from) != null && num(asked?.to) != null ? { from: Math.min(asked.from, asked.to), to: Math.max(asked.from, asked.to) } : null;
    const every = lines.flatMap((one) => one.points);
    const from = num(options.from) ?? num(history.from) ?? Math.min(...every.map((p) => p.t));
    const to = num(options.to) ?? num(history.to) ?? Math.max(...every.map((p) => p.t));
    const values = [...every, ...(banded ? [...low, ...high] : [])].map((p) => p.v).concat(zone ? [zone.from, zone.to] : []);
    const room = (Math.max(...values) - Math.min(...values)) * 0.12 || 1;
    const bottom = num(options.min) ?? Math.min(...values) - room;
    const top = Math.max(bottom + 0.001, num(options.max) ?? Math.max(...values) + room);
    const faint = !!options.faint;
    // The drawing is 100 wide and as many em tall as it is shown, so a line is as thick at any width.
    const tall = faint ? 30 : clamp(num(options.height) ?? 14, 6, 40);
    const x = (t) => (to > from ? clamp((t - from) / (to - from), 0, 1) * 100 : 100).toFixed(2);
    const y = (v) => 0.6 + (1 - clamp((v - bottom) / (top - bottom), 0, 1)) * (tall - 1.2);
    const path = (points) => points.map((p, i) => (i ? 'L' : 'M') + x(p.t) + ' ' + y(p.v).toFixed(2)).join(' ') + (points.length === 1 ? ' l0.01 0' : '');
    const colours = palette?.theme === 'blue' || palette?.theme === 'lagoon'
      ? [palette.accent, '#ffe392', '#fca9df', '#b6c9ff'] : LINES;
    const colour = (i) => (lines.length === 1 ? INK : colours[i]);
    const svg = [
      `<svg class="hc-graph-plot" viewBox="0 0 100 ${tall}" preserveAspectRatio="none" style="${faint ? 'width: 100%; height: 100%' : `width: 100%; height: ${tall}em`}">`,
      zone ? `<rect x="0" y="${y(zone.to).toFixed(2)}" width="100" height="${(y(zone.from) - y(zone.to)).toFixed(2)}" fill="${INK}" fill-opacity="0.07"></rect><path d="M0 ${y(zone.to).toFixed(2)} H100 M0 ${y(zone.from).toFixed(2)} H100" fill="none" stroke="${INK}" stroke-opacity="0.32" stroke-width="0.25" stroke-dasharray="1.4 1.4"></path>` : '',
      banded ? `<path d="${path(low)} ${path([...high].reverse()).replace('M', 'L')} Z" fill="${INK}" fill-opacity="${faint ? 0.06 : 0.16}"></path>` : '',
      faint ? `<path d="${path(lines[0].points)} L${x(lines[0].points[lines[0].points.length - 1].t)} ${tall} L${x(lines[0].points[0].t)} ${tall} Z" fill="${INK}" fill-opacity="0.05"></path>` : '',
      ...lines.map((one, i) => `<path d="${path(one.points)}" fill="none" stroke="${colour(i)}" stroke-opacity="${faint ? 0.3 : 1}" stroke-width="${faint ? 0.9 : 0.6}" stroke-linejoin="round" stroke-linecap="round"></path>`),
      '</svg>',
    ].join('');
    const unit = options.unit ?? history.unit ?? '';
    const plot = { points: lines[0].points, from, to, unit, temperature: temperatures.has(history), historyUnit: history.unit, places: clamp(num(options.places) ?? 1,0,3), now: options.now };
    if (palette?.preset === 'reading-with-its-day' || palette?.preset === 'home-temperature') builtInPlot = { ...plot, axisLabels: timeAxis(from,to,options.now), guides: to - from <= 48 * 3600000 };
    if (faint) return safe(svg);

    const say = (v) => round(v, num(options.places) ?? 0) + (options.unit ?? history.unit ?? '');
    // What each line ends on, written beside its end, and moved apart where two would touch.
    // A line inside a band is read off the band: the highest and the lowest it ends between.
    const last = (points) => points[points.length - 1].v;
    const ended = banded && lines.length === 1 ? [{ i: 0, v: last(high) }, { i: 0, v: last(low) }] : lines.map((one, i) => ({ i, v: last(one.points) }));
    let ends = '';
    if (options.ends !== false && ended.length * SMALL <= tall) {
      const marks = ended.map((end) => ({ i: end.i, text: say(end.v), at: y(end.v) - SMALL / 2 })).sort((a, b) => a.at - b.at);
      marks.forEach((mark, k) => { mark.at = Math.max(k ? marks[k - 1].at + SMALL : 0, mark.at); });
      for (let k = marks.length - 1; k >= 0; k--) marks[k].at = Math.min(k === marks.length - 1 ? tall - SMALL : marks[k + 1].at - SMALL, marks[k].at);
      ends = html`<div class="hc-graph-ends" style="height: ${tall}em">${marks.map((mark, k) => html`<div class="hc-graph-end" style="margin-top: ${(mark.at - (k ? marks[k - 1].at + SMALL : 0)).toFixed(2)}em">${lines.length > 1 ? html`<span class="hc-swatch" style="background: ${colour(mark.i)}"></span>` : ''}<span class="hc-graph-end-text">${mark.text}</span></div>`)}</div>`;
    }
    const legend = options.legend !== false && lines.length > 1 && lines.some((one) => one.name)
      ? html`<div class="hc-legend">${lines.map((one, i) => html`<span class="hc-legend-item"><span class="hc-swatch" style="background: ${colour(i)}"></span><span class="hc-legend-name">${one.name}</span></span>`)}</div>`
      : '';
    const under = options.axis === false ? '' : Array.isArray(options.axis) ? axis(options.axis) : timeAxis(from, to, options.now);
    const result = html`<div class="hc-graph">${legend}<div class="hc-graph-row"><div class="hc-graph-main">${safe(svg)}${under}</div>${ends}</div></div>`;
    if (lines.length === 1 && !history.each?.length && palette?.preset !== 'rooms-compared' && !banded && !zone && options.min == null && options.max == null && options.ends !== false) {
      plots.set(result, { ...plot, axisLabels: under, guides: Array.isArray(options.axis) ? options.axis.length === 4 : to - from <= 48 * 3600000 });
    }
    return result;
  };
  // A value for each day, as a bar with its day under it. `now` is the bar that is today.
  const daybars = (values = [], labels = [], options = {}) => {
    const list = (Array.isArray(values) ? values : []).slice(0, 31).map(num);
    const known = list.filter((v) => v != null);
    if (!known.length) return safe('');
    const floor = num(options.min) ?? Math.min(0, ...known);
    const reach = Math.max(num(options.max) ?? -Infinity, ...known) - floor || 1;
    const say = (v) => round(v, num(options.places) ?? 0) + (options.unit ?? '');
    return html`<div class="hc-daybars">${list.map((v, i) => html`<div class="hc-daybar${i === options.now ? ' hc-daybar-now' : ''}"><span class="hc-daybar-value">${i === options.now && v != null ? say(v) : ''}</span><span class="hc-daybar-track" style="height: ${clamp(num(options.height) ?? 14, 6, 30)}em"><span class="hc-daybar-fill" style="height: ${v == null ? 0 : Math.max(4, Math.round(clamp((v - floor) / reach, 0, 1) * 100))}%"></span></span><span class="hc-daybar-label">${labels?.[i] ?? ''}</span></div>`)}</div>`;
  };
  // A line as a value for each day it crosses: its average, or its `high`, `low`, `total` or `last`.
  const HOW = {
    average: (v) => v.reduce((sum, n) => sum + n, 0) / v.length,
    total: (v) => v.reduce((sum, n) => sum + n, 0),
    high: (v) => Math.max(...v),
    low: (v) => Math.min(...v),
    last: (v) => v[v.length - 1],
  };
  const days = (points, how = 'average') => {
    const found = new Map();
    for (const p of pointsOf(points)) {
      const day = at(p.t);
      const key = day.year * 10000 + day.month * 100 + day.day;
      if (!found.has(key)) found.set(key, { key, weekday: day.weekday, values: [] });
      found.get(key).values.push(p.v);
    }
    const list = [...found.values()].sort((a, b) => a.key - b.key);
    const today = at(nowMs);
    return {
      values: list.map((day) => (HOW[how] ?? HOW.average)(day.values)),
      labels: list.map((day) => DAYS[day.weekday].slice(0, 1)),
      now: list.findIndex((day) => day.key === today.year * 10000 + today.month * 100 + today.day),
    };
  };
  // What to say where a graph would be, when there is no history to draw.
  const noHistory = (history) => line(history?.reason === 'off' ? 'History is off' : history?.reason === 'waiting' ? 'Reading history' : 'No history yet', { quiet: true });
  // A stretch of history as a program is handed it: always there, with what it ends on.
  const stretch = (given) => {
    const history = given && typeof given === 'object' ? given : { missing: true };
    // Missing or not is always said, and a missing stretch always says why and has nothing to draw.
    history.missing = history.missing === true;
    if (history.missing) { history.reason ??= 'unavailable'; history.points = []; history.each = []; } else delete history.reason;
    history.points = pointsOf(history.points);
    history.each = (Array.isArray(history.each) ? history.each : []).filter((one) => one && typeof one === 'object').map((one) => ({ ...one, name: one.name ?? '', points: pointsOf(one.points) }));
    history.name ??= '';
    history.count = num(history.count) ?? 0;
    history.last = history.points.length ? history.points[history.points.length - 1].v : null;
    return history;
  };

  // ── the home, with a few ways to ask it things
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const prepare = ({input, palette: style}, declared) => {
    palette = style;
    INK = palette?.ink ?? '#ffffff';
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
      room.accessories = withAsks(home.accessories.filter((a) => a.roomId != null && same(a.roomId, room.id)));
      room.reading = (name) => room.accessories.reading(name);
      room.count = (name, value) => room.accessories.count(name, value);
    }
    home.room = (name) => home.rooms.find((r) => same(r.id, name) || same(r.name, name)) ?? null;
    home.accessory = (name) => home.accessories.find((a) => same(a.id, name) || same(a.name, name)) ?? null;
    home.count = (name, value) => home.accessories.count(name, value);
    home.where = (name, value) => home.accessories.where(name, value);
    offset = num(input.now?.offsetMinutes) ?? 0;
    input.home = home;
    input.now = at(num(input.now?.ms) ?? Date.now());
    nowMs = input.now.ms;
    input.settings ??= {}; input.sources ??= {};
    // Which picture is being drawn. Only a program that exports `views` is ever asked for another.
    input.view = input.view === 'opened' || input.view === 'card' ? input.view : 'tile';
    // Every stretch the program asked for is there to read, whether or not its host had any history for it.
    const history = input.history && typeof input.history === 'object' ? input.history : {};
    for (const name of Object.keys(declared && typeof declared === 'object' ? declared : {})) history[name] ??= null;
    for (const name of Object.keys(history)) {
      history[name] = stretch(history[name]);
      if (declared?.[name]?.reading === 'temperature') temperatures.add(history[name]);
    }
    input.history = history;
    return input;
  };

  Object.assign(globalThis, { html, esc, tile, faces, figure, words, line, rows, bars, columns, ring, cells, blocks, dots, side, stack, behind, graph, axis, daybars, days, noHistory, clock, span, round });
  globalThis.__tile = { prepare, text: (v) => (v instanceof Safe ? v.s : v == null ? '' : esc(v)) };
})();
