<?php
declare(strict_types=1);

use Vikdon\BrandX\Kit;

require dirname(__DIR__) . '/autoload.php';

const FIX = __DIR__ . '/../../fixtures/';
// The default of PHP. Some test environments remove the limit and hide a memory problem.
ini_set('memory_limit', '128M');
$passed = 0;
function check(bool $value, string $test): void
{
    global $passed;
    if (!$value) {
        throw new RuntimeException("Failed: $test");
    }
    ++$passed;
}
function rejects(callable $fn, string $test): void
{
    try {
        $fn();
    } catch (InvalidArgumentException|OutOfBoundsException $e) {
        check(true, $test);
        return;
    }
    throw new RuntimeException("Accepted invalid input: $test");
}
function payloads(Kit $kit): array
{
    $parts = ['manifest.json' => $kit->part('manifest.json')];
    foreach ($kit->manifest()->parts as $entry) {
        $parts[$entry->path] = $kit->part($entry->path);
    }
    return $parts;
}
$bytes = file_get_contents(FIX . 'brandx.brandx');
$kit = Kit::fromBytes($bytes);
check($kit->brand()->name === 'BRANDX' && count($kit->tokens()) === 36, 'read identity and tokens');
check($kit->color('primary')->hex === '#FF601F', 'resolve color');
check($kit->font('body')->weight === 400 && $kit->font('heading')->weight === 700, 'font binding');
check(str_starts_with($kit->logo(), '<svg') && $kit->logo() === $kit->asset('brandx-mark'), 'logo bytes');
check($kit->toBytes() === $bytes, 'reference archive round trip');
$copy = $kit->core();
$copy->assets[0]->rights->holder = 'Other';
$token = $kit->token('tokens/brandx.tokens.json#brand.orange');
$token['value']->hex = '#000000';
check($kit->assets()[0]->rights->holder !== 'Other' && $kit->color('primary')->hex === '#FF601F', 'detached records');
rejects(fn() => $kit->color('missing'), 'unknown color');
rejects(fn() => $kit->asset('../'), 'unknown asset');
rejects(fn() => $kit->withBrand(['id'=>'other'], '2026-12-23'), 'immutable identity');
rejects(fn() => $kit->withBrand(['name'=>' '], '2026-12-23'), 'blank name');
rejects(fn() => $kit->withBrand(['revision'=>'2'], '2026-02-29'), 'impossible date');
$studio = Kit::load(FIX . 'studio.brandx');
check(count($studio->extensions()) === 25 && $studio->opaque() === [], 'supported catalog');
check(count($studio->rules('brand-compliance')) === 2, 'compliance rules');
$edited = $studio->withBrand(['name'=>'Atelier Étoile', 'revision'=>'2'], '2026-12-23');
$restored = Kit::fromBytes($edited->toBytes());
check($restored->brand()->name === 'Atelier Étoile' && $studio->brand()->name !== 'Atelier Étoile', 'immutable edit');
check(array_diff_assoc(payloads($studio), payloads($restored)) === ['core.json'=>$studio->part('core.json')], 'payload preservation');
$parts = payloads($studio);
unset($parts['manifest.json']);
check(count(Kit::fromParts($parts)->extensions()) === 25, 'inferred inventory');
$parts['extensions/video.json'] = '{}';
rejects(fn() => Kit::fromParts($parts), 'broken module');
$minimal = Kit::create('studio', 'Studio', 'B. Designer', '2026-12-23');
check(Kit::fromBytes($minimal->toBytes())->brand()->id === 'studio', 'minimal kit');
$base = ['core.json'=>$minimal->part('core.json')];
foreach (['{"a":1,"\\u0061":2}', '{"a":1e9999}', '{"n":9007199254740992}', '[2]'] as $value) {
    $core = json_decode($base['core.json']);
    $core->assets = [['id'=>'data', 'path'=>'assets/doc.json', 'source'=>'Test',
                     'rights'=>['holder'=>'Test', 'license'=>'CC0-1.0']]];
    rejects(fn() => Kit::fromParts(['core.json'=>json_encode($core), 'assets/doc.json'=>$value]), 'invalid JSON asset');
}
rejects(fn() => Kit::fromParts($base + ['tokens/test.tokens.json'=>'{"a":{"$value":"{a}"}}']), 'token cycle');
rejects(fn() => Kit::fromParts($base + ['assets/../file.json'=>'{}']), 'invalid path');
rejects(fn() => Kit::fromBytes($bytes . 'x'), 'trailing byte');
rejects(fn() => Kit::fromBytes(str_replace('DM Sans', 'DM Sand', $bytes)), 'corrupted payload');
rejects(fn() => Kit::load(FIX . 'unsupported-required.brandx'), 'required unknown extension');
check(Kit::load(FIX . 'brandx.brandx')->toBytes() === $bytes, 'load keeps every byte');
// Longer than one read block, and larger than the format allows. The second file is sparse.
$temporary = tempnam(sys_get_temp_dir(), 'brandx');
try {
    $long = payloads($kit);
    $long['assets/dm-mono-regular.woff2'] .= random_bytes(3000000);
    $written = Kit::fromParts($long)->toBytes();
    file_put_contents($temporary, $written);
    check(strlen($written) > 2 * 1048576 && Kit::load($temporary)->toBytes() === $written, 'load several blocks');
    $file = fopen($temporary, 'wb');
    ftruncate($file, 260 * 1048576 + 1);
    fclose($file);
    rejects(fn() => Kit::load($temporary), 'file above the size limit');
} finally {
    unlink($temporary);
}
$future = file_get_contents(FIX . 'unsupported-required.brandx');
$raw = Vikdon\BrandX\Internal\Package::read($future);
$manifest = json_decode($raw['manifest.json']);
$manifest->extensions[0]->required = false;
$raw['manifest.json'] = json_encode($manifest);
$opaque = Kit::fromParts($raw);
check($opaque->opaque() === ['future'] && $opaque->part('extensions/future.json') === $raw['extensions/future.json'], 'preserve opaque');
rejects(fn() => $opaque->extension('future'), 'unknown extension lookup');
rejects(fn() => $opaque->withBrand(['name'=>'Studio'], '2026-12-23'), 'opaque edit');
$mark = $kit->logo();
$rawKit = payloads($kit);
$rawKit['assets/brandx-mark.svg'] = str_replace('/>', ">\n </path>", $mark);
check(Kit::fromParts($rawKit)->brand()->id === 'brandx', 'static SVG whitespace');
$rawKit['assets/brandx-mark.svg'] = str_replace('<svg ', '<!DOCTYPE svg><svg ', $mark);
rejects(fn() => Kit::fromParts($rawKit), 'reject XML declarations outside profile');
$png = "\x89PNG\r\n\x1a\n" . 'abcdef';
rejects(fn() => Vikdon\BrandX\Internal\Assets::check('assets/example.png', $png), 'PNG needs an IHDR');
$lut = "LUT_3D_SIZE 2\n" . str_repeat("0.0 0.0 0.0\n", 8);
Vikdon\BrandX\Internal\Assets::check('assets/example.cube', $lut);
rejects(fn() => Vikdon\BrandX\Internal\Assets::check('assets/bad.cube', str_replace("\n", "\r", $lut)), 'invalid LUT line break');
rejects(fn() => Vikdon\BrandX\Internal\Assets::check('assets/bad.cube', '#' . str_repeat('a', 1023) . "\n" . $lut), 'oversized LUT line');
$large = "LUT_3D_SIZE 65\n" . str_repeat("0.0 0.0 0.0\n", 65 ** 3);
Vikdon\BrandX\Internal\Assets::check('assets/example.cube', $large);
$rawKit = payloads($kit);
$rawKit['assets/identity.json'] = '{"\u0000data":1}';
check(Kit::fromParts($rawKit)->part('assets/identity.json') === $rawKit['assets/identity.json'], 'preserve inert JSON');
echo "OK  $passed PHP checks\n";
