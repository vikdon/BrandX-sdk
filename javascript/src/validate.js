// BRANDX 1.0 payload validation. Only schemas bundled with the app are trusted.
import { validateName, MAX_PART, MAX_TOTAL } from './package.js';
import { checkSchema } from './schema.js';
import { resolveTokens } from './tokens.js';
import { dependenciesFor, checkExtensions } from './extensions.js';
import { MEDIA, checkAsset } from './media.js';

const MAX_JSON = 2 * 1024 ** 2;
const MAX_ALL_JSON = 16 * 1024 ** 2;
const encoder = new TextEncoder();
// Preserve a leading BOM so the JSON grammar can reject it.
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * Parse a single JSON object. Check member names before assignment and integer
 * bounds before losing the distinction between integer and decimal literals.
 */
export function parseDocument(name, text) {
  if (typeof text !== 'string') throw new Error(name + ' requires JSON text.');
  if (text.length > MAX_JSON || encoder.encode(text).length > MAX_JSON) {
    throw new Error(name + ' exceeds the 2 MiB limit for one JSON document.');
  }
  let pos = 0, count = 0;
  const number = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;

  function fail(message) {
    let line = 1, start = 0;
    for (let i = 0; i < pos; i++) {
      if (text[i] === '\n') {
        line++;
        start = i + 1;
      }
    }
    throw new Error(name + ' (line ' + line + ', column ' + (pos - start + 1) + '): ' + message);
  }

  function space() {
    while (text[pos] === ' ' || text[pos] === '\t' || text[pos] === '\r' || text[pos] === '\n') pos++;
  }

  function string() {
    if (text[pos] !== '"') fail('Expected a quoted key.');
    const start = pos++;
    while (pos < text.length) {
      const ch = text[pos++];
      if (ch === '\\') pos++;
      if (ch === '"') {
        let decoded;
        try {
          decoded = JSON.parse(text.slice(start, pos));
        } catch {
          fail('Invalid string or escape sequence.');
        }
        // In Unicode mode a matched surrogate is necessarily unpaired.
        if (/[\ud800-\udfff]/u.test(decoded)) fail('Unpaired Unicode surrogate.');
        return decoded;
      }
    }
    fail('Unterminated JSON string.');
  }

  function value(depth) {
    if (depth > 64 || ++count > 100000) fail('JSON exceeds 64 levels or 100,000 values.');
    space();
    const ch = text[pos];
    if (ch === '"') return string();
    if (ch === '{' || ch === '[') {
      const object = ch === '{';
      const result = object ? Object.create(null) : [];
      const end = object ? '}' : ']';
      pos++;
      space();
      if (text[pos] !== end) {
        while (true) {
          if (object) {
            const key = string();
            if (Object.hasOwn(result, key)) {
              fail('Duplicate key "' + key.slice(0, 80).replace(/[^A-Za-z0-9._$-]/g, '?') + '".');
            }
            space();
            if (text[pos] !== ':') fail('Expected a colon after the key.');
            pos++;
            result[key] = value(depth + 1);
          } else {
            result.push(value(depth + 1));
          }
          space();
          if (text[pos] === end) break;
          if (text[pos] !== ',') fail('Expected a comma or closing ' + end + '.');
          pos++;
          space();
        }
      }
      pos++;
      return result;
    }
    if (text.startsWith('true', pos)) { pos += 4; return true; }
    if (text.startsWith('false', pos)) { pos += 5; return false; }
    if (text.startsWith('null', pos)) { pos += 4; return null; }
    number.lastIndex = pos;
    const match = number.exec(text);
    if (!match) fail('Expected a JSON value.');
    const raw = match[0], n = Number(raw);
    if (!Number.isFinite(n)) fail('Numbers must be finite.');
    if (!/[.eE]/.test(raw) && !Number.isSafeInteger(n)) fail('Integer outside the safe range.');
    pos = number.lastIndex;
    return n;
  }

  space();
  if (text[pos] !== '{') fail('Expected one JSON object without a byte order mark.');
  const document = value(1);
  space();
  if (pos !== text.length) fail('Unexpected content after the object.');
  return document;
}

export function mediaType(path) {
  validateName(path);
  if (path === 'core.json' || path === 'manifest.json') return 'application/json';
  if (path.startsWith('assets/')) {
    const suffix = path.slice(path.lastIndexOf('.') + 1);
    if (Object.hasOwn(MEDIA, suffix)) return MEDIA[suffix];
  }
  for (const [prefix, suffix, type] of [
    ['extensions/', '.json', 'application/json'],
    ['tokens/', '.tokens.json', 'application/design-tokens+json']
  ]) {
    if (path.startsWith(prefix) && path.endsWith(suffix)) {
      const slug = path.slice(prefix.length, -suffix.length);
      if (slug.length <= 64 && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(slug)) return type;
    }
  }
  throw new Error('Unrecognized BRANDX payload path: ' + path);
}

function index(rows, field, label) {
  const values = new Map();
  for (const row of rows) {
    const key = row[field];
    if (values.has(key)) throw new Error(label + ' has duplicate ' + field + ' "' + key + '".');
    values.set(key, row);
  }
  return values;
}

function readDocuments(parts, types) {
  if (!(parts instanceof Map) || !(types instanceof Map) || parts.size !== types.size ||
      parts.size > 1021 || !parts.has('core.json') || !parts.has('manifest.json')) {
    throw new Error('Check the payload count, media types, core.json and manifest.json.');
  }
  const names = new Set();
  let total = 0, jsonBytes = 0;
  for (const [name, bytes] of parts) {
    if (mediaType(name) !== types.get(name)) throw new Error('Incorrect media type for ' + name);
    if (!(bytes instanceof Uint8Array) || bytes.length > MAX_PART) {
      throw new Error('Invalid or oversized payload: ' + name);
    }
    const folded = name.toLowerCase();
    if (names.has(folded)) throw new Error('Case-insensitive path collision: ' + name);
    names.add(folded);
    total += bytes.length;
    if (name.endsWith('.json')) {
      if (bytes.length > MAX_JSON) throw new Error(name + ' exceeds 2 MiB.');
      jsonBytes += bytes.length;
    }
  }
  if (total > MAX_TOTAL) throw new Error('Payloads exceed 256 MiB.');
  if (jsonBytes > MAX_ALL_JSON) throw new Error('Combined JSON exceeds 16 MiB.');

  const docs = new Map();
  for (const [name, bytes] of parts) {
    const folded = name.toLowerCase();
    for (let i = folded.indexOf('/'); i >= 0; i = folded.indexOf('/', i + 1)) {
      if (names.has(folded.slice(0, i))) throw new Error('Part also used as a directory: ' + name);
    }
    if (!name.endsWith('.json')) continue;
    let text;
    try {
      text = decoder.decode(bytes);
    } catch {
      throw new Error('Invalid UTF-8 in ' + name);
    }
    docs.set(name, parseDocument(name, text));
  }
  return docs;
}

function checkCore(core, types, tokenTypes, schema) {
  checkSchema(schema, core, 'core.json');
  const records = core.assets ?? [];
  const rows = index(records, 'id', 'Assets');
  const paths = index(records, 'path', 'Assets');
  const files = [...types.keys()].filter(name => name.startsWith('assets/'));
  if (paths.size !== files.length || files.some(name => !paths.has(name))) {
    throw new Error('The asset inventory in core.json does not match the package.');
  }
  const assets = new Map();
  for (const [id, row] of rows) assets.set(id, types.get(row.path));
  for (const group of ['logos', 'colors', 'fonts']) {
    const roles = index(core[group] ?? [], 'role', group);
    for (const [role, row] of roles) {
      const label = group + '/' + role;
      if (Object.hasOwn(row, 'asset')) {
        const family = group === 'logos' ? 'image/' : 'font/';
        if (!assets.get(row.asset)?.startsWith(family)) {
          throw new Error(label + ' has a missing or mistyped asset: ' + row.asset);
        }
      }
      for (const [key, type] of [['token', 'color'], ['family', 'fontFamily'], ['weight', 'fontWeight']]) {
        if (Object.hasOwn(row, key) && tokenTypes.get(row[key]) !== type) {
          throw new Error(label + ' expects a ' + type + ' token at ' + row[key]);
        }
      }
    }
  }
  return assets;
}

function checkModules(manifest, docs, tokenTypes, assets, schema) {
  const descriptors = index(manifest.extensions, 'id', 'Extensions');
  const files = [...docs.keys()].filter(name => name.startsWith('extensions/'));
  if (files.length !== descriptors.size) throw new Error('Extension inventory does not match the package.');

  // The trusted schema bounds this graph at 128 nodes. Visit even opaque
  // modules so missing dependencies and cycles cannot hide behind an unknown ID.
  const visiting = new Set(), active = new Map(), opaque = new Set();
  function visit(id) {
    if (active.has(id) || opaque.has(id)) return;
    if (visiting.has(id)) throw new Error('Cyclic extension dependencies involving ' + id);
    const desc = descriptors.get(id);
    if (!desc) throw new Error('Missing extension dependency: ' + id);
    const path = 'extensions/' + id + '.json';
    const doc = docs.get(path);
    if (!doc) throw new Error('Missing extension document: ' + path);
    if (doc.id !== id || doc.version !== desc.version) {
      throw new Error(path + ' must use the ID and version declared in the manifest.');
    }
    visiting.add(id);
    for (const dependency of desc.dependencies) visit(dependency);
    visiting.delete(id);
    const expected = dependenciesFor(id);
    const known = !!expected && desc.version === '1.0';
    if (known) {
      if (expected.length !== desc.dependencies.length ||
          !expected.every(key => desc.dependencies.includes(key))) {
        throw new Error('Incorrect dependency list for ' + id);
      }
      checkSchema(schema, doc, path);
    }
    if (known && desc.dependencies.every(key => active.has(key))) {
      active.set(id, doc);
    } else if (desc.required) {
      throw new Error('Unsupported required extension or dependency: ' + id + ' ' + desc.version);
    } else {
      opaque.add(id);
    }
  }

  for (const id of descriptors.keys()) visit(id);
  checkExtensions(active, tokenTypes, assets);
  return [...opaque].sort();
}

/** Validate the payload snapshot without changing any source bytes. */
export function validateKit(parts, types, schemas) {
  const docs = readDocuments(parts, types);
  const manifest = docs.get('manifest.json');
  checkSchema(schemas.manifest, manifest, 'manifest.json');
  const inventory = index(manifest.parts, 'path', 'Manifest');
  if (inventory.size !== parts.size - 1) throw new Error('Manifest inventory does not match the package.');
  for (const [path, row] of inventory) {
    if (path === 'manifest.json' || row.mediaType !== types.get(path)) {
      throw new Error('Manifest inventory disagrees with the package for ' + path);
    }
  }
  for (const [name, bytes] of parts) {
    if (name.startsWith('assets/')) checkAsset(name, bytes);
  }
  const tokenDocs = new Map([...docs].filter(([name]) => name.startsWith('tokens/')));
  const tokens = resolveTokens(tokenDocs);
  const tokenTypes = new Map();
  for (const [ref, result] of tokens) tokenTypes.set(ref, result.type);
  const assets = checkCore(docs.get('core.json'), types, tokenTypes, schemas.core);
  const opaque = checkModules(manifest, docs, tokenTypes, assets, schemas.extensions);
  return { docs, tokens, opaque };
}
