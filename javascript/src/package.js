// BRANDX 1.0 ZIP/OPC codec. Application payloads remain opaque bytes.
import { readRows } from './xml.js';

export const MAX_ARCHIVE = 260 * 1024 ** 2;
export const MAX_PART = 64 * 1024 ** 2;
export const MAX_TOTAL = 256 * 1024 ** 2;
const MAX_ENTRIES = 1024;
const MAX_XML = 1024 ** 2;
const MAX_RATIO = 100;

const CONTENT_TYPES = '[Content_Types].xml';
const ROOT_RELS = '_rels/.rels';
const MANIFEST_RELS = '_rels/manifest.json.rels';
const METADATA = new Set([CONTENT_TYPES, ROOT_RELS, MANIFEST_RELS]);
const CT_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';
const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const REL_TYPE = 'application/vnd.openxmlformats-package.relationships+xml';
const MANIFEST_REL = 'urn:uuid:9fb433ef-5486-43e3-8451-57d47d6552e4';
const PAYLOAD_REL = 'urn:uuid:80ea8490-d035-49fa-bedc-197223577871';
const encoder = new TextEncoder();

function requireValid(condition, message) {
  if (!condition) throw new Error(message);
}

export function validateName(name) {
  requireValid(typeof name === 'string' && name.length <= 240 &&
    !name.toLowerCase().endsWith('.rels'), 'Invalid or reserved package path.');
  for (const segment of name.split('/')) {
    requireValid(/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(segment) && !segment.endsWith('.') &&
      !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(segment.split('.')[0]),
      'Unsafe package path. Use ASCII file names and relative paths only.');
  }
}

function checkParts(parts, types) {
  requireValid(parts instanceof Map && types instanceof Map &&
    parts.size + METADATA.size <= MAX_ENTRIES && parts.size === types.size,
    'Too many parts or incomplete content type mapping.');
  for (const name of ['manifest.json', 'core.json']) {
    requireValid(types.get(name) === 'application/json', 'Missing or mistyped ' + name);
  }
  const names = new Set();
  for (const [name, data] of parts) {
    validateName(name);
    const folded = name.toLowerCase();
    requireValid(!names.has(folded), 'Duplicate package path ignoring case: ' + name);
    names.add(folded);
    const type = types.get(name);
    requireValid(typeof type === 'string' && type.length <= 127 && type !== REL_TYPE &&
      /^[a-z][a-z0-9.-]*\/[a-z0-9][a-z0-9.+-]*$/.test(type), 'Invalid content type for ' + name);
    requireValid(data instanceof Uint8Array && data.length <= MAX_PART,
      'Invalid or oversized part: ' + name);
  }
  for (const name of names) {
    for (let i = name.indexOf('/'); i >= 0; i = name.indexOf('/', i + 1)) {
      requireValid(!names.has(name.slice(0, i)), 'Part also used as a directory: ' + name);
    }
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});

function crc32(data) {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ data[i]) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

// Feed the native decoder in small chunks. An untrusted stream can expand
// beyond its advertised length even if its directory ratio looks reasonable.
async function inflate(bytes, size, name) {
  // Early Node 22 releases lack deflate-raw in DecompressionStream. Native
  // zlib also exposes the number of input bytes consumed, including padding.
  if (globalThis.process?.versions?.node) {
    const { inflateRawSync } = await import('node:zlib');
    const { buffer, engine } = inflateRawSync(bytes, {
      info: true, maxOutputLength: Math.max(1, size)
    });
    requireValid(engine.bytesWritten === bytes.byteLength && buffer.length === size,
      'Invalid DEFLATE stream in ' + name);
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  }
  let decoder;
  try {
    decoder = new DecompressionStream('deflate-raw');
  } catch {
    throw new Error('This browser needs support for raw DEFLATE to open compressed packages.');
  }
  let cursor = 0;
  const source = new ReadableStream({
    pull(controller) {
      if (cursor >= bytes.length) return controller.close();
      controller.enqueue(bytes.subarray(cursor, cursor + 4096));
      cursor += 4096;
    }
  });
  const reader = source.pipeThrough(decoder).getReader();
  const output = new Uint8Array(size);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > size - length) {
        await reader.cancel();
        throw new Error('Output exceeds its declared length.');
      }
      output.set(value, length);
      length += value.length;
    }
  } catch {
    throw new Error('Invalid DEFLATE stream in ' + name);
  } finally {
    reader.releaseLock();
  }
  requireValid(length === size, 'Incorrect uncompressed size for ' + name);
  return output;
}

// Inspect all ZIP32 records, names and bounds before decompressing any part.
function directory(bytes) {
  requireValid(bytes.length >= 22, 'This file is too short to contain a BRANDX package.');
  requireValid(bytes.length <= MAX_ARCHIVE, 'The archive exceeds the 260 MiB limit.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = i => view.getUint16(i, true);
  const u32 = i => view.getUint32(i, true);
  const end = bytes.length - 22;
  const count = u16(end + 10);
  const length = u32(end + 12);
  const start = u32(end + 16);
  requireValid(u32(end) === 0x06054b50 && !u16(end + 4) && !u16(end + 6) &&
    !u16(end + 20) && u16(end + 8) === count && count >= 5 && count <= MAX_ENTRIES &&
    length <= count * (46 + 240) && start + length === end,
    'Invalid or unsupported BRANDX ZIP directory.');

  const entries = new Map();
  let pos = start, offset = 0, total = 0;
  for (let i = 0; i < count; i++) {
    requireValid(pos + 46 <= end && u32(pos) === 0x02014b50, 'Incomplete ZIP directory.');
    const version = u16(pos + 6), flags = u16(pos + 8), method = u16(pos + 10);
    const crc = u32(pos + 16), packed = u32(pos + 20), size = u32(pos + 24);
    const n = u16(pos + 28), attrs = u32(pos + 38);
    const mode = attrs >>> 28;
    requireValid(n >= 1 && n <= 240 && pos + 46 + n <= end &&
      !u16(pos + 30) && !u16(pos + 32) && !u16(pos + 34) && u32(pos + 42) === offset &&
      ((method === 0 && (version === 10 || version === 20)) || (method === 8 && version === 20)) &&
      !(flags & ~(method === 8 ? 0x806 : 0x800)) && !(attrs & 0x18) && (mode === 0 || mode === 8),
      'Unsupported ZIP entry or inconsistent offset.');
    const name = String.fromCharCode(...bytes.subarray(pos + 46, pos + 46 + n));
    if (!METADATA.has(name)) validateName(name);
    requireValid(!entries.has(name), 'Duplicate ZIP entry: ' + name);
    total += size;
    const dataStart = offset + 30 + n;
    requireValid(dataStart + packed <= start && size <= (METADATA.has(name) ? MAX_XML : MAX_PART) &&
      total <= MAX_TOTAL && size <= packed * MAX_RATIO && packed <= MAX_PART &&
      (method !== 0 || packed === size), 'Invalid ZIP size or compression ratio: ' + name);

    // Bytes 4..29 of the local header coincide with central bytes 6..31.
    const mismatch = 'ZIP header mismatch for ' + name;
    requireValid(u32(offset) === 0x04034b50, mismatch);
    for (let j = 0; j < 26; j++) requireValid(bytes[offset + 4 + j] === bytes[pos + 6 + j], mismatch);
    for (let j = 0; j < n; j++) requireValid(bytes[offset + 30 + j] === bytes[pos + 46 + j], mismatch);
    offset = dataStart + packed;
    entries.set(name, { method, size, crc, bytes: bytes.subarray(dataStart, offset) });
    pos += 46 + n;
  }
  requireValid(pos === end && offset === start, 'Unexpected bytes in the ZIP archive.');
  for (const name of METADATA) requireValid(entries.has(name), 'Missing OPC metadata: ' + name);
  return entries;
}

function xmlRows(bytes, namespace, rootName) {
  const { attrs, rows } = readRows(bytes, namespace, rootName);
  requireValid(!attrs.size, 'Invalid OPC root attributes in ' + rootName);
  return rows;
}

function readTypes(data) {
  const types = new Map();
  let hasDefault = false;
  for (const [tag, attrs] of xmlRows(data, CT_NS, 'Types')) {
    if (tag === 'Default' && !hasDefault && attrs.size === 2 &&
        attrs.get('Extension') === 'rels' && attrs.get('ContentType') === REL_TYPE) {
      hasDefault = true;
    } else if (tag === 'Override' && attrs.size === 2 && attrs.has('ContentType')) {
      const path = attrs.get('PartName');
      requireValid(path?.startsWith('/') && !types.has(path.slice(1)), 'Duplicate or invalid OPC Override.');
      types.set(path.slice(1), attrs.get('ContentType'));
    } else {
      throw new Error('Invalid OPC content type declaration.');
    }
  }
  requireValid(hasDefault, 'Missing OPC default for relationship files.');
  return types;
}

function checkRelationships(data, type, targets) {
  const ids = new Set();
  for (const [tag, attrs] of xmlRows(data, REL_NS, 'Relationships')) {
    const id = attrs.get('Id'), target = attrs.get('Target');
    requireValid(tag === 'Relationship' && (attrs.get('TargetMode') ?? 'Internal') === 'Internal' &&
      attrs.size === (attrs.has('TargetMode') ? 4 : 3) && attrs.get('Type') === type &&
      id && /^[A-Za-z_][A-Za-z0-9._-]{0,63}$/.test(id) && !ids.has(id) && targets.delete(target),
      'Invalid, duplicate or external OPC relationship.');
    ids.add(id);
  }
  requireValid(!targets.size, 'Incomplete OPC relationships.');
}

/** Validate the container and return payload and media-type maps, without OPC metadata. */
export async function readPackage(input) {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
  requireValid(bytes instanceof Uint8Array, 'Expected a package as an ArrayBuffer or Uint8Array.');
  const parts = new Map();
  for (const [name, entry] of directory(bytes)) {
    const data = entry.method === 8 ? await inflate(entry.bytes, entry.size, name) : entry.bytes;
    requireValid(crc32(data) === entry.crc, 'CRC mismatch for ' + name);
    parts.set(name, data);
  }
  const types = readTypes(parts.get(CONTENT_TYPES));
  const root = parts.get(ROOT_RELS), manifest = parts.get(MANIFEST_RELS);
  for (const name of METADATA) parts.delete(name);
  checkParts(parts, types);
  checkRelationships(root, MANIFEST_REL, new Set(['manifest.json']));
  const targets = new Set(parts.keys());
  targets.delete('manifest.json');
  checkRelationships(manifest, PAYLOAD_REL, targets);
  return { parts, types };
}

// Only validated ASCII paths and media types can reach the XML templates.
// Match the reference writer's order, spacing and UTF-8 declaration.
const DECLARATION = "<?xml version='1.0' encoding='utf-8'?>\n";

function relationships(type, targets) {
  const rows = targets.map((target, i) =>
    '<Relationship Id="rId' + (i + 1) + '" Type="' + type + '" Target="' + target + '" />');
  return encoder.encode(DECLARATION + '<Relationships xmlns="' + REL_NS + '">' +
    rows.join('') + '</Relationships>');
}

function itemsWithMetadata(parts, types) {
  const names = [...parts.keys()].sort();
  const overrides = names.map(name =>
    '<Override PartName="/' + name + '" ContentType="' + types.get(name) + '" />');
  const content = DECLARATION + '<Types xmlns="' + CT_NS + '">' +
    '<Default Extension="rels" ContentType="' + REL_TYPE + '" />' + overrides.join('') + '</Types>';
  const items = new Map([
    [CONTENT_TYPES, encoder.encode(content)],
    [ROOT_RELS, relationships(MANIFEST_REL, ['manifest.json'])],
    [MANIFEST_RELS, relationships(PAYLOAD_REL, names.filter(name => name !== 'manifest.json'))]
  ]);
  for (const data of items.values()) requireValid(data.length <= MAX_XML, 'Oversized OPC metadata.');
  for (const name of names) items.set(name, parts.get(name));
  return items;
}

/** Include the generated OPC records when checking a pending edit. */
export function preparePackage(parts, types) {
  checkParts(parts, types);
  const items = itemsWithMetadata(parts, types);
  let total = 0, start = 0, length = 0;
  for (const [name, data] of items) {
    total += data.length;
    start += 30 + name.length + data.length;
    length += 46 + name.length;
  }
  requireValid(total <= MAX_TOTAL && start + length + 22 <= MAX_ARCHIVE,
    'Package exceeds the BRANDX size limit.');
  return { items, start, length };
}

/** Write deterministic ZIP32 stored entries with a fresh OPC graph. */
export function writePackage(parts, types) {
  const { items, start, length } = preparePackage(parts, types);
  const result = new Uint8Array(start + length + 22);
  const view = new DataView(result.buffer);
  const u16 = (i, n) => view.setUint16(i, n, true);
  const u32 = (i, n) => view.setUint32(i, n, true);
  let offset = 0, pos = start;
  for (const [name, data] of items) {
    const encoded = encoder.encode(name);
    u32(offset, 0x04034b50);
    u16(offset + 4, 20);
    u16(offset + 12, ((2026 - 1980) << 9) | (12 << 5) | 23);
    u32(offset + 14, crc32(data));
    u32(offset + 18, data.length);
    u32(offset + 22, data.length);
    u16(offset + 26, encoded.length);
    result.set(encoded, offset + 30);
    result.set(data, offset + 30 + encoded.length);
    u32(pos, 0x02014b50);
    u16(pos + 4, 20);
    result.set(result.subarray(offset + 4, offset + 30), pos + 6);
    u32(pos + 38, 0x20);
    u32(pos + 42, offset);
    result.set(encoded, pos + 46);
    offset += 30 + encoded.length + data.length;
    pos += 46 + encoded.length;
  }
  u32(pos, 0x06054b50);
  u16(pos + 8, items.size);
  u16(pos + 10, items.size);
  u32(pos + 12, length);
  u32(pos + 16, start);
  return result;
}
