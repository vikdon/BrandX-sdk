export interface Brand {
  id: string;
  name: string;
  revision: string;
  description?: string;
}
export interface Metadata {
  author: string;
  modified: string;
}
export interface Asset {
  id: string;
  path: string;
  source: string;
  rights: { holder: string; license: string; restrictions?: string };
}
export interface Core {
  brand: Brand;
  metadata: Metadata;
  assets?: Asset[];
  logos?: { role: string; asset: string }[];
  colors?: { role: string; token: string }[];
  fonts?: { role: string; family: string; weight?: string; asset?: string }[];
}
export interface Descriptor {
  id: string;
  version: string;
  required: boolean;
  dependencies: string[];
}
export interface Manifest {
  format: 'BRANDX';
  formatVersion: '1.0';
  parts: { path: string; mediaType: string }[];
  extensions: Descriptor[];
}

export type ColorComponent = number | 'none';
export interface Color {
  colorSpace: 'srgb' | 'srgb-linear' | 'display-p3' | 'a98-rgb' | 'prophoto-rgb' |
    'rec2020' | 'xyz-d65' | 'xyz-d50' | 'hsl' | 'hwb' | 'lab' | 'oklab' | 'lch' | 'oklch';
  components: [ColorComponent, ColorComponent, ColorComponent];
  alpha?: number;
  hex?: string;
}
export interface Font {
  family: string | string[];
  weight?: number | string;
}
export interface Dimension { value: number; unit: 'px' | 'rem' }
export interface Duration { value: number; unit: 'ms' | 's' }
export type CubicBezier = [number, number, number, number];
export type StrokeStyle =
  | 'solid' | 'dashed' | 'dotted' | 'double' | 'groove' | 'ridge' | 'outset' | 'inset'
  | { dashArray: Dimension[]; lineCap: 'butt' | 'round' | 'square' };
export interface Shadow {
  color: Color;
  offsetX: Dimension;
  offsetY: Dimension;
  blur: Dimension;
  spread: Dimension;
  inset?: boolean;
}
export interface TokenValues {
  color: Color;
  dimension: Dimension;
  duration: Duration;
  fontFamily: string | string[];
  fontWeight: number | string;
  number: number;
  cubicBezier: CubicBezier;
  strokeStyle: StrokeStyle;
  border: { color: Color; width: Dimension; style: StrokeStyle };
  transition: { duration: Duration; delay: Duration; timingFunction: CubicBezier };
  typography: {
    fontFamily: string | string[];
    fontWeight: string | number;
    fontSize: Dimension;
    letterSpacing: Dimension;
    lineHeight: number;
  };
  shadow: Shadow | Shadow[];
  gradient: { color: Color; position: number }[];
}
export type TokenType = keyof TokenValues;
export type Token = { [K in TokenType]: { type: K; value: TokenValues[K] } }[TokenType];

export type Check =
  | { mode: 'review'; instructions: string }
  | { mode: 'measure'; metric: 'captions-present' | 'transcript-present'; operator: 'eq'; value: boolean }
  | {
      mode: 'measure';
      metric: 'width-px' | 'height-px' | 'duration-ms' | 'rate-fps' |
        'contrast-ratio' | 'true-peak-dbtp' | 'loudness-lufs';
      operator: 'eq' | 'le' | 'ge';
      value: number;
    };
export interface Rule {
  id: string;
  topic: string;
  scope: string;
  obligation: 'must' | 'must-not' | 'should' | 'may';
  source: string;
  when: string;
  statement: string;
  check: Check;
  tokens?: { ref: string; type: TokenType }[];
  assets?: string[];
}
export interface Extension {
  id: string;
  version: '1.0';
  rules: Rule[];
  [key: string]: unknown;
}
export type BrandPatch = Partial<Pick<Brand, 'name' | 'revision' | 'description'>>;

/** Fully validated BRANDX 1.0 snapshot. Accessors return independent copies. */
export declare class Kit {
  private constructor();
  static fromBytes(bytes: Uint8Array | ArrayBuffer): Promise<Kit>;
  /** Excludes OPC metadata. An omitted manifest is inferred for optional 1.0 catalog modules. */
  static fromParts(payloads: Map<string, Uint8Array>): Kit;
  static create(id: string, name: string, author: string, modified: string, revision?: string): Kit;
  readonly brand: Brand;
  readonly core: Core;
  readonly metadata: Metadata;
  readonly manifest: Manifest;
  readonly assets: Asset[];
  readonly extensions: Descriptor[];
  readonly opaque: string[];
  readonly tokens: Map<string, Token>;
  part(path: string): Uint8Array;
  asset(id: string): Uint8Array;
  logo(role?: string): Uint8Array;
  token(ref: string): Token;
  color(role: string): Color;
  font(role: string): Font;
  extension(id: string): Extension;
  rules(id: string): Rule[];
  /** Requires at least one brand field. Edits are refused on opaque kits. */
  withBrand(changes: BrandPatch, modified: string): Kit;
  toBytes(): Uint8Array;
}
