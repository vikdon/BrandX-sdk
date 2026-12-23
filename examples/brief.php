<?php
declare(strict_types=1);

// Print a local JSON handoff for a designer. Never send or execute kit contents.
use Vikdon\BrandX\Kit;

require __DIR__ . '/../php/autoload.php';

$kit = Kit::load($argv[1] ?? __DIR__ . '/../fixtures/studio.brandx');
$core = $kit->core();
$active = array_diff(array_column($kit->extensions(), 'id'), $kit->opaque());
$colors = $fonts = $rules = [];
foreach ($core->colors ?? [] as $row) {
    $colors[$row->role] = $kit->color($row->role);
}
foreach ($core->fonts ?? [] as $row) {
    $fonts[$row->role] = $kit->font($row->role);
}
foreach (['guidelines', 'generative-ai', 'brand-compliance'] as $id) {
    if (in_array($id, $active, true)) {
        $rules[$id] = $kit->rules($id);
    }
}
echo json_encode([
    'brand' => $kit->brand(),
    'colors' => (object)$colors,
    'fonts' => (object)$fonts,
    'logos' => $core->logos ?? [],
    'rules' => (object)$rules,
    'uninterpreted' => $kit->opaque(),
], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR), PHP_EOL;
