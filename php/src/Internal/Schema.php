<?php
declare(strict_types=1);

namespace Vikdon\BrandX\Internal;

use InvalidArgumentException;
use stdClass;

/** Evaluates the Draft 2020-12 keywords in the three bundled BRANDX schemas only. */
final class Schema
{
    private static array $schemas = [];

    public static function validate(string $type, stdClass $document, string $path): void
    {
        if (!in_array($type, ['core', 'manifest', 'extensions'], true)) {
            throw new InvalidArgumentException('Unknown schema');
        }
        $schema = self::$schemas[$type] ??= json_decode(
            file_get_contents(dirname(__DIR__, 2) . "/schemas/$type.schema.json"), true, 128, JSON_THROW_ON_ERROR
        );
        self::visit($schema, $schema, $document, $path);
    }

    private static function matches(array $schema, array $branch, mixed $value, string $path): bool
    {
        try {
            self::visit($schema, $branch, $value, $path);
            return true;
        } catch (InvalidArgumentException) {
            return false;
        }
    }

    private static function visit(array $root, array $s, mixed $v, string $path, array &$seen = []): void
    {
        if (isset($s['$ref'])) {
            $key = substr($s['$ref'], strlen('#/$defs/'));
            self::visit($root, $root['$defs'][$key], $v, $path, $seen);
            return;
        }
        $ok = match ($s['type'] ?? null) {
            null => true,
            'object' => $v instanceof stdClass,
            'array' => is_array($v),
            'string' => is_string($v),
            'number' => is_int($v) || is_float($v),
            'integer' => is_int($v) || (is_float($v) && floor($v) === $v),
            'boolean' => is_bool($v),
            default => false,
        };
        if (!$ok || (isset($s['const']) && $s['const'] !== $v)
            || (isset($s['enum']) && !in_array($v, $s['enum'], true))) {
            throw new InvalidArgumentException("$path has an invalid type or value");
        }
        if (is_string($v)) {
            $length = preg_match_all('/./us', $v);
            if ($length < ($s['minLength'] ?? 0) || $length > ($s['maxLength'] ?? PHP_INT_MAX)
                || (isset($s['pattern']) && preg_match('~' . $s['pattern'] . '~u', $v) !== 1)) {
                throw new InvalidArgumentException("$path is outside the permitted string format");
            }
            if (($s['format'] ?? '') === 'date') {
                [$year, $month, $day] = array_map('intval', explode('-', $v));
                if (!checkdate($month, $day, $year)) {
                    throw new InvalidArgumentException("$path must be a calendar date");
                }
            }
        } elseif (is_int($v) || is_float($v)) {
            if ($v < ($s['minimum'] ?? -INF) || $v > ($s['maximum'] ?? INF)) {
                throw new InvalidArgumentException("$path is outside the permitted number range");
            }
        } elseif (is_array($v)) {
            if (count($v) < ($s['minItems'] ?? 0) || count($v) > ($s['maxItems'] ?? PHP_INT_MAX)) {
                throw new InvalidArgumentException("$path has an invalid list length");
            }
            $contains = !isset($s['contains']);
            foreach ($v as $i => $item) {
                if (isset($s['items'])) {
                    self::visit($root, $s['items'], $item, $path . "[$i]");
                }
                $contains = $contains || self::matches($root, $s['contains'], $item, $path);
            }
            if (!$contains || (!empty($s['uniqueItems']) && count(array_unique($v)) !== count($v))) {
                throw new InvalidArgumentException("$path contains duplicate or missing entries");
            }
        } elseif ($v instanceof stdClass) {
            $fields = get_object_vars($v);
            if (count($fields) < ($s['minProperties'] ?? 0) || count($fields) > ($s['maxProperties'] ?? PHP_INT_MAX)) {
                throw new InvalidArgumentException("$path has an invalid field count");
            }
            foreach ($s['required'] ?? [] as $key) {
                if (!property_exists($v, $key)) {
                    throw new InvalidArgumentException("$path requires $key");
                }
            }
            foreach ($v as $key => $child) {
                $childPath = $path . '.' . preg_replace('/[^a-zA-Z0-9._-]/', '?', substr((string)$key, 0, 80));
                if (isset($s['propertyNames'])) {
                    self::visit($root, $s['propertyNames'], (string)$key, $childPath);
                }
                $rule = $s['properties'][$key] ?? $s['additionalProperties'] ?? null;
                if ($rule === false) {
                    throw new InvalidArgumentException("$childPath is not allowed");
                }
                if ($rule !== null) {
                    $seen[$key] = true;
                    if (is_array($rule)) {
                        self::visit($root, $rule, $child, $childPath);
                    }
                }
            }
        }
        if (isset($s['oneOf'])) {
            $count = 0;
            foreach ($s['oneOf'] as $branch) {
                $count += (int)self::matches($root, $branch, $v, $path);
            }
            if ($count !== 1) {
                throw new InvalidArgumentException("$path must match exactly one permitted structure");
            }
        }
        foreach ($s['allOf'] ?? [] as $branch) {
            self::visit($root, $branch, $v, $path, $seen);
        }
        if (isset($s['if']) && self::matches($root, $s['if'], $v, $path)) {
            self::visit($root, $s['then'], $v, $path, $seen);
        }
        if (($s['unevaluatedProperties'] ?? true) === false && $v instanceof stdClass
            && array_diff_key(get_object_vars($v), $seen)) {
            throw new InvalidArgumentException("$path contains an unsupported field");
        }
    }
}
