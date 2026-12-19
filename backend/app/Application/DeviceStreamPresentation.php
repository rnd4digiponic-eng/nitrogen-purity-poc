<?php

namespace App\Application;

use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceCommand;

final class DeviceStreamPresentation
{
    /** Read-only presentation; a countdown must never complete a command. */
    public function forDevice(Device $device): ?array
    {
        $command = DeviceCommand::query()->where('device_id', $device->id)
            ->where('name', 'sensor.stream.start')->whereIn('status', ['queued', 'published', 'accepted'])
            ->orderByDesc('created_at')->first();
        if (! $command) return null;

        $duration = (int) data_get($command->payload, 'data.duration_ms', 0);
        $remaining = null;
        if ($command->status === 'accepted' && $command->accepted_at && $duration > 0) {
            $remaining = max(0, $duration - max(0, (int) $command->accepted_at->diffInMilliseconds(now(), false)));
        }

        return ['id' => $command->message_id, 'status' => $command->status, 'remaining_ms' => $remaining];
    }
}
