<?php
declare(strict_types=1);

namespace Vikdon\BrandX\Internal;

use InvalidArgumentException;
use JsonException;
use stdClass;

final class Json
{
    public static function encode(mixed $value): string
    {
        try {
            return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES
                | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_PRETTY_PRINT, 65) . "\n";
        } catch (JsonException $error) {
            throw new InvalidArgumentException($error->getMessage(), 0, $error);
        }
    }

    /** Parse once for JSON syntax and Unicode. Scan the source for keys lost by json_decode. */
    public static function document(string $bytes, string $path): stdClass
    {
        if (strlen($bytes) > 2097152) {
            throw new InvalidArgumentException("$path exceeds 2 MiB");
        }
        try {
            // JSON templates are carried as bytes. Associative decoding accepts keys
            // beginning with a NUL which PHP cannot store on stdClass.
            if (str_starts_with($path, 'assets/') && str_starts_with(ltrim($bytes), '{')) {
                json_decode($bytes, true, 65, JSON_THROW_ON_ERROR);
                $data = new stdClass();
            } else {
                $data = json_decode($bytes, false, 65, JSON_THROW_ON_ERROR);
            }
        } catch (JsonException $error) {
            throw new InvalidArgumentException("$path contains invalid JSON", 0, $error);
        }
        if (!$data instanceof stdClass) {
            throw new InvalidArgumentException("$path must contain a JSON object");
        }
        $stack = [];
        $count = $depth = 0;
        $length = strlen($bytes);
        $delimiters = " \t\n\r,]}";
        for ($i = 0; $i < $length;) {
            $ch = $bytes[$i];
            if (str_contains(" \t\n\r,:", $ch)) {
                ++$i;
                continue;
            }
            if ($ch === '}' || $ch === ']') {
                unset($stack[$depth--]);
                ++$i;
                continue;
            }
            if ($ch === '"') {
                $start = $i++;
                while (true) {
                    $i += strcspn($bytes, "\"\\", $i);
                    if ($bytes[$i] === '"') {
                        ++$i;
                        break;
                    }
                    $i += 2;
                }
                $i += strspn($bytes, " \n\t\r", $i);
                if (($bytes[$i] ?? '') === ':') {
                    $key = json_decode(substr($bytes, $start, $i - $start), false, 2, JSON_THROW_ON_ERROR);
                    if (isset($stack[$depth][$key])) {
                        throw new InvalidArgumentException("$path contains a duplicate JSON key");
                    }
                    $stack[$depth][$key] = true;
                    continue;
                }
            } elseif ($ch !== '{' && $ch !== '[') {
                $size = strcspn($bytes, $delimiters, $i);
                $literal = substr($bytes, $i, $size);
                $i += $size;
                if ($ch === '-' || ($ch >= '0' && $ch <= '9')) {
                    $number = (float)$literal;
                    if (!is_finite($number) || (strpbrk($literal, '.eE') === false && abs($number) > 9007199254740991)) {
                        throw new InvalidArgumentException("$path contains an out-of-range number");
                    }
                }
            }
            if (++$count > 100000 || $depth >= 64) {
                throw new InvalidArgumentException("$path exceeds the JSON value or depth limit");
            }
            if ($ch === '{' || $ch === '[') {
                $stack[++$depth] = [];
                ++$i;
            }
        }
        return $data;
    }
}
