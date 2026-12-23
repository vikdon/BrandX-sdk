<?php
declare(strict_types=1);

namespace Vikdon\BrandX\Internal;

use InvalidArgumentException;
use stdClass;

final class Validator
{
    private static function check(bool $valid, string $message): void
    {
        if (!$valid) {
            throw new InvalidArgumentException($message);
        }
    }

    private static function index(array $entries, string $field): array
    {
        $map = [];
        foreach ($entries as $entry) {
            $key = $entry->{$field};
            self::check(!isset($map[$key]), "Duplicate $field");
            $map[$key] = $entry;
        }
        return $map;
    }

    public static function read(array $parts): array
    {
        $types = Package::inspect($parts);
        $total = 0;
        $docs = $tokenDocs = $assets = $modules = [];
        foreach ($parts as $name => $bytes) {
            if (str_ends_with($name, '.json')) {
                $total += strlen($bytes);
                self::check($total <= 16 * 1048576, 'Combined JSON size exceeds 16 MiB');
                $docs[$name] = Json::document($bytes, $name);
            }
            if (str_starts_with($name, 'assets/')) {
                Assets::check($name, $bytes);
                $assets[$name] = $types[$name];
            } elseif (str_starts_with($name, 'tokens/')) {
                $tokenDocs[$name] = $docs[$name];
            } elseif (str_starts_with($name, 'extensions/')) {
                $modules[substr($name, 11, -5)] = $docs[$name];
            }
        }
        $manifest = $docs['manifest.json'];
        Schema::validate('manifest', $manifest, 'manifest.json');
        $inventory = self::index($manifest->parts, 'path');
        unset($types['manifest.json']);
        self::check(count($types) === count($inventory), 'Manifest item count mismatch');
        foreach ($types as $name => $type) {
            self::check(($inventory[$name]->mediaType ?? null) === $type, "Inventory mismatch for $name");
        }
        $tokens = Tokens::resolve($tokenDocs);
        $effective = array_map(static fn(array $token) => $token['type'], $tokens);
        $core = $docs['core.json'];
        Schema::validate('core', $core, 'core.json');
        $records = self::index($core->assets ?? [], 'id');
        $paths = self::index($core->assets ?? [], 'path');
        self::check(count($paths) === count($assets) && !array_diff_key($paths, $assets), 'Asset inventory mismatch');
        $media = [];
        foreach ($records as $id => $record) {
            $media[$id] = $assets[$record->path];
        }
        foreach (['logos', 'fonts', 'colors'] as $group) {
            foreach (self::index($core->{$group} ?? [], 'role') as $entry) {
                if (isset($entry->asset)) {
                    $prefix = $group === 'logos' ? 'image/' : 'font/';
                    self::check(str_starts_with($media[$entry->asset] ?? '', $prefix), 'Invalid asset for ' . $entry->role);
                }
                foreach (['token'=>'color', 'family'=>'fontFamily', 'weight'=>'fontWeight'] as $field => $kind) {
                    if (isset($entry->{$field})) {
                        self::check(($effective[$entry->{$field}] ?? null) === $kind, "Missing or invalid $field");
                    }
                }
            }
        }
        $opaque = self::extensions($manifest, $modules, $effective, $media);
        return [$core, $manifest, $tokens, $opaque, $modules, $records];
    }

    private static function extensions(stdClass $manifest, array $modules, array $types, array $media): array
    {
        $remaining = self::index($manifest->extensions, 'id');
        self::check(count($modules) === count($remaining) && !array_diff_key($modules, $remaining),
            'Extension inventory mismatch');
        $active = $opaque = [];
        while ($remaining) {
            $progress = false;
            foreach ($remaining as $id => $descriptor) {
                $deps = $descriptor->dependencies;
                if (array_intersect_key($remaining, array_flip($deps))) {
                    continue;
                }
                $doc = $modules[$id];
                self::check(($doc->id ?? null) === $id && ($doc->version ?? null) === $descriptor->version,
                    "Module envelope mismatch for $id");
                $known = isset(Extensions::DEPENDENCIES[$id]) && $descriptor->version === '1.0';
                if ($known) {
                    $required = Extensions::DEPENDENCIES[$id];
                    sort($required, SORT_STRING);
                    sort($deps, SORT_STRING);
                    self::check($deps === $required, "Wrong dependencies for $id");
                    Schema::validate('extensions', $doc, "extensions/$id.json");
                }
                self::check(!array_diff($deps, array_keys($modules)), "Missing dependency for $id");
                if ($known && !array_diff($deps, array_keys($active))) {
                    $active[$id] = $doc;
                } elseif ($descriptor->required) {
                    throw new InvalidArgumentException("Unsupported required extension or dependency: $id");
                } else {
                    $opaque[] = $id;
                }
                unset($remaining[$id]);
                $progress = true;
            }
            self::check($progress, 'Cyclic extension dependencies');
        }
        Extensions::check($active, $types, $media);
        sort($opaque, SORT_STRING);
        return $opaque;
    }
}
