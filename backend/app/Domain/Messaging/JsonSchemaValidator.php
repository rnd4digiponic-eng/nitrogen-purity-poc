<?php

namespace App\Domain\Messaging;

use DateTimeImmutable;
use InvalidArgumentException;
use stdClass;

/**
 * Small JSON Schema evaluator for the exact keyword subset used by the
 * versioned MQTT contracts in this repository. Keeping validation here lets
 * the long-running PHP worker reject malformed domain data before projection,
 * while Node/Ajv remains the independent contract-generation test.
 */
final class JsonSchemaValidator
{
    /** @var array<string, stdClass|bool> */
    private array $schemas = [];

    /** @return list<string> */
    public function validateFile(string $file, mixed $data): array
    {
        $file = realpath($file) ?: $file;

        return $this->validate($this->schema($file), $data, $file, '$');
    }

    private function schema(string $file): stdClass|bool
    {
        if (array_key_exists($file, $this->schemas)) {
            return $this->schemas[$file];
        }
        if (! is_file($file)) {
            throw new InvalidArgumentException('MQTT_SCHEMA_FILE_NOT_FOUND');
        }
        $decoded = json_decode((string) file_get_contents($file), false, 128, JSON_THROW_ON_ERROR);
        if (! $decoded instanceof stdClass && ! is_bool($decoded)) {
            throw new InvalidArgumentException('MQTT_SCHEMA_FILE_INVALID');
        }

        return $this->schemas[$file] = $decoded;
    }

    /** @return list<string> */
    private function validate(stdClass|bool $schema, mixed $data, string $file, string $path): array
    {
        if ($schema === true) {
            return [];
        }
        if ($schema === false) {
            return ["{$path}: schema=false"];
        }
        if (isset($schema->{'$ref'})) {
            $target = realpath(dirname($file).DIRECTORY_SEPARATOR.$schema->{'$ref'});
            if ($target === false) {
                return ["{$path}: reference tidak ditemukan"];
            }

            return $this->validate($this->schema($target), $data, $target, $path);
        }

        $errors = [];
        foreach ($schema->allOf ?? [] as $child) {
            $errors = [...$errors, ...$this->validate($child, $data, $file, $path)];
        }
        if (isset($schema->anyOf)) {
            $matched = false;
            foreach ($schema->anyOf as $child) {
                if ($this->validate($child, $data, $file, $path) === []) {
                    $matched = true;
                    break;
                }
            }
            if (! $matched) {
                $errors[] = "{$path}: tidak cocok dengan anyOf";
            }
        }
        if (isset($schema->oneOf)) {
            $matches = 0;
            foreach ($schema->oneOf as $child) {
                $matches += $this->validate($child, $data, $file, $path) === [] ? 1 : 0;
            }
            if ($matches !== 1) {
                $errors[] = "{$path}: wajib cocok tepat satu oneOf";
            }
        }
        if (isset($schema->not) && $this->validate($schema->not, $data, $file, $path) === []) {
            $errors[] = "{$path}: melanggar not";
        }
        if (isset($schema->if)) {
            $branch = $this->validate($schema->if, $data, $file, $path) === []
                ? ($schema->then ?? null)
                : ($schema->else ?? null);
            if ($branch !== null) {
                $errors = [...$errors, ...$this->validate($branch, $data, $file, $path)];
            }
        }

        if (isset($schema->type) && ! $this->matchesType($schema->type, $data)) {
            $errors[] = "{$path}: tipe harus {$schema->type}";

            return $errors;
        }
        if (property_exists($schema, 'const') && ! $this->sameJsonValue($data, $schema->const)) {
            $errors[] = "{$path}: nilai const tidak cocok";
        }
        if (isset($schema->enum)) {
            $found = false;
            foreach ($schema->enum as $allowed) {
                if ($this->sameJsonValue($data, $allowed)) {
                    $found = true;
                    break;
                }
            }
            if (! $found) {
                $errors[] = "{$path}: nilai di luar enum";
            }
        }

        if (is_string($data)) {
            // MQTT protocol limits are defined in bytes on the device. All
            // identifiers are ASCII; free text remains bounded conservatively.
            $length = strlen($data);
            if (isset($schema->minLength) && $length < $schema->minLength) {
                $errors[] = "{$path}: string terlalu pendek";
            }
            if (isset($schema->maxLength) && $length > $schema->maxLength) {
                $errors[] = "{$path}: string terlalu panjang";
            }
            if (isset($schema->pattern) && preg_match('~'.$schema->pattern.'~D', $data) !== 1) {
                $errors[] = "{$path}: pattern tidak cocok";
            }
            if (($schema->format ?? null) === 'date-time' && ! $this->validDateTime($data)) {
                $errors[] = "{$path}: format date-time tidak valid";
            }
        }
        if (is_int($data) || is_float($data)) {
            if (! is_finite((float) $data)) {
                $errors[] = "{$path}: angka harus finite";
            }
            if (isset($schema->minimum) && $data < $schema->minimum) {
                $errors[] = "{$path}: di bawah minimum";
            }
            if (isset($schema->maximum) && $data > $schema->maximum) {
                $errors[] = "{$path}: di atas maximum";
            }
        }
        if (is_array($data)) {
            if (isset($schema->minItems) && count($data) < $schema->minItems) {
                $errors[] = "{$path}: item terlalu sedikit";
            }
            if (isset($schema->maxItems) && count($data) > $schema->maxItems) {
                $errors[] = "{$path}: item terlalu banyak";
            }
            if (($schema->uniqueItems ?? false) === true) {
                $encoded = array_map(static fn (mixed $value): string => json_encode($value, JSON_THROW_ON_ERROR), $data);
                if (count($encoded) !== count(array_unique($encoded))) {
                    $errors[] = "{$path}: item wajib unik";
                }
            }
            if (isset($schema->items)) {
                foreach ($data as $index => $value) {
                    $errors = [...$errors, ...$this->validate($schema->items, $value, $file, "{$path}[{$index}]")];
                }
            }
        }
        if ($data instanceof stdClass) {
            $properties = get_object_vars($data);
            foreach ($schema->required ?? [] as $required) {
                if (! property_exists($data, $required)) {
                    $errors[] = "{$path}.{$required}: wajib ada";
                }
            }
            $known = isset($schema->properties) ? get_object_vars($schema->properties) : [];
            foreach ($known as $name => $child) {
                if (property_exists($data, $name)) {
                    $errors = [...$errors, ...$this->validate($child, $data->{$name}, $file, "{$path}.{$name}")];
                }
            }
            if (($schema->additionalProperties ?? null) === false) {
                foreach (array_keys($properties) as $name) {
                    if (! array_key_exists($name, $known)) {
                        $errors[] = "{$path}.{$name}: property tidak dikenal";
                    }
                }
            }
        }

        return $errors;
    }

    private function matchesType(string $type, mixed $data): bool
    {
        return match ($type) {
            'object' => $data instanceof stdClass,
            'array' => is_array($data),
            'string' => is_string($data),
            'integer' => is_int($data),
            'number' => is_int($data) || is_float($data),
            'boolean' => is_bool($data),
            'null' => $data === null,
            default => false,
        };
    }

    private function sameJsonValue(mixed $left, mixed $right): bool
    {
        if ((is_int($left) || is_float($left)) && (is_int($right) || is_float($right))) {
            return (float) $left === (float) $right;
        }

        return json_encode($left, JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR)
            === json_encode($right, JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR);
    }

    private function validDateTime(string $value): bool
    {
        try {
            $date = new DateTimeImmutable($value);

            return $date->format('P') === '+00:00' || str_ends_with($value, 'Z');
        } catch (\Throwable) {
            return false;
        }
    }
}
