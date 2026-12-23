import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { Kit } from '@vikdon/brandx';
import { readRows } from '../src/xml.js';

const fixture = name => readFile(new URL('../../fixtures/' + name + '.brandx', import.meta.url));
const json = value => new TextEncoder().encode(JSON.stringify(value));
const now = '2026-12-23';
const create = () => Kit.create('sample', 'Sample', 'Viktor Donner', now);

function payloads(kit) {
  const paths = ['manifest.json', ...kit.manifest.parts.map(item => item.path)];
  return new Map(paths.map(path => [path, kit.part(path)]));
}

test('Core fixture supports lookup by role, ID and complete reference', async () => {
  const bytes = await fixture('brandx');
  const kit = await Kit.fromBytes(bytes);
  assert.equal(kit.brand.id, 'brandx');
  assert.equal(kit.metadata.author, 'Viktor Donner');
  assert.equal(kit.color('primary').hex, '#FF601F');
  assert.deepEqual(kit.token('tokens/brandx.tokens.json#brand.orange'),
    { type: 'color', value: kit.color('primary') });
  assert.equal(kit.tokens.size, 36);
  assert.deepEqual(kit.font('body'), { family: ['DM Sans', 'Arial', 'sans-serif'], weight: 400 });
  assert.deepEqual(kit.asset('brandx-mark'), kit.logo());
  assert.deepEqual(kit.logo(), kit.part('assets/brandx-mark.svg'));
  assert.deepEqual(Kit.fromParts(payloads(kit)).toBytes(), new Uint8Array(bytes));
});

test('All 25 catalog modules and all 13 DTCG types resolve', async () => {
  const bytes = await fixture('studio');
  const kit = await Kit.fromBytes(bytes);
  assert.equal(kit.extensions.length, 25);
  assert.deepEqual(kit.opaque, []);
  assert.equal(new Set([...kit.tokens.values()].map(t => t.type)).size, 13);
  assert.deepEqual(kit.token('tokens/brand.tokens.json#semantic.foreground').value, kit.color('foreground'));
  assert.equal(kit.rules('guidelines')[0].id, 'protect-mark');
  assert.equal(kit.extension('ai-video').version, '1.0');
  assert.deepEqual(kit.toBytes(), new Uint8Array(bytes));
});

test('Infer optional 1.0 modules only when the manifest is omitted', async () => {
  const kit = await Kit.fromBytes(await fixture('studio'));
  const parts = payloads(kit);
  parts.delete('manifest.json');
  const rebuilt = Kit.fromParts(parts);
  assert.deepEqual(rebuilt.extensions, kit.extensions);
  assert.deepEqual(rebuilt.manifest, kit.manifest);
  assert.deepEqual(rebuilt.toBytes(), kit.toBytes());
  const future = json({ id: 'audio', version: '2.0' });
  parts.set('extensions/audio.json', future);
  assert.throws(() => Kit.fromParts(parts), /version/);
  const manifest = kit.manifest;
  manifest.extensions.find(x => x.id === 'audio').version = '2.0';
  parts.set('manifest.json', json(manifest));
  const unknown = Kit.fromParts(parts);
  assert.deepEqual(unknown.opaque, ['ai-video', 'audio']);
  unknown.opaque.length = 0;
  assert.throws(() => unknown.withBrand({ revision: '3' }, now), /opaque/);
  assert.throws(() => unknown.extension('ai-video'), /opaque/);
  assert.deepEqual((await Kit.fromBytes(unknown.toBytes())).part('extensions/audio.json'), future);
});

test('Input buffers, returned objects, byte views and alias values are isolated', async () => {
  const bytes = await fixture('studio');
  const original = new Uint8Array(bytes);
  const pending = Kit.fromBytes(bytes);
  bytes.fill(0);
  const kit = await pending;
  kit.brand.name = 'Changed';
  kit.core.metadata.modified = 'Invalid';
  kit.assets.pop();
  kit.manifest.parts.length = 0;
  kit.extensions[0].dependencies.push('future');
  kit.extension('guidelines').rules.length = 0;
  kit.tokens.get('tokens/brand.tokens.json#semantic.foreground').value.hex = '#000000';
  kit.logo().fill(0);
  kit.color('foreground').components[0] = 100;
  kit.token('tokens/brand.tokens.json#palette.ink').value.hex = '#FAFAFA';
  kit.font('heading').family[0] = 'Changed';
  kit.rules('guidelines')[0].check.instructions = 'Changed';
  kit.toBytes().fill(0);
  assert.equal(kit.brand.name, 'Fold Studio');
  assert.equal(kit.rules('guidelines').length, 1);
  assert.equal(kit.color('foreground').hex, '#14233C');
  assert.equal(kit.color('foreground').components[0], 0.078431);
  assert.equal(kit.font('heading').family[0], 'Arial');
  assert.notEqual(kit.rules('guidelines')[0].check.instructions, 'Changed');
  assert.deepEqual(kit.toBytes(), original);
  const map = payloads(kit);
  const copy = Kit.fromParts(map);
  map.get('core.json').fill(0);
  assert.deepEqual(copy.toBytes(), original);
});

test('Create and edit preserve identity and all other payloads', async () => {
  const kit = create();
  assert.equal(kit.brand.revision, '1');
  const updated = kit.withBrand({ name: 'Fjord', revision: '2', description: 'Málaga' }, '2028-02-29');
  const result = await Kit.fromBytes(updated.toBytes().buffer);
  assert.deepEqual(result.brand, { id: 'sample', name: 'Fjord', revision: '2', description: 'Málaga' });
  assert.equal(result.metadata.modified, '2028-02-29');
  assert.equal(kit.brand.name, 'Sample');
  assert.deepEqual(result.part('manifest.json'), kit.part('manifest.json'));
  assert.throws(() => kit.withBrand({ id: 'other' }, now));
  assert.throws(() => kit.withBrand({ name: '  ' }, now));
  assert.throws(() => kit.withBrand({ description: 'Test' }, '2026-02-29'));
  assert.throws(() => kit.withBrand({ revision: 3 }, now));
  assert.throws(() => kit.withBrand({}, now));
  assert.throws(() => Kit.create('Bad_ID', 'Name', 'Author', now));
  assert.throws(() => new Kit());
});

test('Missing resources and non-payload paths fail explicitly', () => {
  const kit = create();
  for (const fail of [
    () => kit.part('_rels/.rels'), () => kit.part('../core.json'), () => kit.token('missing'),
    () => kit.logo(), () => kit.asset('missing'), () => kit.font('body'), () => kit.color('accent'),
    () => kit.extension('video'), () => kit.rules('video')
  ]) assert.throws(fail, RangeError);
});

test('Required future extensions fail. Optional ones survive repacking verbatim.', async () => {
  await assert.rejects(Kit.fromBytes(await fixture('unsupported-required')), /Unsupported required/);
  const base = create(), parts = payloads(base), manifest = base.manifest;
  const path = 'extensions/future.json';
  manifest.parts.push({ path, mediaType: 'application/json' });
  manifest.extensions.push({ id: 'future', version: '2.0', required: false, dependencies: [] });
  parts.set(path, new TextEncoder().encode('{"id": "future", "version":"2.0", "extra":[1, 2]}\n'));
  parts.set('manifest.json', json(manifest));
  const result = await Kit.fromBytes(Kit.fromParts(parts).toBytes());
  assert.deepEqual(result.opaque, ['future']);
  assert.deepEqual(result.part(path), parts.get(path));
  assert.throws(() => result.rules('future'), /opaque/);
  parts.delete('manifest.json');
  assert.throws(() => Kit.fromParts(parts), /third-party/);
  assert.throws(() => result.withBrand({ name: 'Changed' }, now), /opaque/);
});

test('Reject invalid manifests, duplicate JSON keys, alias cycles and unsafe SVG', async () => {
  const kit = await Kit.fromBytes(await fixture('brandx'));
  for (const [path, data, pattern] of [
    ['manifest.json', json({ ...kit.manifest, formatVersion: '1.1' }), /formatVersion/],
    ['core.json', new TextEncoder().encode('{"brand":{},"\\u0062rand":{}}'), /Duplicate key/],
    ['tokens/brandx.tokens.json', json({ a: { $value: '{b}' }, b: { $value: '{a}' } }), /cycle/],
    ['assets/brandx-mark.svg', new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><script/></svg>'), /SVG/]
  ]) assert.throws(() => Kit.fromParts(payloads(kit).set(path, data)), pattern);
  const incomplete = payloads(kit);
  incomplete.delete('core.json');
  assert.throws(() => Kit.fromParts(incomplete));
});

test('Restricted XML supports prefixes and character references only within the flat profile', () => {
  const parse = xml => readRows(new TextEncoder().encode(xml), 'urn:test', 'root');
  const wrap = child => '<r:root xmlns:r="urn:test">' + child + '</r:root>';
  assert.equal(parse(wrap('<r:item id="&#49;&#x32;"/>')).rows[0][1].get('id'), '12');
  for (const invalid of [
    '<!DOCTYPE root>' + wrap(''), wrap('<r:item><!-- a --></r:item>'),
    wrap('<r:item id="1" id="2"/>'), wrap('<item/>'), wrap('<r:item><?pi?></r:item>'),
    wrap('<r:item bad="&unknown;"/>'), wrap('<r:item><r:item/></r:item>'),
    wrap('<r:item xmlns:r="urn:other"/>'), wrap('<r:item></item>'), wrap('') + wrap('')
  ]) assert.throws(() => parse(invalid));
});

// Replace only the stored archive's last part, keeping CRC and uncompressed size.
function compressLast(input, trailing = false) {
  const raw = Buffer.from(input);
  const end = raw.length - 22;
  const start = raw.readUInt32LE(end + 16);
  let row = start;
  while (row + 46 + raw.readUInt16LE(row + 28) < end) row += 46 + raw.readUInt16LE(row + 28);
  const local = raw.readUInt32LE(row + 42);
  const body = local + 30 + raw.readUInt16LE(local + 26);
  const packed = Buffer.concat([deflateRawSync(raw.subarray(body, start)), Buffer.alloc(+trailing)]);
  raw.writeUInt16LE(8, local + 8);
  raw.writeUInt16LE(8, row + 10);
  raw.writeUInt32LE(packed.length, local + 18);
  raw.writeUInt32LE(packed.length, row + 20);
  raw.writeUInt32LE(body + packed.length, end + 16);
  return Buffer.concat([raw.subarray(0, body), packed, raw.subarray(start)]);
}

test('ZIP32 validates directory, checksums and complete DEFLATE streams', async () => {
  const bytes = create().toBytes();
  const packed = compressLast(bytes);
  assert.deepEqual((await Kit.fromBytes(packed)).toBytes(), bytes);
  await assert.rejects(Kit.fromBytes(compressLast(bytes, true)), /DEFLATE/);
  await assert.rejects(Kit.fromBytes(bytes.slice(0, -1)));
  const broken = bytes.slice();
  broken[70] ^= 1;
  await assert.rejects(Kit.fromBytes(broken), /CRC/);
});
