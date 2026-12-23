# BRANDX SDK

**1.0.0** · BRANDX format 1.0 · 23 December 2026 · Viktor Donner

Read a brand kit, resolve its design tokens, inspect usage rules and write a new revision. Each SDK works independently and validates the package before exposing its contents. No account, external schema service or AI provider is required.

[Specification](https://github.com/vikdon/BrandX/tree/v1.0.0/spec) · [Kit collection](https://github.com/vikdon/BrandX-kits) · [Web editor](https://brandx.vikdon.com/editor/) · [Release history](CHANGELOG.md)

## Choose a language

| SDK | Runtime | Local package |
| --- | --- | --- |
| [PHP](php/README.md) | 64-bit PHP 8.2+ with DOM, JSON and zlib | `vikdon/brandx` via a Composer path repository or `php/autoload.php` |
| [JavaScript](javascript/README.md) | Node.js 22+ or modern browsers | `@vikdon/brandx` as ES modules with TypeScript declarations |
| [Python](python/README.md) | Python 3.10+ and jsonschema 4.18 to 4.x | `vikdon-brandx`, imported as `brandx` |

Install from the checkout using the per-language instructions. Package names identify the local manifests. No registry publication is assumed.

## Try it in a minute

From the repository root, run the commands for the language you use. Each program prints the same JSON fields for the included Fold Studio example.

```sh
php examples/brief.php
```

```sh
node examples/brief.mjs
```

```sh
python -m pip install ./python
python examples/brief.py
```

Pass a local kit path as the first argument to try another identity. For example, run `node examples/brief.mjs fixtures/brandx.brandx`. To work with the automotive campaign, download [Avenor Motors](https://raw.githubusercontent.com/vikdon/BrandX-kits/main/examples/avenor.brandx) and pass its local path.

The [examples](examples/) select colors, font bindings, logo references and available rules from Guidelines, Generative AI and Brand Compliance. They only print JSON. Review the data and rights before sharing a brief with a contractor or an AI service.

## Read the same value three ways

The included [BRANDX Core Kit](fixtures/brandx.brandx) binds the `primary` color role to the orange in the project mark. All three examples return `#FF601F`.

**PHP** · from a file in the repository root

```php
<?php
require __DIR__ . '/php/autoload.php';

$kit = Vikdon\BrandX\Kit::load(__DIR__ . '/fixtures/brandx.brandx');
echo $kit->color('primary')->hex;
```

**JavaScript** · from an ES module in the repository root

```js
import { readFile } from 'node:fs/promises';
import { Kit } from './javascript/index.js';

const kit = await Kit.fromBytes(await readFile('fixtures/brandx.brandx'));
console.log(kit.color('primary').hex);
```

**Python** · after local installation

```python
from brandx import Kit

kit = Kit.load("fixtures/brandx.brandx")
print(kit.color("primary")["hex"])
```

## Common operations

| Operation | PHP | JavaScript | Python |
| --- | --- | --- | --- |
| Read and validate bytes | `Kit::fromBytes` | `await Kit.fromBytes` | `Kit.from_bytes` |
| Create a minimal kit | `Kit::create` | `Kit.create` | `Kit.create` |
| Assemble payloads | `Kit::fromParts` | `Kit.fromParts` | `Kit.from_parts` |
| Inspect the identity | `brand()` | `brand` | `brand` |
| Get a resolved token | `token(ref)` | `token(ref)` | `token(ref)` |
| Read asset bytes | `asset(id)` | `asset(id)` | `asset(id)` |
| Read a module's rules | `rules(id)` | `rules(id)` | `rules(id)` |
| List uninterpreted modules | `opaque()` | `opaque` | `opaque` |
| Edit the brand record | `withBrand` | `withBrand` | `with_brand` |
| Export | `toBytes()` | `toBytes()` | `to_bytes()` |

All readers support stored and DEFLATE-compressed entries. Browsers need raw DEFLATE support for compressed kits. Writers produce stored ZIP entries. An unchanged round trip preserves payload bytes. Packaging metadata and compression can differ from the input.

An identity edit accepts a name, revision or description and a modification date. It returns a new kit. To change other parts, use the assembly API with updated payloads and a matching inventory. Never discard unknown extensions. A missing required capability stops import. Unknown optional modules remain opaque and block identity edits.

## Validation scope

The SDKs check the container, OPC relationships, JSON structure, asset records and signatures, the restricted SVG and LUT profiles, token types, module dependencies and references. A passing result says nothing about a particular campaign's approval or rendered appearance. Applications must implement the checks they support and identify everything that needs human review. Keep embedded text and URLs inert. Verify asset rights before use.

## Test interoperability

Run from the root with all three runtimes available. These commands exercise the language suites and every direction of creation and editing between the three SDKs.

```sh
python -m pip install ./python
python -m unittest discover -s python/tests -v
php php/tests/run.php
npm --prefix javascript test
python tests/interop.py
```

With a sibling checkout of [BrandX-kits](https://github.com/vikdon/BrandX-kits), run `python tests/interop.py ../BrandX-kits` to include its entire catalog. The optional directory must contain only valid kits. The local fixtures include an intentionally incompatible package to exercise required-module rejection.

## Licensing

© 2026 Viktor Donner. SDK source, bundled schemas and tests use the [MIT License](LICENSE-CODE). The top-level guide and original example material use [CC BY 4.0](LICENSE-DOCS). See the individual asset terms in each kit. The project fixture carries its DM font licenses in `assets/font-license.json`.
