<?php
declare(strict_types=1);

use Vikdon\BrandX\Kit;

require __DIR__ . '/../php/autoload.php';

[, $action, $input, $output] = $argv;
$date = '2026-12-23';

switch ($action) {
    case 'reject':
        try {
            Kit::load($input);
            throw new RuntimeException('Accepted incompatible document');
        } catch (InvalidArgumentException $error) {
            if (!preg_match('/unsupported required/i', $error->getMessage())) {
                throw $error;
            }
        }
        exit(0);
    case 'create':
        $kit = Kit::create('sample', 'Café', 'A. Designer', $date);
        break;
    case 'edit':
        $kit = Kit::load($input)->withBrand(['name' => 'Fjord', 'revision' => '2'], $date);
        break;
    case 'read':
        $kit = Kit::load($input);
        $assets = [];
        foreach ($kit->assets() as $asset) {
            $assets[$asset->id] = hash('sha256', $kit->asset($asset->id));
        }
        echo json_encode([
            'core' => $kit->core(),
            'tokens' => (object)$kit->tokens(),
            'assets' => (object)$assets,
            'extensions' => $kit->extensions(),
            'opaque' => $kit->opaque(),
        ], JSON_THROW_ON_ERROR);
        break;
    default:
        throw new InvalidArgumentException('Invalid test action');
}

$file = fopen($output, 'xb');
$bytes = $kit->toBytes();
if (!$file || fwrite($file, $bytes) !== strlen($bytes)) {
    throw new RuntimeException('Cannot write test output');
}
fclose($file);
