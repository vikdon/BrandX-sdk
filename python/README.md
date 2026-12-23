# BRANDX for Python

Read, validate, edit and write [BRANDX 1.0](https://github.com/vikdon/BrandX/blob/v1.0.0/spec/core.md) kits offline. The `vikdon-brandx` distribution provides the `brandx` module for Python 3.10 and later. Its only direct runtime dependency is `jsonschema`. The wheel includes all three schemas.

## Install from [PyPI](https://pypi.org/project/vikdon-brandx/)

```sh
python -m pip install vikdon-brandx
```

## Read a kit

Download the [BRANDX Core Kit](https://raw.githubusercontent.com/vikdon/BrandX-kits/v1.0.0/examples/brandx.brandx) as `brandx.brandx` in your working directory.

```python
from brandx import Kit

kit = Kit.load("brandx.brandx")
print(kit.brand["name"])                 # BRANDX
print(kit.color("primary")["hex"])        # #FF601F
print(kit.font("heading")["weight"])     # 700
mark = kit.logo()                        # Original SVG bytes
print(kit.token("tokens/brandx.tokens.json#brand.orange")["type"])  # color
```

A successful load validates the ZIP container, OPC relationships, JSON, asset inventory, token graph and supported extension references. Both stored and DEFLATE archives are supported. The reader processes the archive in memory without extracting files or requesting external resources.

## Create and edit

```python
from brandx import Kit

original = Kit.create("sample-studio", "Sample Studio", "A. Designer", "2026-12-23")
edited = original.with_brand({"name": "Sample Works", "revision": "2"}, "2026-12-24")
data = edited.to_bytes()
assert Kit.from_bytes(data).brand["name"] == "Sample Works"
assert original.brand["name"] == "Sample Studio"

with open("sample-works.brandx", "xb") as output:
    output.write(data)
```

Pass a nonempty selection of `name`, `revision` and `description` to `with_brand` with a valid `YYYY-MM-DD` date. Choose the revision yourself. The brand ID stays fixed. The original kit and every payload other than `core.json` remain unchanged.

To assemble a complete kit, use `Kit.from_parts(parts)`. Supply a mapping of payload paths to bytes, including `core.json`. Exclude the three generated OPC items. An existing `manifest.json` must match the payloads exactly. If omitted, the SDK generates an inventory with optional 1.0 catalog modules. Include an explicit manifest for required or third-party modules.

## Data access

| Accessor | Result |
| --- | --- |
| `kit.core`, `kit.brand`, `kit.metadata`, `kit.manifest` | Copies of the corresponding JSON objects |
| `kit.assets`, `kit.extensions` | Asset records with provenance and rights, or manifest descriptors |
| `kit.part(path)`, `kit.asset(id)`, `kit.logo(role="primary")` | Uncompressed bytes addressed by payload path, asset ID or logo role |
| `kit.tokens`, `kit.token(full_ref)` | Map of full references to records with resolved `type` and `value` fields, or one record |
| `kit.color(role)` | Resolved DTCG object with its original color space and optional hex fallback |
| `kit.font(role)` | Resolved family name or ordered list, with optional weight |
| `kit.extension(id)`, `kit.rules(id)` | An active extension document or its ordered rules |
| `kit.opaque` | Sorted IDs of optional extensions that were preserved without interpretation |

JSON accessors return detached copies. Mutating a copy cannot change the validated kit. Token aliases, composite fields and numeric pointers resolve locally. The source documents keep their original references.

## Compatibility and errors

`Kit.to_bytes()` emits deterministic uncompressed ZIP records. It preserves original payload bytes and regenerates OPC metadata. A round trip can change the archive bytes.

`ValueError` signals invalid data, an unsupported required extension, an unavailable optional extension requested as a typed document, or a disallowed edit. A missing ID, role, part or token raises `KeyError`. File access errors propagate as `OSError`. Use `kit.part("extensions/future.json")` to retrieve opaque bytes when present. A kit with opaque extensions can be re-exported. The SDK blocks edits because it cannot verify references inside those extensions.

Asset inspection covers format signatures and the static SVG and LUT profiles. Your application remains responsible for media decoding, permissions, publisher verification, compliance decisions and human approvals. Treat strings from the kit as data.

## Test

From the root of a [source checkout](https://github.com/vikdon/BrandX-sdk), install and test the local package in a fresh virtual environment.

```sh
python -m pip install ./python
python -m unittest discover -s python/tests -v
```

The Python SDK and bundled schemas are distributed under the [MIT License](LICENSE). Individual kit assets retain their own licenses.
