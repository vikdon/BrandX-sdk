// Print a local JSON handoff for a designer. Never send or execute kit contents.
import { readFile } from 'node:fs/promises';
import { Kit } from '../javascript/index.js';

const path = process.argv[2] ?? new URL('../fixtures/studio.brandx', import.meta.url);
const kit = await Kit.fromBytes(await readFile(path));
const core = kit.core;
const active = new Set(kit.extensions.map(e => e.id).filter(id => !kit.opaque.includes(id)));
const sections = ['guidelines', 'generative-ai', 'brand-compliance'];
console.log(JSON.stringify({
  brand: kit.brand,
  colors: Object.fromEntries((core.colors ?? []).map(({role}) => [role, kit.color(role)])),
  fonts: Object.fromEntries((core.fonts ?? []).map(({role}) => [role, kit.font(role)])),
  logos: core.logos ?? [],
  rules: Object.fromEntries(sections.filter(id => active.has(id)).map(id => [id, kit.rules(id)])),
  uninterpreted: kit.opaque,
}, null, 2));
