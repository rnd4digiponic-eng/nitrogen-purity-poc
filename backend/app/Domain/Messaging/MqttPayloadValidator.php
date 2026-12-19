<?php

namespace App\Domain\Messaging;

use InvalidArgumentException;

final class MqttPayloadValidator
{
    public function __construct(private readonly JsonSchemaValidator $validator) {}

    public function assertValid(string $kind, string $name, string $raw): void
    {
        if (! in_array($kind, ['response', 'event'], true)) {
            throw new InvalidArgumentException('MQTT_SCHEMA_KIND_INVALID');
        }
        $configured = (string) config('nitropurity.mqtt_contract_dir');
        $root = str_starts_with($configured, DIRECTORY_SEPARATOR)
            ? $configured
            : base_path($configured);
        $root = rtrim($root, DIRECTORY_SEPARATOR);
        $file = $root.DIRECTORY_SEPARATOR.$kind.'s'.DIRECTORY_SEPARATOR.$name.'.schema.json';
        $decoded = json_decode($raw, false, 64, JSON_THROW_ON_ERROR);
        $errors = $this->validator->validateFile($file, $decoded);
        if ($errors !== []) {
            throw new InvalidArgumentException('SCHEMA_VALIDATION_FAILED: '.implode('; ', array_slice($errors, 0, 5)));
        }
    }
}
