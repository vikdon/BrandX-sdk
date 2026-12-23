<?php
declare(strict_types=1);

namespace Vikdon\BrandX\Internal;

use InvalidArgumentException;

/** Strict in-memory reader and deterministic writer for the restricted BRANDX ZIP32 profile. */
final class Package
{
    public const MAX_BYTES = 260 * 1048576;
    private const MAX_PART = 64 * 1048576;
    private const MAX_TOTAL = 256 * 1048576;
    private const DECL = "<?xml version='1.0' encoding='utf-8'?>\n";
    private const CT = '[Content_Types].xml';
    private const ROOT = '_rels/.rels';
    private const MANIFEST = '_rels/manifest.json.rels';
    private const META = [self::CT, self::ROOT, self::MANIFEST];
    private const CT_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';
    private const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
    private const REL_MIME = 'application/vnd.openxmlformats-package.relationships+xml';
    private const ROOT_REL = 'urn:uuid:9fb433ef-5486-43e3-8451-57d47d6552e4';
    private const PART_REL = 'urn:uuid:80ea8490-d035-49fa-bedc-197223577871';

    private static function check(bool $valid, string $message): void
    {
        if (!$valid) {
            throw new InvalidArgumentException($message);
        }
    }

    private static function path(string $name): void
    {
        self::check(strlen($name) <= 240 && !str_ends_with(strtolower($name), '.rels'), 'Invalid package path');
        foreach (explode('/', $name) as $segment) {
            self::check((bool)preg_match('/^[a-z0-9][a-z0-9._-]*$/iD', $segment)
                && !str_ends_with($segment, '.')
                && !preg_match('/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iD', $segment),
                'Unsafe package path');
        }
    }

    public static function inspect(array $parts): array
    {
        self::check(PHP_INT_SIZE >= 8, 'BRANDX requires 64-bit PHP');
        self::check(isset($parts['core.json'], $parts['manifest.json']) && count($parts) <= 1021,
            'Invalid package inventory');
        $types = $seen = [];
        $size = 0;
        foreach ($parts as $name => $bytes) {
            self::check(is_string($name) && is_string($bytes), 'Expected a map of part names to byte strings');
            self::path($name);
            $lower = strtolower($name);
            self::check(!isset($seen[$lower]), 'Case-insensitive path collision');
            $seen[$lower] = true;
            $size += strlen($bytes);
            self::check(strlen($bytes) <= self::MAX_PART && $size <= self::MAX_TOTAL, 'Payload too large');
            $types[$name] = Assets::type($name);
        }
        foreach ($seen as $name => $_) {
            for ($p = strpos($name, '/'); $p !== false; $p = strpos($name, '/', $p + 1)) {
                self::check(!isset($seen[substr($name, 0, $p)]), 'Part used as directory');
            }
        }
        return $types;
    }

    private static function inflate(string $input, int $raw): string
    {
        $context = inflate_init(ZLIB_ENCODING_RAW);
        $output = '';
        $length = strlen($input);
        // Keep each expansion bounded even if the claimed size is incorrect.
        for ($i = 0; $i < $length; $i += 4096) {
            $last = $i + 4096 >= $length;
            $block = @inflate_add($context, substr($input, $i, 4096), $last ? ZLIB_FINISH : ZLIB_NO_FLUSH);
            self::check($block !== false && strlen($block) + strlen($output) <= $raw, 'Invalid DEFLATE data');
            $output .= $block;
            self::check($last || inflate_get_status($context) !== ZLIB_STREAM_END, 'Bytes after DEFLATE stream');
        }
        self::check(inflate_get_status($context) === ZLIB_STREAM_END
            && inflate_get_read_len($context) === $length, 'Incomplete or trailing DEFLATE data');
        return $output;
    }

    private static function unzip(string $zip): array
    {
        $length = strlen($zip);
        self::check(PHP_INT_SIZE >= 8 && $length >= 22 && $length <= self::MAX_BYTES, 'Invalid ZIP size');
        $end = unpack('Vsig/vdisk/vfirst/ventries/vcount/Vlength/Vstart/vcomment', $zip, $length - 22);
        $count = $end['count'];
        $start = $end['start'];
        self::check($end['sig'] === 0x06054b50 && !$end['disk'] && !$end['first'] && !$end['comment']
            && $count === $end['entries'] && $count >= 5 && $count <= 1024
            && $end['length'] <= 286 * $count && $start + $end['length'] === $length - 22,
            'Invalid central directory');
        $cursor = $start;
        $offset = $total = 0;
        $items = [];
        for ($i = 0; $i < $count; ++$i) {
            self::check($cursor + 46 <= $length - 22, 'Truncated ZIP directory');
            $f = unpack('Vsig/vmade/vversion/vflags/vmethod/vtime/vdate/Vcrc/Vpacked/Vraw/vn/vextra/'
                . 'vcomment/vdisk/vinternal/Vattrs/Vlocal', $zip, $cursor);
            $n = $f['n'];
            $method = $f['method'];
            $raw = $f['raw'];
            $packed = $f['packed'];
            self::check($f['sig'] === 0x02014b50 && !$f['extra'] && !$f['comment'] && !$f['disk']
                && $f['local'] === $offset && $n >= 1 && $n <= 240 && $cursor + 46 + $n <= $length - 22
                && in_array($method, [0, 8], true) && ($f['version'] === 20 || (!$method && $f['version'] === 10))
                && !($f['flags'] & ~($method ? 0x806 : 0x800)) && !($f['attrs'] & 0x18)
                && in_array(($f['attrs'] >> 16) & 0170000, [0, 0100000], true), 'Invalid ZIP entry');
            $name = substr($zip, $cursor + 46, $n);
            self::check(!isset($items[$name]), 'Duplicate ZIP entry');
            $meta = in_array($name, self::META, true);
            if (!$meta) {
                self::path($name);
            }
            $total += $raw;
            $next = $offset + 30 + $n + $packed;
            self::check($next <= $start && $total <= self::MAX_TOTAL && $raw <= ($meta ? 1048576 : self::MAX_PART)
                && $packed <= self::MAX_PART && $raw <= 100 * $packed && ($method || $packed === $raw),
                'Invalid ZIP sizes or ratio');
            $expected = "PK\x03\x04" . substr($zip, $cursor + 6, 26) . $name;
            self::check(substr($zip, $offset, 30 + $n) === $expected, 'ZIP header mismatch');
            $bytes = substr($zip, $offset + 30 + $n, $packed);
            if ($method === 8) {
                $bytes = self::inflate($bytes, $raw);
            }
            self::check(strlen($bytes) === $raw && crc32($bytes) === $f['crc'], 'ZIP size or CRC mismatch');
            $items[$name] = $bytes;
            $offset = $next;
            $cursor += 46 + $n;
        }
        self::check($cursor === $length - 22 && $offset === $start
            && !array_diff(self::META, array_keys($items)), 'Unexpected ZIP bytes or missing OPC metadata');
        return $items;
    }

    public static function read(string $zip): array
    {
        $items = self::unzip($zip);
        $parts = array_diff_key($items, array_flip(self::META));
        $types = self::inspect($parts);
        [$top, $rows] = Xml::read($items[self::CT], self::CT_NS, 'Types');
        self::check(!$top, 'Unexpected Types attributes');
        $default = false;
        foreach ($rows as [$tag, $attrs]) {
            if ($tag === 'Default') {
                self::check(!$default && $attrs === ['ContentType'=> self::REL_MIME, 'Extension'=>'rels'],
                    'Invalid OPC default');
                $default = true;
            } else {
                $part = $attrs['PartName'] ?? '';
                self::check($tag === 'Override' && count($attrs) === 2 && str_starts_with($part, '/')
                    && isset($types[substr($part, 1)]) && ($attrs['ContentType'] ?? '') === $types[substr($part, 1)],
                    'Invalid OPC override');
                unset($types[substr($part, 1)]);
            }
        }
        self::check($default && !$types, 'Incomplete OPC types');
        foreach ([self::ROOT => self::ROOT_REL, self::MANIFEST => self::PART_REL] as $path => $type) {
            $targets = $path === self::ROOT ? ['manifest.json' => true] : array_diff_key($parts, ['manifest.json'=>1]);
            [$top, $rows] = Xml::read($items[$path], self::REL_NS, 'Relationships');
            self::check(!$top, 'Unexpected Relationships attributes');
            $seen = [];
            foreach ($rows as [$tag, $attrs]) {
                $id = $attrs['Id'] ?? '';
                $target = $attrs['Target'] ?? '';
                self::check(($attrs['TargetMode'] ?? 'Internal') === 'Internal', 'External relationship');
                unset($attrs['TargetMode']);
                self::check($tag === 'Relationship' && count($attrs) === 3 && ($attrs['Type'] ?? '') === $type
                    && preg_match('/^[a-zA-Z_][a-zA-Z0-9._-]{0,63}$/D', $id)
                    && !isset($seen[$id]) && isset($targets[$target]), 'Invalid relationship');
                $seen[$id] = true;
                unset($targets[$target]);
            }
            self::check(!$targets, 'Incomplete relationships');
        }
        return $parts;
    }

    private static function relations(string $type, array $names): string
    {
        $xml = self::DECL . '<Relationships xmlns="' . self::REL_NS . '">';
        foreach (array_values($names) as $i => $name) {
            $xml .= '<Relationship Id="rId' . ($i + 1) . '" Type="' . $type . '" Target="' . $name . '" />';
        }
        return $xml . '</Relationships>';
    }

    public static function write(array $parts): string
    {
        ksort($parts, SORT_STRING);
        $types = self::inspect($parts);
        // All interpolated paths and types have already passed the restricted ASCII profile.
        $xml = self::DECL . '<Types xmlns="' . self::CT_NS . '"><Default Extension="rels" ContentType="' . self::REL_MIME . '" />';
        foreach ($types as $name => $type) {
            $xml .= '<Override PartName="/' . $name . '" ContentType="' . $type . '" />';
        }
        $items = [
            self::CT => $xml . '</Types>',
            self::ROOT => self::relations(self::ROOT_REL, ['manifest.json']),
            self::MANIFEST => self::relations(self::PART_REL, array_diff(array_keys($parts), ['manifest.json'])),
        ] + $parts;
        $zip = $dir = '';
        $total = 0;
        foreach ($items as $name => $bytes) {
            $len = strlen($bytes);
            $total += $len;
            self::check($total <= self::MAX_TOTAL && (!in_array($name, self::META, true) || $len <= 1048576),
                'Package too large');
            // ZIP date 2026-12-23. Do not write host-specific timestamps or permission bits.
            $fields = pack('v5V3v2', 20, 0, 0, 0, 0x5D97, crc32($bytes), $len, $len, strlen($name), 0);
            $dir .= pack('Vv', 0x02014b50, 20) . $fields . pack('v3V2', 0, 0, 0, 32, strlen($zip)) . $name;
            $zip .= "PK\x03\x04" . $fields . $name . $bytes;
        }
        return $zip . $dir . pack('Vv4V2v', 0x06054b50, 0, 0, count($items), count($items),
            strlen($dir), strlen($zip), 0);
    }
}
