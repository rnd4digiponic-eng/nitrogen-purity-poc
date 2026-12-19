<?php

namespace App\Application;

use App\Domain\Fleet\Device;
use Illuminate\Support\Facades\DB;

final class RealtimeUpdatePublisher
{
    public function __construct(private readonly AuditLogger $redactor) {}

    public function device(Device $device, string $kind, array $payload): void
    {
        DB::table('realtime_updates')->insert([
            'device_id' => $device->id,
            'owner_id' => $device->current_owner_id,
            'kind' => $kind,
            'payload' => json_encode($this->redactor->redact($payload), JSON_THROW_ON_ERROR),
            'created_at' => now('UTC'),
        ]);
    }
}
