// Adapter for interop.py. Write archives and diagnostics on separate channels.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { Kit } from '../javascript/index.js';

const [action, input, output] = process.argv.slice(2);
const date = '2026-12-23';
const load = async () => Kit.fromBytes(await readFile(input));

if (action === 'reject') {
  try {
    await load();
    throw new Error('Accepted incompatible document');
  } catch (error) {
    if (!/unsupported required/i.test(error.message)) throw error;
  }
} else {
  let kit;
  if (action === 'create') {
    kit = Kit.create('sample', 'Café', 'A. Designer', date);
  } else if (action === 'edit') {
    kit = (await load()).withBrand({ name: 'Fjord', revision: '2' }, date);
  } else if (action === 'read') {
    kit = await load();
    const assets = Object.fromEntries(kit.assets.map(({ id }) =>
      [id, createHash('sha256').update(kit.asset(id)).digest('hex')]));
    console.log(JSON.stringify({
      core: kit.core, tokens: Object.fromEntries(kit.tokens), assets,
      extensions: kit.extensions, opaque: kit.opaque
    }));
  } else {
    throw new Error('Invalid test action');
  }
  await writeFile(output, kit.toBytes(), { flag: 'wx' });
}
