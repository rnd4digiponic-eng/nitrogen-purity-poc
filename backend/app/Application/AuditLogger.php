<?php

namespace App\Application;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class AuditLogger
{
    private const SECRET_KEYS = [
        'password', 'password_confirmation', 'token', 'token_hash', 'authorization',
        'cookie', 'url', 'wire_payload', 'wifi_password',
    ];

    public function write(
        string $action,
        string $entityType,
        string|int|null $entityId,
        mixed $before = null,
        mixed $after = null,
        ?Request $request = null,
        string $actorType = 'system',
        string|int|null $actorId = null,
        ?string $ownerId = null,
        ?string $deviceId = null,
    ): void {
        if ($request?->user() !== null) {
            $actorType = 'user';
            $actorId = $request->user()->id;
        }
        DB::table('audit_logs')->insert([
            'actor_type' => $actorType,
            'actor_id' => $actorId === null ? null : (string) $actorId,
            'owner_id' => $ownerId,
            'device_id' => $deviceId,
            'action' => $action,
            'entity_type' => $entityType,
            'entity_id' => $entityId === null ? null : (string) $entityId,
            'before' => $before === null ? null : json_encode($this->redact($before), JSON_THROW_ON_ERROR),
            'after' => $after === null ? null : json_encode($this->redact($after), JSON_THROW_ON_ERROR),
            'ip_address' => $request?->ip(),
            'user_agent' => $request?->userAgent(),
            'created_at' => now('UTC'),
        ]);
    }

    public function redact(mixed $value, ?string $key = null): mixed
    {
        if ($key !== null && in_array(strtolower($key), self::SECRET_KEYS, true)) {
            return '[REDACTED]';
        }
        if (is_object($value)) {
            $value = get_object_vars($value);
        }
        if (! is_array($value)) {
            return $value;
        }
        foreach ($value as $childKey => $child) {
            $value[$childKey] = $this->redact($child, (string) $childKey);
        }

        return $value;
    }
}
