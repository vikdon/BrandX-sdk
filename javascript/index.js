// BRANDX JavaScript SDK 1.0.0 · Viktor Donner · 23 December 2026
import {
  MAX_ARCHIVE, MAX_PART, MAX_TOTAL, preparePackage, readPackage, writePackage
} from './src/package.js';
import { mediaType, validateKit } from './src/validate.js';
import { dependenciesFor } from './src/extensions.js';
import { schemas } from './src/schemas.js';

const key = Symbol('Kit');
const utf8 = new TextEncoder();
const encode = value => utf8.encode(JSON.stringify(value, null, 2) + '\n');

// Only infer optional catalog modules. A supplied manifest remains authoritative.
function inferManifest(types) {
  const paths = [...types.keys()].sort();
  const ids = paths.filter(path => path.startsWith('extensions/'))
    .map(path => path.slice('extensions/'.length, -'.json'.length)).sort();
  return encode({
    format: 'BRANDX',
    formatVersion: '1.0',
    parts: paths.map(path => ({ path, mediaType: types.get(path) })),
    extensions: ids.map(id => {
      const dependencies = dependenciesFor(id);
      if (!dependencies) throw new Error('Provide manifest.json for third-party extension: ' + id);
      return { id, version: '1.0', required: false, dependencies };
    })
  });
}

function find(rows, field, value, kind) {
  const match = rows?.find(row => row[field] === value);
  if (!match) throw new RangeError('Unknown ' + kind + '.');
  return match;
}

/** An immutable, validated snapshot. Only the factories can construct a Kit. */
export class Kit {
  #parts;
  #types;
  #docs;
  #tokens;
  #opaque;
  #core;
  #manifest;

  constructor(access, parts, types) {
    if (access !== key) throw new TypeError('Use Kit.create, Kit.fromBytes or Kit.fromParts.');
    const { docs, tokens, opaque } = validateKit(parts, types, schemas);
    this.#parts = parts;
    this.#types = types;
    this.#docs = docs;
    this.#tokens = tokens;
    this.#opaque = opaque;
    this.#core = docs.get('core.json');
    this.#manifest = docs.get('manifest.json');
    Object.freeze(this);
  }

  static async fromBytes(input) {
    if (!(input instanceof Uint8Array || input instanceof ArrayBuffer)) {
      throw new TypeError('Expected Uint8Array or ArrayBuffer.');
    }
    if (input.byteLength > MAX_ARCHIVE) throw new RangeError('Archive exceeds 260 MiB.');
    // Take ownership before the first await. Buffer.slice() would share memory.
    const snapshot = new Uint8Array(input instanceof ArrayBuffer ? new Uint8Array(input) : input);
    const { parts, types } = await readPackage(snapshot);
    return new Kit(key, parts, types);
  }

  static fromParts(payloads) {
    if (!(payloads instanceof Map)) throw new TypeError('Expected a Map of payload bytes.');
    const parts = new Map(), types = new Map();
    let total = 0;
    for (const [path, data] of payloads) {
      if (!(data instanceof Uint8Array)) throw new TypeError('Expected Uint8Array payloads.');
      total += data.byteLength;
      if (data.byteLength > MAX_PART || total > MAX_TOTAL || parts.size >= 1021) {
        throw new RangeError('Too many payloads or payload size limit exceeded.');
      }
      types.set(path, mediaType(path));
      parts.set(path, new Uint8Array(data));
    }
    if (!parts.has('manifest.json')) {
      parts.set('manifest.json', inferManifest(types));
      types.set('manifest.json', 'application/json');
    }
    preparePackage(parts, types);
    return new Kit(key, parts, types);
  }

  static create(id, name, author, modified, revision = '1') {
    if (![id, name, author, modified, revision].every(v => typeof v === 'string')) {
      throw new TypeError('Expected string arguments for Kit.create.');
    }
    const core = { brand: { id, name, revision }, metadata: { author, modified } };
    return Kit.fromParts(new Map([['core.json', encode(core)]]));
  }

  get brand() { return structuredClone(this.#core.brand); }
  get metadata() { return structuredClone(this.#core.metadata); }
  get core() { return structuredClone(this.#core); }
  get manifest() { return structuredClone(this.#manifest); }
  get assets() { return structuredClone(this.#core.assets ?? []); }
  get extensions() { return structuredClone(this.#manifest.extensions); }
  get opaque() { return this.#opaque.slice(); }
  get tokens() { return structuredClone(this.#tokens); }

  part(path) {
    const bytes = this.#parts.get(path);
    if (!bytes) throw new RangeError('Unknown payload path.');
    return new Uint8Array(bytes);
  }

  asset(id) {
    return this.part(find(this.#core.assets, 'id', id, 'asset ID').path);
  }

  logo(role = 'primary') {
    return this.asset(find(this.#core.logos, 'role', role, 'logo role').asset);
  }

  token(ref) {
    if (!this.#tokens.has(ref)) throw new RangeError('Unknown token reference.');
    return structuredClone(this.#tokens.get(ref));
  }

  color(role) {
    return this.token(find(this.#core.colors, 'role', role, 'color role').token).value;
  }

  font(role) {
    const row = find(this.#core.fonts, 'role', role, 'font role');
    const font = { family: this.token(row.family).value };
    if (row.weight) font.weight = this.token(row.weight).value;
    return font;
  }

  extension(id) {
    find(this.#manifest.extensions, 'id', id, 'extension ID');
    if (this.#opaque.includes(id)) throw new Error('Cannot interpret opaque extension: ' + id);
    return structuredClone(this.#docs.get('extensions/' + id + '.json'));
  }

  rules(id) {
    return this.extension(id).rules;
  }

  withBrand(changes, modified) {
    if (this.#opaque.length) throw new Error('Cannot edit a kit with opaque extensions.');
    if (typeof modified !== 'string' || !changes || typeof changes !== 'object' ||
        Array.isArray(changes) || !Object.keys(changes).length) {
      throw new TypeError('Expected a non-empty brand patch and a modification date.');
    }
    const core = this.core;
    for (const [field, value] of Object.entries(changes)) {
      if (!['name', 'revision', 'description'].includes(field) || typeof value !== 'string') {
        throw new TypeError('Only name, revision and description can be set to string values.');
      }
      core.brand[field] = value;
    }
    core.metadata.modified = modified;
    const parts = new Map(this.#parts);
    parts.set('core.json', encode(core));
    preparePackage(parts, this.#types);
    return new Kit(key, parts, this.#types);
  }

  toBytes() {
    return writePackage(this.#parts, this.#types);
  }
}
