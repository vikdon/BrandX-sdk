<?php
declare(strict_types=1);

// Standalone installation. Composer projects can use vendor/autoload.php instead.
spl_autoload_register(static function (string $class): void {
    $prefix = 'Vikdon\\BrandX\\';
    if (!str_starts_with($class, $prefix)) {
        return;
    }
    $name = str_replace('\\', '/', substr($class, strlen($prefix)));
    if (!preg_match('~^(?:Internal/)?[a-zA-Z]+$~D', $name)) {
        return;
    }
    $path = __DIR__ . '/src/' . $name . '.php';
    if (is_file($path)) {
        require_once $path;
    }
});
