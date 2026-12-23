<?php

declare(strict_types=1);

namespace Vikdon\BrandX\Internal;

use InvalidArgumentException;
use stdClass;

/** BRANDX 1.0 profile of DTCG 2025.10. All alias lookups are document-local. */
final class Tokens
{
    private const MAX_TOKENS = 16384;
    private const MAX_PATH = 1024;
    private const NAME = '/\A[A-Za-z0-9_-]+\z/';
    private const TYPES = [
        'color', 'dimension', 'fontFamily', 'fontWeight', 'duration', 'cubicBezier',
        'number', 'strokeStyle', 'border', 'transition', 'shadow', 'gradient', 'typography',
    ];
    private const WEIGHTS = [
        'thin', 'hairline', 'extra-light', 'ultra-light', 'light', 'normal', 'regular',
        'book', 'medium', 'semi-bold', 'demi-bold', 'bold', 'extra-bold', 'ultra-bold',
        'black', 'heavy', 'extra-black', 'ultra-black',
    ];

    /** @var array<string|int, array{?string, mixed, bool}> Type, raw value, has a literal $value field. */
    private array $entries = [];
    /** @var array<string|int, array{type:string, value:mixed}> */
    private array $results = [];
    private int $budget = 100000;

    private function __construct(private readonly string $part, private readonly int $remaining)
    {
    }

    /**
     * @param array<string, stdClass> $documents Token documents, keyed by package path.
     * @return array<string, array{type:string, value:mixed}> Full references and resolved values.
     */
    public static function resolve(array $documents): array
    {
        $output = [];
        foreach ($documents as $part => $document) {
            self::ensure(is_string($part), 'Invalid token part name');
            $resolver = new self($part, self::MAX_TOKENS - count($output));
            try {
                $resolver->collect($document, '', null, 1);
                $resolver->evaluate();
                foreach ($resolver->entries as $path => $_) {
                    $output[$part . '#' . $path] = $resolver->results[$path];
                }
            } catch (InvalidArgumentException $e) {
                throw new InvalidArgumentException($part . ': ' . $e->getMessage(), 0, $e);
            }
        }
        return $output;
    }

    private static function ensure(bool $condition, string $message): void
    {
        if (!$condition) {
            throw new InvalidArgumentException($message);
        }
    }

    private function collect(mixed $node, string $path, ?string $type, int $depth): void
    {
        self::ensure(--$this->budget >= 0 && $depth <= 64, 'Token document exceeds JSON limits');
        self::ensure(strlen($this->part) + 1 + strlen($path) <= self::MAX_PATH, 'Token reference too long');
        self::ensure($node instanceof stdClass, "$path: expected a group or token");
        $fields = (array) $node;
        if (array_key_exists('$type', $fields)) {
            $type = $fields['$type'];
            self::ensure(in_array($type, self::TYPES, true), "$path: invalid token type");
        }
        if (array_key_exists('$description', $fields)) {
            self::ensure(is_string($fields['$description']), "$path: invalid description");
        }
        if (array_key_exists('$deprecated', $fields)) {
            $deprecated = $fields['$deprecated'];
            self::ensure(is_string($deprecated) || is_bool($deprecated), "$path: invalid deprecation value");
        }
        unset($fields['$type'], $fields['$description'], $fields['$deprecated']);
        $hasValue = array_key_exists('$value', $fields);
        if ($hasValue || array_key_exists('$ref', $fields)) {
            self::ensure($path !== '' && count($fields) === 1, "$path: invalid token fields");
            self::ensure(count($this->entries) < $this->remaining, 'Too many tokens');
            $this->entries[$path] = [$type, $hasValue ? $fields['$value'] : (object) $fields, $hasValue];
            return;
        }
        self::ensure($fields !== [], "$path: empty token group");
        foreach ($fields as $key => $child) {
            // PHP converts decimal object keys to integers when casting to an array.
            $name = (string) $key;
            self::ensure(preg_match(self::NAME, $name) === 1, "$path: invalid token or group name");
            $this->collect($child, $path === '' ? $name : "$path.$name", $type, $depth + 1);
        }
    }

    /** @return array{string, list<string>}|null Target token path and optional component steps. */
    private static function reference(mixed $value): ?array
    {
        $steps = [];
        if (is_string($value) && strpbrk($value, '{}') !== false) {
            self::ensure(strlen($value) <= self::MAX_PATH && $value[0] === '{' && str_ends_with($value, '}'),
                'Malformed token alias');
            $names = explode('.', substr($value, 1, -1));
        } elseif ($value instanceof stdClass && property_exists($value, '$ref')) {
            $ref = $value->{'$ref'};
            self::ensure(count((array) $value) === 1 && is_string($ref)
                && strlen($ref) <= self::MAX_PATH && str_starts_with($ref, '#/'), 'Expected a local $ref');
            $parts = explode('/', substr($ref, 2));
            $at = array_search('$value', $parts, true);
            self::ensure($at !== false && $at > 0, 'Pointer must address a token value');
            $names = array_slice($parts, 0, $at);
            $steps = array_slice($parts, $at + 1);
        } else {
            return null;
        }
        foreach ($names as $name) {
            self::ensure(preg_match(self::NAME, $name) === 1, 'Invalid reference path');
        }
        return [implode('.', $names), $steps];
    }

    /** Scan nested composite values before resolving any aliases. */
    private function targets(mixed $raw): array
    {
        $targets = [];
        $stack = [$raw];
        while ($stack !== []) {
            self::ensure(--$this->budget >= 0, 'Token document exceeds JSON limits');
            $value = array_pop($stack);
            $ref = self::reference($value);
            if ($ref !== null) {
                $targets[$ref[0]] = true;
            } elseif ($value instanceof stdClass || is_array($value)) {
                foreach ($value as $item) {
                    $stack[] = $item;
                }
            }
        }
        return array_keys($targets);
    }

    /** Process each definition once, including unused tokens and long forward chains. */
    private function evaluate(): void
    {
        $pending = $users = $ready = [];
        foreach ($this->entries as $path => [, $raw]) {
            $targets = $this->targets($raw);
            foreach ($targets as $target) {
                self::ensure(isset($this->entries[$target]), "$path: unknown token $target");
                $users[$target][] = $path;
            }
            $pending[$path] = count($targets);
            if (!$targets) {
                $ready[] = $path;
            }
        }
        for ($i = 0; $i < count($ready); ++$i) {
            $path = $ready[$i];
            [$type, $raw] = $this->entries[$path];
            try {
                $this->results[$path] = $this->read($type, $raw);
            } catch (InvalidArgumentException $e) {
                throw new InvalidArgumentException($path . ': ' . $e->getMessage(), 0, $e);
            }
            foreach ($users[$path] ?? [] as $user) {
                if (--$pending[$user] === 0) {
                    $ready[] = $user;
                }
            }
        }
        self::ensure(count($ready) === count($this->entries), 'Token cycle detected');
    }

    /** Component pointers traverse raw JSON, never values obtained by expanding aliases. */
    private static function component(mixed $value, array $steps): int|float
    {
        foreach ($steps as $key) {
            if ($value instanceof stdClass && array_key_exists($key, (array) $value)) {
                $value = $value->{$key};
            } elseif (is_array($value) && preg_match('/\A(?:0|[1-9][0-9]{0,8})\z/', $key)
                && array_key_exists((int) $key, $value)) {
                $value = $value[(int) $key];
            } else {
                throw new InvalidArgumentException('Unresolved component pointer');
            }
        }
        self::ensure(self::number($value), 'Pointer must select a literal number');
        return $value;
    }

    private function read(?string $type, mixed $raw): array
    {
        $ref = self::reference($raw);
        if ($ref === null) {
            self::ensure($type !== null, 'Missing token type');
            return ['type' => $type, 'value' => $this->literal($type, $raw)];
        }
        [$target, $steps] = $ref;
        [, $source, $hasValue] = $this->entries[$target];
        self::ensure($hasValue, $target . ' has no $value');
        $result = $steps
            ? ['type' => 'number', 'value' => self::component($source, $steps)]
            : $this->results[$target];
        self::ensure($type === null || $result['type'] === $type,
            $target . ' has type ' . $result['type'] . ', expected ' . $type);
        return $result;
    }

    private static function fields(mixed $value, array $required, array $optional = []): void
    {
        $keys = $value instanceof stdClass ? array_keys((array) $value) : [];
        self::ensure(!array_diff($required, $keys) && !array_diff($keys, $required, $optional),
            'Expected fields ' . implode(', ', $required));
    }

    private static function items(mixed $value): array
    {
        self::ensure(is_array($value) && $value !== [] && array_is_list($value), 'Expected a nonempty array');
        return $value;
    }

    private static function number(mixed $value): bool
    {
        return is_int($value) || (is_float($value) && is_finite($value));
    }

    private function numeric(mixed $raw): int|float
    {
        self::ensure(!is_string($raw), 'Expected a number or local numeric pointer');
        return $this->read('number', $raw)['value'];
    }

    private static function unit(int|float $value): bool
    {
        return $value >= 0 && $value <= 1;
    }

    private function color(mixed $raw): stdClass
    {
        self::fields($raw, ['colorSpace', 'components'], ['alpha', 'hex']);
        $ranges = match ($raw->colorSpace) {
            'srgb', 'srgb-linear', 'display-p3', 'a98-rgb', 'prophoto-rgb', 'rec2020', 'xyz-d65', 'xyz-d50'
                => ['unit', 'unit', 'unit'],
            'hsl', 'hwb' => ['hue', 'percent', 'percent'],
            'lab', 'oklab' => [$raw->colorSpace === 'lab' ? 'percent' : 'unit', 'number', 'number'],
            'lch', 'oklch' => [$raw->colorSpace === 'lch' ? 'percent' : 'unit', 'chroma', 'hue'],
            default => throw new InvalidArgumentException('Unknown color space'),
        };
        $components = self::items($raw->components);
        self::ensure(count($components) === 3, 'Expected three color components');
        $result = clone $raw;
        foreach ($components as $i => $component) {
            if ($component === 'none') {
                continue;
            }
            $n = $this->numeric($component);
            self::ensure(match ($ranges[$i]) {
                'unit' => self::unit($n),
                'hue' => $n >= 0 && $n < 360,
                'percent' => $n >= 0 && $n <= 100,
                'chroma' => $n >= 0,
                'number' => true,
            }, 'Invalid color component');
            $result->components[$i] = $n;
        }
        if (property_exists($raw, 'alpha')) {
            $result->alpha = $this->numeric($raw->alpha);
            self::ensure(self::unit($result->alpha), 'Invalid alpha');
        }
        if (property_exists($raw, 'hex')) {
            self::ensure(is_string($raw->hex) && preg_match('/\A#[a-fA-F0-9]{6}\z/', $raw->hex),
                'Invalid hex fallback');
        }
        return $result;
    }

    private function composite(mixed $raw, array $types, array $optional = []): stdClass
    {
        self::fields($raw, array_keys($types), $optional);
        $result = clone $raw;
        foreach ($types as $key => $type) {
            $result->{$key} = $this->read($type, $raw->{$key})['value'];
        }
        return $result;
    }

    private function literal(string $type, mixed $raw): mixed
    {
        switch ($type) {
            case 'number':
                self::ensure(self::number($raw), 'Expected a finite number');
                return $raw;

            case 'dimension':
            case 'duration':
                self::fields($raw, ['value', 'unit']);
                $units = $type === 'dimension' ? ['px', 'rem'] : ['ms', 's'];
                self::ensure(in_array($raw->unit, $units, true), "Invalid $type unit");
                $amount = $this->numeric($raw->value);
                self::ensure($type !== 'duration' || $amount >= 0, 'Negative duration');
                return (object) ['value' => $amount, 'unit' => $raw->unit];

            case 'fontFamily':
                foreach (is_string($raw) ? [$raw] : self::items($raw) as $name) {
                    self::ensure(is_string($name) && preg_match('/\S/u', $name)
                        && self::reference($name) === null, 'Invalid font name');
                }
                return $raw;

            case 'fontWeight':
                self::ensure((self::number($raw) && $raw >= 1 && $raw <= 1000)
                    || in_array($raw, self::WEIGHTS, true), 'Invalid font weight');
                return $raw;

            case 'cubicBezier':
                self::ensure(count(self::items($raw)) === 4 && count(array_filter($raw, self::number(...))) === 4
                    && self::unit($raw[0]) && self::unit($raw[2]), 'Invalid Bézier curve');
                return $raw;

            case 'color':
                return $this->color($raw);

            case 'strokeStyle':
                if (is_string($raw)) {
                    self::ensure(in_array($raw, [
                        'solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'outset', 'inset',
                    ], true), 'Invalid stroke style');
                    return $raw;
                }
                self::fields($raw, ['dashArray', 'lineCap']);
                self::ensure(in_array($raw->lineCap, ['butt', 'round', 'square'], true), 'Invalid line cap');
                $result = clone $raw;
                foreach (self::items($raw->dashArray) as $i => $dash) {
                    $result->dashArray[$i] = $this->read('dimension', $dash)['value'];
                }
                return $result;

            case 'border':
                return $this->composite($raw, ['style' => 'strokeStyle', 'width' => 'dimension', 'color' => 'color']);

            case 'transition':
                return $this->composite($raw, [
                    'duration' => 'duration', 'delay' => 'duration', 'timingFunction' => 'cubicBezier',
                ]);

            case 'typography':
                return $this->composite($raw, [
                    'fontFamily' => 'fontFamily', 'fontSize' => 'dimension', 'fontWeight' => 'fontWeight',
                    'letterSpacing' => 'dimension', 'lineHeight' => 'number',
                ]);

            case 'shadow':
                if (is_array($raw)) {
                    $layers = [];
                    foreach (self::items($raw) as $item) {
                        self::ensure($item instanceof stdClass || self::reference($item) !== null, 'Invalid shadow layer');
                        $layer = $this->read('shadow', $item)['value'];
                        self::ensure($layer instanceof stdClass, 'Nested shadow array');
                        $layers[] = $layer;
                    }
                    return $layers;
                }
                $result = $this->composite($raw, [
                    'color' => 'color', 'offsetX' => 'dimension', 'offsetY' => 'dimension',
                    'blur' => 'dimension', 'spread' => 'dimension',
                ], ['inset']);
                self::ensure(!property_exists($raw, 'inset') || is_bool($raw->inset), 'Invalid shadow inset');
                return $result;

            case 'gradient':
                $stops = [];
                foreach (self::items($raw) as $stop) {
                    $point = $this->composite($stop, ['color' => 'color', 'position' => 'number']);
                    self::ensure(self::unit($point->position), 'Invalid gradient position');
                    $stops[] = $point;
                }
                return $stops;
        }
        throw new InvalidArgumentException('Unknown token type');
    }
}
