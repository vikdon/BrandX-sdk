# BRANDX for PHP

**vikdon/brandx 1.0.1** · PHP 8.2+ (64-bit) · Viktor Donner

Read and write [BRANDX 1.0](https://github.com/vikdon/BrandX/blob/v1.0.0/spec/core.md) packages in PHP. The library uses DOM, JSON and zlib. It has no third-party PHP runtime dependencies. The schemas and all 25 extension profiles ship with the library.

## Install from [Packagist](https://packagist.org/packages/vikdon/brandx)

```sh
composer require vikdon/brandx
```

The [PHP distribution](https://github.com/vikdon/BrandX-php) packages this library for Composer. Download the [BRANDX Core Kit](https://raw.githubusercontent.com/vikdon/BrandX-kits/v1.0.0/examples/brandx.brandx) as `brandx.brandx` beside the script in your application root.

```php
<?php
declare(strict_types=1);

use Vikdon\BrandX\Kit;

require __DIR__ . '/vendor/autoload.php';

$kit = Kit::load(__DIR__ . '/brandx.brandx');
echo $kit->brand()->name, PHP_EOL;             // BRANDX
echo $kit->color('primary')->hex, PHP_EOL;     // #FF601F
echo $kit->font('heading')->weight, PHP_EOL;   // 700
$mark = $kit->logo();                          // Original SVG bytes
```

## Develop from a source checkout

For standalone use, keep the `php/` directory intact and load `php/autoload.php` from the repository root. The included sample resides at `fixtures/brandx.brandx`.

### Local Composer repository

With a local checkout next to your app, merge these keys into your application's `composer.json`. Adjust the relative path if necessary. Pin the checkout to the matching release before assigning its version.

```json
{
  "repositories": [
    {
      "type": "path",
      "url": "../BrandX-sdk/php",
      "options": {
        "symlink": false,
        "versions": {"vikdon/brandx": "1.0.1"}
      }
    }
  ],
  "require": {"vikdon/brandx": "1.0.1"}
}
```

Run `composer update vikdon/brandx` in an existing project with a lock file, or `composer install` for a new project. Load `vendor/autoload.php` in that application.

## Create and edit

```php
$kit = Kit::create('sample-studio', 'Sample Studio', 'A. Designer', '2026-12-23');
$updated = $kit->withBrand(['name' => 'Sample Works', 'revision' => '2'], '2026-12-24');
$bytes = $updated->toBytes();
$check = Kit::fromBytes($bytes);
echo $check->brand()->name;  // Sample Works
```

Load a local file with `Kit::load($path)`. Use `Kit::fromBytes($bytes)` for a binary string from another transport. Both validate before returning a kit. To assemble a kit, pass an associative array of exact payload paths to byte strings to `Kit::fromParts($parts)`. Include `core.json` and omit the generated OPC items. When `manifest.json` is absent, known 1.0 modules are inferred as optional. Supply the manifest to require a module or preserve a future version.

Call `withBrand` with a nonempty selection of `name`, `revision` and `description`. Specify the modification date as `YYYY-MM-DD`. The ID is stable. Choose the revision explicitly when the content changes. The method returns a new validated kit and preserves every other payload.

## Accessors

| Method | Result |
| --- | --- |
| `brand()`, `metadata()`, `core()`, `manifest()` | Detached JSON objects as `stdClass` |
| `extensions()`, `assets()` | Lists of descriptors or asset records including rights |
| `part($path)`, `asset($id)`, `logo($role = 'primary')` | Exact payload bytes |
| `tokens()`, `token($ref)` | Map of full references to resolved records or one associative record with `type` and `value` |
| `color($role)`, `font($role)` | Color object or family and optional weight |
| `extension($id)`, `rules($id)` | Active module or ordered list of rule objects |
| `opaque()` | List of optional extensions that were preserved without interpretation |
| `toBytes()` | Deterministic stored ZIP with regenerated OPC metadata |

For example, `$kit->token('tokens/brandx.tokens.json#brand.orange')['value']->hex` reads the project orange in the BRANDX example. The exact role names in a different kit are listed in `$kit->core()`.

## Error handling and limits

Catch `InvalidArgumentException` for failed validation and unsupported edits, `OutOfBoundsException` for missing lookups, and `RuntimeException` for local loading errors. Unsupported required modules stop import. A kit with an unknown optional module can be re-exported unchanged. Edits are blocked to protect opaque references.

The reader checks ZIP bounds, OPC metadata, JSON, tokens, asset signatures, supported module schemas and cross-references. It performs no extraction, media playback, remote fetching or rights verification. Choose file paths inside your application and set a request limit appropriate to your PHP memory allocation. Large kits require memory for both input and decoded data.

Run `php php/tests/run.php` from the repository root to test the local source.
