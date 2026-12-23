# BRANDX for JavaScript

**@vikdon/brandx 1.0.0 · BRANDX 1.0 · 23 December 2026 · Viktor Donner**

Read and write `.brandx` files in Node.js 22+ and modern browsers. The same ES
module works in both environments. It includes TypeScript declarations, the
three validation schemas, all 25 catalog modules and a reader for the 13
supported design token types. There are no package dependencies.

## Install from [npm](https://www.npmjs.com/package/@vikdon/brandx)

```sh
npm install @vikdon/brandx
```

Download the [BRANDX Core Kit](https://raw.githubusercontent.com/vikdon/BrandX-kits/v1.0.0/examples/brandx.brandx) as `brandx.brandx`. Save the example as `preview.mjs` in the same directory and run `node preview.mjs` there. It writes a new file and refuses to overwrite an existing one.

```js
import { readFile, writeFile } from 'node:fs/promises';
import { Kit } from '@vikdon/brandx';

const kit = await Kit.fromBytes(await readFile('brandx.brandx'));
console.log(kit.brand.name);             // BRANDX
console.log(kit.color('primary').hex);   // #FF601F
console.log(kit.font('body').weight);    // 400
console.log(kit.logo().byteLength);      // 852

const updated = kit.withBrand(
  { name: 'BRANDX Preview', revision: '2' }, '2026-12-23'
);
await writeFile('preview.brandx', updated.toBytes(), { flag: 'wx' });
```

## Read a local file in the browser

Serve `index.js` and `src/` from `node_modules/@vikdon/brandx/` together under `/brandx/` on your origin. The
example reads a file chosen by the visitor. The SDK makes no network requests
for schemas, linked resources or kit contents. The browser needs ES modules,
`structuredClone`, and for compressed files, `DecompressionStream('deflate-raw')`.

```html
<input id="file" type="file" accept=".brandx">
<output id="summary"></output>
<script type="module">
  import { Kit } from '/brandx/index.js';

  const summary = document.querySelector('#summary');
  document.querySelector('#file').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 260 * 1024 ** 2) throw new Error('Archive exceeds 260 MiB.');
      const kit = await Kit.fromBytes(await file.arrayBuffer());
      summary.textContent = [
        kit.brand.name,
        kit.tokens.size + ' tokens',
        kit.opaque.length + ' unsupported modules'
      ].join(' · ');
    } catch (error) {
      summary.textContent = error.message;
    }
  });
</script>
```

## Build and inspect a kit

```js
import { Kit } from '@vikdon/brandx';

const draft = Kit.create('oak', 'Oak', 'Example Studio', '2026-12-23');
const parts = new Map([
  ['core.json', draft.part('core.json')]
]);
const restored = Kit.fromParts(parts);
const bytes = restored.toBytes();
```

| Operation | Result |
| --- | --- |
| `await Kit.fromBytes(bytes)` | Validates a complete ZIP/OPC package supplied as a `Uint8Array`, Node `Buffer` or `ArrayBuffer`. |
| `Kit.create(id, name, author, modified, revision = '1')` | Creates a minimal validated kit. Use a lowercase slug for the ID, a string for the revision and a calendar date in `YYYY-MM-DD` form. |
| `Kit.fromParts(map)` | Validates a `Map<string, Uint8Array>` containing `core.json` and all other payloads except the three OPC metadata items. A supplied `manifest.json` must match exactly. If omitted, the SDK infers optional 1.0 catalog modules. Supply an explicit manifest for required, third-party or future modules. |
| `kit.brand`, `kit.metadata`, `kit.core`, `kit.manifest` | Copies of the brand record, metadata, complete Core document and manifest. |
| `kit.assets`, `kit.extensions`, `kit.opaque` | Arrays of asset records, extension descriptors and uninterpreted module IDs. |
| `kit.tokens`, `kit.token(ref)` | Resolved map keyed by complete references, or one `{ type, value }` pair. Try `tokens/brandx.tokens.json#brand.orange` with the BRANDX fixture. |
| `kit.color(role)`, `kit.font(role)` | Resolved DTCG color, or a family and optional weight. Available roles are listed in `kit.core`. |
| `kit.asset(id)`, `kit.logo(role = 'primary')`, `kit.part(path)` | A new `Uint8Array` of the asset, mapped logo or exact payload. Part paths exclude generated OPC items. |
| `kit.extension(id)`, `kit.rules(id)` | A supported module's JSON object or its rules. Try `kit.rules('guidelines')` on `studio.brandx`. |
| `kit.withBrand(changes, modified)` | New validated kit. Pass a nonempty subset of `name`, `revision` and `description`. The caller chooses the revision. The original remains intact. |
| `kit.toBytes()` | A deterministic stored ZIP32 archive as a new `Uint8Array`. The container can change while the payload bytes stay identical. |

## Validation and handling

All lookups use exact names. Missing records and invalid input throw errors.
`Kit.fromBytes` reports errors through its returned promise. Unsupported required
extensions stop import. Unsupported optional modules remain byte-for-byte
intact through export. Check `kit.opaque` before using the kit. The SDK refuses
to interpret those modules or edit a kit carrying them through `withBrand`.

The SDK validates archive structure, OPC relationships, JSON, tokens, asset
inventories and extension references. It checks media signatures and the
restricted SVG and LUT profiles. It does not render media, execute rules, grant
rights, install fonts or verify the publisher. Treat returned text and assets
as untrusted. Check permission and use a suitable decoder before rendering.
The implementation works in memory. Apply a smaller file limit in constrained
environments and use a worker for large files in a browser.

## Tests

For local development, install the `javascript` directory from a [source checkout](https://github.com/vikdon/BrandX-sdk) with `npm install /path/to/BrandX-sdk/javascript`. Run `npm test` from the repository's `javascript` directory. The tests read the
shared `../fixtures/` files and require no dependency install.

[Format specification](https://github.com/vikdon/BrandX/blob/v1.0.0/spec/core.md) · [MIT license](LICENSE)
