<?php
return [
    'disk' => env('FIRMWARE_DISK', 'local'),
    'directory' => env('FIRMWARE_DIRECTORY', 'private/firmware'),
    'download_ttl_seconds' => (int) env('FIRMWARE_DOWNLOAD_TTL_SECONDS', 900),
    'max_size_bytes' => 1_900_544,
    // Release environment is intentionally separate from PlatformIO's build
    // target (`manifest.environment`, normally `nitropurity_esp32`).
    'allowed_environments' => ['staging', 'production'],
    'allowed_build_targets' => ['nitropurity_esp32'],
];
