/**
 * The part of the Takumi renderer the engine uses, and nothing else.
 *
 * The package's own types reach into React's (they add to its `CSSProperties`
 * for everyone), which would change how the whole app is checked for the sake
 * of one folder. So the app is checked against this instead (`paths` in
 * tsconfig.app.json); the bundler still loads the real package.
 */
export type TakumiSource = string;

export interface MeasuredTextRun { text: string; x: number; y: number; width: number; height: number }
export interface MeasuredNode {
  width: number;
  height: number;
  transform: [number, number, number, number, number, number];
  children: MeasuredNode[];
  runs: MeasuredTextRun[];
}

export interface TakumiLayout { width?: number; height?: number; css?: string[] }
export interface TakumiPrepare extends TakumiLayout {
  /** Told the characters no font draws; returning nothing leaves them undrawn. */
  loadFallbackFonts?: (characters: string[]) => undefined;
}
export interface TakumiOutput { format?: 'png' | 'jpeg' | 'webp' | 'raw'; quality?: number }
/** A source readied by `prepare`. Opaque. */
export interface PreparedSource { readonly __prepared: unique symbol }

export declare class Renderer {
  constructor();
  registerFont(font: { name: string; weight: number; data: ArrayBuffer }): Promise<unknown>;
  prepare(source: TakumiSource, options?: TakumiPrepare): Promise<PreparedSource>;
  render(source: PreparedSource, options?: TakumiOutput): Promise<Uint8Array>;
  renderSvg(source: PreparedSource): Promise<string>;
  measure(source: PreparedSource): Promise<MeasuredNode>;
  free(): void;
}

export default function init(options: { module_or_path: ArrayBuffer }): Promise<unknown>;
