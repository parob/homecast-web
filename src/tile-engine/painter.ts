/**
 * Draws a program's HTML as a picture, with no browser.
 *
 * The renderer is Takumi, compiled to WebAssembly: it lays out HTML and CSS
 * and paints the result itself. That is why a tile is the same picture on the
 * relay, on a phone and in a test, and why none of them needs a page to draw
 * it on. It also measures what it laid out, which is how a tile that does not
 * fit, or is too small to read, is caught before anyone is shown it.
 */
import initTakumi, { Renderer, type MeasuredNode } from '@takumi-rs/wasm';
import { fontFamilyOf, fontPartsFor, type FontPart } from './kit/fonts';
import { paletteCss, KIT_CSS, LEAN_CSS, cardSpace, emFor, frameCss, framed, roomForWords, smallestCardEm } from './kit/style';
import type { EngineAssets, TileFormat, TilePicture, TileProblem, TileSize } from './types';

/** The smallest text, in em, a tile should carry: under it, words stop being readable at a glance. */
export const SMALLEST_TEXT_EM = 3.4;
/** A card whose words would be drawn below this share of their full size leaves out its spare lines first. */
const SPARE_GIVES_WAY_BELOW = 0.75;
/** How many layouts are tried to find the largest a card's tile can be drawn. Each is a millisecond or two. */
const CARD_FIT_STEPS = 6;

export class Painter {
  private readonly pending = new Map<FontPart, Promise<boolean>>();
  private readonly families = new Set<string>(['Inter']);
  private readonly failures = new Map<FontPart, { attempts: number; retryAt: number }>();

  private constructor(private readonly renderer: Renderer, private readonly moreFonts?: EngineAssets['moreFonts']) {}

  static async load(assets: Pick<EngineAssets, 'takumi' | 'fonts' | 'moreFonts'>): Promise<Painter> {
    await initTakumi({ module_or_path: await assets.takumi() });
    const renderer = new Renderer();
    for (const font of await assets.fonts()) await renderer.registerFont({ name: font.name, weight: font.weight, data: font.data });
    return new Painter(renderer, assets.moreFonts?.bind(assets));
  }

  /** Load the parts of the font these characters need. Says whether anything new was loaded. */
  private async fontsFor(characters: Iterable<string>): Promise<boolean> {
    if (!this.moreFonts) return false;
    const wanted = fontPartsFor(characters);
    const available = await Promise.all(wanted.map((part) => {
      const name = fontFamilyOf(part);
      if (this.families.has(name)) return true;
      const waiting = this.pending.get(part);
      if (waiting) return waiting;
      const failure = this.failures.get(part);
      if (failure && failure.retryAt > Date.now()) return false;
      const request = this.moreFonts!(part).then(async (fonts) => {
        if (!fonts.length) return false;
        for (const font of fonts) await this.renderer.registerFont({ name, weight: font.weight, data: font.data });
        this.families.add(name);
        return true;
      }).catch(() => false).then(loaded => {
        if (loaded) this.failures.delete(part);
        else {
          // Retry once immediately, then back off up to one minute while offline.
          const attempts = (failure?.attempts ?? 0) + 1;
          const delay = attempts === 1 ? 0 : Math.min(60_000, 1000 * 2 ** (attempts - 2));
          this.failures.set(part, { attempts, retryAt: Date.now() + delay });
        }
        return loaded;
      }).finally(() => { this.pending.delete(part); });
      this.pending.set(part, request);
      return request;
    }));
    return available.some(Boolean);
  }

  async paint(html: string, size: TileSize, format: TileFormat, palette?: import('./appearance').TilePalette): Promise<{ picture: TilePicture; problems: TileProblem[] }> {
    const source = framed(html);
    const theme = palette ? paletteCss(palette) : '';
    // Characters no font here can draw are found while the picture is readied.
    const missing = new Set<string>();
    const ready = (em: number, lean = false) => this.renderer.prepare(source, {
      width: size.width, height: size.height, css: [KIT_CSS, theme, frameCss(size, em, [...this.families]), ...(lean ? [LEAN_CSS] : [])],
      loadFallbackFonts: (characters) => { for (const character of characters) missing.add(character); return undefined; },
    });
    let em = emFor(size);
    let prepared = await ready(em);
    // Words in letters the engine did not load with: the part of the font that has them is
    // fetched, once, and the tile is readied again with it.
    if (missing.size && await this.fontsFor(missing)) {
      missing.clear();
      prepared = await ready(em);
    }
    let measured = await this.renderer.measure(prepared);
    if (size.view === 'card') {
      // A card is drawn as large as what it shows allows. Whether it fits is not a sum:
      // made smaller, words that ran to two lines fit on one, and there is room again. So
      // the largest size that fits is looked for, a few layouts between the largest a card
      // may have and the smallest anyone can read. A card too small for everything even
      // then leaves out what the program marked as spare, and is fitted again.
      const fits = (m: MeasuredNode, at: number) => heightOfWhatIsShown(m) <= cardSpace(size, at).height + 0.5;
      const largest = em;
      const fit = async (lean: boolean) => {
        const at = largest;
        const made = lean ? await ready(at, true) : prepared;
        const laid = lean ? await this.renderer.measure(made) : measured;
        if (fits(laid, at)) return { em: at, prepared: made, measured: laid, fits: true };
        let small = smallestCardEm(size), large = at;
        let best = { em: at, prepared: made, measured: laid, fits: false };
        for (let step = 0; step < CARD_FIT_STEPS && large - small > 0.02; step++) {
          const middle = step === 0 ? small : (small + large) / 2;
          const tried = await ready(middle, lean);
          const tall = await this.renderer.measure(tried);
          if (fits(tall, middle)) {
            best = { em: middle, prepared: tried, measured: tall, fits: true };
            small = middle;
          } else if (step === 0) {
            // Too tall even at the smallest: drawn at that, and reported as not fitting.
            best = { em: middle, prepared: tried, measured: tall, fits: false };
            break;
          } else {
            large = middle;
          }
        }
        return best;
      };
      let best = await fit(false);
      // Words shrunk by more than a quarter to make room for a spare line are harder to read than
      // the tile without that line: a card says its main thing large before it says everything.
      if (source.includes('hc-spare') && (!best.fits || best.em < largest * SPARE_GIVES_WAY_BELOW)) {
        const lean = await fit(true);
        if (lean.fits || !best.fits) best = lean;
      }
      ({ em, prepared, measured } = best);
    }
    const data = format === 'svg'
      ? await this.renderer.renderSvg(prepared)
      : await this.renderer.render(prepared, format === 'jpeg' ? { format: 'jpeg', quality: 85 } : { format: 'png' });
    const problems = this.check(measured, size, em);
    if (missing.size) {
      problems.push({ kind: 'cannot_draw', message: `No font here draws: ${[...missing].slice(0, 12).join(' ')}. Use a drawing for a symbol.` });
    }
    return { picture: { format, data, width: size.width, height: size.height }, problems };
  }

  /** What is wrong with a laid-out tile: words too near the edge or past it, and words too small to read. */
  private check(root: MeasuredNode, size: TileSize, em: number): TileProblem[] {
    const outside = new Set<string>();
    const small = new Set<string>();
    const smallest = SMALLEST_TEXT_EM * em;
    const room = roomForWords(size, em);
    const walk = (node: MeasuredNode) => {
      const [a, , , d, x, y] = node.transform;
      for (const run of node.runs ?? []) {
        const text = run.text.trim();
        if (!text) continue;
        const left = x + run.x * a, top = y + run.y * d;
        const right = left + run.width * a, bottom = top + run.height * d;
        if (left < room.left - 1 || top < room.top - 1 || right > room.right + 1 || bottom > room.bottom + 1) outside.add(text);
        // A run's height is its line, a little more than the letters in it.
        else if (run.height * d < smallest) small.add(text);
      }
      for (const child of node.children ?? []) walk(child);
    };
    walk(root);
    const quote = (words: Set<string>) => [...words].slice(0, 4).map((w) => `"${w.slice(0, 30)}"`).join(', ');
    const problems: TileProblem[] = [];
    if (outside.size) problems.push({ kind: 'does_not_fit', message: `Does not fit in the tile: ${quote(outside)}.` });
    if (small.size) problems.push({ kind: 'too_small', message: `Too small to read at a glance: ${quote(small)}.` });
    return problems;
  }

  close(): void {
    try { this.renderer.free(); } catch { /* already gone */ }
  }
}

/**
 * How tall what a tile shows is: from the top of its highest word or shape to
 * the bottom of its lowest. Only the ends of the layout are read (a box with
 * nothing inside it, or a run of words), since the boxes around them are as
 * tall as the tile whatever is in them.
 */
function heightOfWhatIsShown(root: MeasuredNode): number {
  let top = Infinity, bottom = -Infinity;
  const walk = (node: MeasuredNode, depth: number) => {
    const [, , , d, , y] = node.transform;
    for (const run of node.runs ?? []) {
      if (!run.text.trim()) continue;
      top = Math.min(top, y + run.y * d);
      bottom = Math.max(bottom, y + (run.y + run.height) * d);
    }
    const children = node.children ?? [];
    // The frame and the tile itself are never what is shown.
    if (children.length === 0 && depth > 2 && node.height > 0 && node.width > 0 && !(node.runs ?? []).length) {
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + node.height * d);
    }
    for (const child of children) walk(child, depth + 1);
  };
  walk(root, 0);
  return bottom > top ? bottom - top : 0;
}
