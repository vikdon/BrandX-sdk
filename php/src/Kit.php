<?php
declare(strict_types=1);

namespace Vikdon\BrandX;

use InvalidArgumentException;
use OutOfBoundsException;
use RuntimeException;
use stdClass;
use Vikdon\BrandX\Internal\{Assets, Extensions, Json, Package, Validator};

/** A validated snapshot of a BRANDX 1.0 package. No accessor exposes mutable internals. */
final class Kit
{
    private readonly stdClass $core;
    private readonly stdClass $manifest;
    private readonly array $tokens;
    private readonly array $opaque;
    private readonly array $modules;
    private readonly array $assets;

    private function __construct(private readonly array $parts)
    {
        [$this->core, $this->manifest, $this->tokens, $this->opaque, $this->modules, $this->assets]
            = Validator::read($parts);
    }

    /** Read a local filesystem path supplied by the calling application. */
    public static function load(string $path): self
    {
        if (str_contains($path, "\0") || str_contains($path, '://') || !is_file($path)) {
            throw new RuntimeException('Expected a local kit file');
        }
        $file = @fopen($path, 'rb');
        if ($file === false) {
            throw new RuntimeException('Cannot read the kit file');
        }
        try {
            if ((fstat($file)['size'] ?? 0) > Package::MAX_BYTES) {
                throw new InvalidArgumentException('Invalid ZIP size');
            }
            // Read in blocks. One read with a length limit reserves the whole limit at once.
            $bytes = '';
            while (!feof($file) && strlen($bytes) <= Package::MAX_BYTES) {
                $block = @fread($file, 1048576);
                if ($block === false) {
                    throw new RuntimeException('Cannot read the kit file');
                }
                $bytes .= $block;
            }
        } finally {
            fclose($file);
        }
        return self::fromBytes($bytes);
    }

    public static function fromBytes(string $bytes): self
    {
        return new self(Package::read($bytes));
    }

    /** @param array<string,string> $parts Exact payloads. Supply a manifest to preserve required flags or third-party modules. */
    public static function fromParts(array $parts): self
    {
        $copy = [];
        foreach ($parts as $name => $bytes) {
            $copy[$name] = $bytes;
        }
        if (!array_key_exists('manifest.json', $copy)) {
            if (count($copy) > 1020) {
                throw new InvalidArgumentException('Too many payloads');
            }
            $inventory = $extensions = [];
            ksort($copy, SORT_STRING);
            foreach ($copy as $path => $data) {
                if (!is_string($path) || strlen($path) > 240) {
                    throw new InvalidArgumentException('Invalid payload name');
                }
                $inventory[] = ['path'=>$path, 'mediaType'=>Assets::type($path)];
                if (str_starts_with($path, 'extensions/')) {
                    $id = substr($path, 11, -5);
                    $dependencies = Extensions::DEPENDENCIES[$id]
                        ?? throw new InvalidArgumentException('Supply a manifest for third-party extensions');
                    $extensions[] = ['id'=>$id, 'version'=>'1.0', 'required'=>false, 'dependencies'=>$dependencies];
                }
            }
            $copy['manifest.json'] = Json::encode(['format'=>'BRANDX', 'formatVersion'=>'1.0',
                'parts'=>$inventory, 'extensions'=>$extensions]);
        }
        return new self($copy);
    }

    public static function create(
        string $id, string $name, string $author, string $modified, string $revision = '1'
    ): self {
        return self::fromParts([
            'core.json' => Json::encode(['brand'=>compact('id', 'name', 'revision'),
                                         'metadata'=>compact('author', 'modified')]),
        ]);
    }

    public function withBrand(array $changes, string $modified): self
    {
        if (!$changes || array_diff(array_keys($changes), ['name', 'revision', 'description'])) {
            throw new InvalidArgumentException('Edit name, revision or description');
        }
        if ($this->opaque) {
            throw new InvalidArgumentException('Cannot edit a kit containing opaque extensions');
        }
        $core = $this->core();
        foreach ($changes as $key => $value) {
            if (!is_string($value)) {
                throw new InvalidArgumentException("Expected a string for $key");
            }
            $core->brand->{$key} = $value;
        }
        $core->metadata->modified = $modified;
        $parts = $this->parts;
        $parts['core.json'] = Json::encode($core);
        return new self($parts);
    }

    public function toBytes(): string
    {
        return Package::write($this->parts);
    }

    private static function copy(mixed $value): mixed
    {
        if ($value instanceof stdClass) {
            $out = new stdClass();
            foreach ($value as $key => $item) {
                $out->{$key} = self::copy($item);
            }
            return $out;
        }
        return is_array($value) ? array_map(self::copy(...), $value) : $value;
    }

    public function core(): stdClass { return self::copy($this->core); }
    public function brand(): stdClass { return clone $this->core->brand; }
    public function metadata(): stdClass { return clone $this->core->metadata; }
    public function manifest(): stdClass { return self::copy($this->manifest); }
    public function assets(): array { return self::copy($this->core->assets ?? []); }
    public function extensions(): array { return self::copy($this->manifest->extensions); }
    public function opaque(): array { return $this->opaque; }
    public function tokens(): array { return self::copy($this->tokens); }

    public function part(string $path): string
    {
        return $this->parts[$path] ?? throw new OutOfBoundsException('Unknown payload');
    }

    public function asset(string $id): string
    {
        $asset = $this->assets[$id] ?? throw new OutOfBoundsException('Unknown asset ID');
        return $this->part($asset->path);
    }

    private function role(string $group, string $role): stdClass
    {
        foreach ($this->core->{$group} ?? [] as $item) {
            if ($item->role === $role) {
                return $item;
            }
        }
        throw new OutOfBoundsException("Unknown role in $group");
    }

    public function logo(string $role = 'primary'): string
    {
        return $this->asset($this->role('logos', $role)->asset);
    }

    /** @return array{type:string,value:mixed} */
    public function token(string $reference): array
    {
        return self::copy($this->tokens[$reference] ?? throw new OutOfBoundsException('Unknown token'));
    }

    public function color(string $role): stdClass
    {
        return $this->token($this->role('colors', $role)->token)['value'];
    }

    public function font(string $role): stdClass
    {
        $font = $this->role('fonts', $role);
        $result = (object)['family'=>$this->token($font->family)['value']];
        if (isset($font->weight)) {
            $result->weight = $this->token($font->weight)['value'];
        }
        return $result;
    }

    public function extension(string $id): stdClass
    {
        if (in_array($id, $this->opaque, true)) {
            throw new InvalidArgumentException('This extension is opaque');
        }
        return self::copy($this->modules[$id] ?? throw new OutOfBoundsException('Unknown extension'));
    }

    public function rules(string $id): array
    {
        return $this->extension($id)->rules;
    }
}
