<?php
declare(strict_types=1);

namespace Vikdon\BrandX\Internal;

use InvalidArgumentException;

/** Bounded format checks. Asset contents are never executed or rendered. */
final class Assets
{
    private const MEDIA = [
        'svg'=>'image/svg+xml', 'png'=>'image/png', 'jpg'=>'image/jpeg', 'jpeg'=>'image/jpeg',
        'webp'=>'image/webp', 'mp3'=>'audio/mpeg', 'wav'=>'audio/wav', 'flac'=>'audio/flac',
        'mp4'=>'video/mp4', 'woff'=>'font/woff', 'woff2'=>'font/woff2', 'ttf'=>'font/ttf',
        'otf'=>'font/otf', 'cube'=>'application/octet-stream', 'json'=>'application/json',
    ];

    public static function type(string $name): string
    {
        if (in_array($name, ['core.json','manifest.json'], true)) {
            return 'application/json';
        }
        if (str_starts_with($name, 'assets/') && isset(self::MEDIA[pathinfo($name, PATHINFO_EXTENSION)])) {
            return self::MEDIA[pathinfo($name, PATHINFO_EXTENSION)];
        }
        foreach (['tokens/' => '.tokens.json', 'extensions/' => '.json'] as $prefix => $suffix) {
            if (str_starts_with($name, $prefix) && str_ends_with($name, $suffix)) {
                $slug = substr($name, strlen($prefix), -strlen($suffix));
                if (strlen($slug) <= 64 && preg_match('/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/D', $slug)) {
                    return $prefix === 'tokens/' ? 'application/design-tokens+json' : 'application/json';
                }
            }
        }
        throw new InvalidArgumentException('Unsupported payload path');
    }

    public static function check(string $name, string $bytes): void
    {
        $ext = pathinfo($name, PATHINFO_EXTENSION);
        $valid = match ($ext) {
            'json' => true,
            'png' => strlen($bytes) > 16 && str_starts_with($bytes, "\x89PNG\r\n\x1A\n\0\0\0\rIHDR"),
            'jpg','jpeg' => strlen($bytes) > 3 && str_starts_with($bytes, "\xff\xd8\xff"),
            'flac','ttf','otf','woff','woff2' => strlen($bytes) > 4 && str_starts_with($bytes,
                ['flac'=>'fLaC','ttf'=>"\0\1\0\0",'otf'=>'OTTO','woff'=>'wOFF','woff2'=>'wOF2'][$ext]),
            'webp','wav' => str_starts_with($bytes, 'RIFF') && substr($bytes, 8, 4) === ($ext === 'wav' ? 'WAVE' : 'WEBP'),
            'mp3' => strlen($bytes) >= 10 && (str_starts_with($bytes, 'ID3')
                || ($bytes[0] === "\xff" && (ord($bytes[1]) & 224) === 224)),
            'mp4' => strlen($bytes) >= 16 && substr($bytes, 4, 4) === 'ftyp'
                && ($size = unpack('N', $bytes)[1]) >= 16 && $size <= strlen($bytes),
            'svg' => self::svg($bytes),
            'cube' => self::cube($bytes),
            default => false,
        };
        if (!$valid) {
            throw new InvalidArgumentException("Invalid asset $name");
        }
    }

    private static function svg(string $bytes): bool
    {
        [$top, $rows] = Xml::read($bytes, 'http://www.w3.org/2000/svg', 'svg');
        if (!$rows || array_keys($top) !== ['viewBox']) {
            return false;
        }
        $box = preg_split('/\s+/u', trim($top['viewBox']));
        if (count($box) !== 4 || (int)$box[2] <= 0 || (int)$box[3] <= 0) {
            return false;
        }
        foreach ($box as $value) {
            if (!preg_match('/^-?[0-9]{1,6}$/D', $value)) {
                return false;
            }
        }
        foreach ($rows as [$tag, $attr]) {
            if ($tag !== 'path' || array_keys($attr) !== ['d', 'fill']
                || !preg_match('/^#[a-fA-F0-9]{6}$/D', $attr['fill'])
                || !preg_match('/^[Mm][MmZzLlHhVvCcSsQqTtAa0-9Ee.,+\s-]+$/Du', $attr['d'])) {
                return false;
            }
        }
        return true;
    }

    private static function cube(string $bytes): bool
    {
        $size = $count = $start = 0;
        $length = strlen($bytes);
        while ($start < $length) {
            $lf = strpos($bytes, "\n", $start);
            $end = $lf === false ? $length : $lf + 1;
            if ($end - $start > 1024) {
                return false;
            }
            $line = substr($bytes, $start, $end - $start);
            $start = $end;
            if (preg_match('/[^\x00-\x7f]|\r(?!\n)/', $line)) {
                return false;
            }
            $value = trim(explode('#', $line, 2)[0], " \t\r\n\v\f");
            if ($value === '') {
                continue;
            }
            if (!$size) {
                if (!preg_match('/^LUT_3D_SIZE\s+([0-9]+)$/D', $value, $m)
                    || ($size = (int)$m[1]) < 2 || $size > 65) {
                    return false;
                }
                continue;
            }
            $fields = preg_split('/\s+/', $value);
            if (count($fields) !== 3 || ++$count > $size ** 3) {
                return false;
            }
            foreach ($fields as $field) {
                if (!is_numeric($field) || !is_finite((float)$field)) {
                    return false;
                }
            }
        }
        return $size && $count === $size ** 3;
    }
}
