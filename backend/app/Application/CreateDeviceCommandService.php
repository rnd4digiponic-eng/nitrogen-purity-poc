<?php

namespace App\Application;

use App\Domain\Fleet\Device;
use App\Domain\Measurement\Measurement;
use App\Domain\Messaging\DeviceCommand;
use App\Jobs\PublishDeviceCommand;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class CreateDeviceCommandService
{
    public function create(Device $device, string $name, array $data, string $actorType,
        ?string $actorId, int $ttlSeconds = 60, ?string $idempotencyKey = null): DeviceCommand
    {
        $limited = in_array($name, ['device.ping', 'device.snapshot.read', 'sensor.read',
            'config.read', 'wifi.config.read', 'measurement.cancel', 'sensor.stream.stop'], true);
        if (!in_array($name, config('nitropurity.command_names'), true) ||
            $ttlSeconds > 600 || $ttlSeconds < ($limited ? 1 : 30)) {
            throw ValidationException::withMessages(['ttl_seconds' => 'Acceptance TTL harus 1–600 detik untuk read/safe-stop, atau 30–600 detik untuk command pemulai/peubah.']);
        }

        return DB::transaction(function () use ($device, $name, $data, $actorType, $actorId, $ttlSeconds, $idempotencyKey) {
            // Serializes concurrent submissions and assignment changes on this device.
            $device = Device::query()->lockForUpdate()->findOrFail($device->id);
            if ($idempotencyKey !== null) {
                $existing = DeviceCommand::query()->where('device_id', $device->id)
                    ->where('actor_type', $actorType)->where('actor_id', $actorId)
                    ->where('idempotency_key', $idempotencyKey)->first();
                if ($existing) {
                    $same = $existing->name === $name &&
                        (int) $existing->issued_at->diffInSeconds($existing->expires_at) === $ttlSeconds &&
                        $this->canonical($existing->payload['data'] ?? []) === $this->canonical($data);
                    if (!$same) throw new ConflictHttpException('IDEMPOTENCY_KEY_CONFLICT');
                    return $existing; // Even when the device subsequently went offline.
                }
            }
            if ($device->status !== 'active' || ($name !== 'device.ping' && $device->state?->online_status !== 'online')) {
                throw new ConflictHttpException('DEVICE_OFFLINE');
            }
            if ($name === 'device.ping' && $device->state?->fsm === 'restarting') throw new ConflictHttpException('DEVICE_BUSY');
            if (in_array($name, config('nitropurity.exclusive_operation_names'), true)) {
                $pendingOperation = DeviceCommand::query()
                    ->where('device_id', $device->id)
                    ->whereIn('name', config('nitropurity.exclusive_operation_names'))
                    ->whereIn('status', ['queued', 'published', 'accepted'])
                    ->exists();
                $fsmBusy = $device->state !== null && (
                    $device->state->active_operation_id !== null ||
                    !in_array($device->state->fsm, in_array($name, ['fault.reset', 'device.restart'], true) ? ['idle', 'error'] : ['idle'], true)
                );
                if ($pendingOperation || $fsmBusy) {
                    throw new ConflictHttpException('DEVICE_BUSY');
                }
            }
            if ($name === 'measurement.start' && (!$device->current_owner_id || !$device->current_outlet_id)) {
                throw new ConflictHttpException('DEVICE_ASSIGNMENT_REQUIRED');
            }
            $issued = CarbonImmutable::now('UTC');
            $messageId = (string) Str::uuid();
            $payload = [
                'message_id' => $messageId, 'name' => $name,
                'issued_at' => $issued->format('Y-m-d\TH:i:s.v\Z'),
                'expires_at' => $issued->addSeconds($ttlSeconds)->format('Y-m-d\TH:i:s.v\Z'),
                'data' => (object) $data,
            ];
            $wire = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR);
            if (strlen($wire) > config('nitropurity.mqtt_payload_max_bytes')) {
                throw ValidationException::withMessages(['data' => 'Payload MQTT melebihi 4096 byte.']);
            }
            $command = DeviceCommand::create([
                'message_id' => $messageId, 'device_id' => $device->id, 'name' => $name,
                'payload' => $payload, 'wire_payload' => $wire, 'payload_hash' => hash('sha256', $wire),
                'idempotency_key' => $idempotencyKey, 'status' => 'queued',
                'issued_at' => $issued, 'expires_at' => $issued->addSeconds($ttlSeconds),
                'actor_type' => $actorType, 'actor_id' => $actorId,
            ]);
            if ($name === 'measurement.start') {
                Measurement::create([
                    'id' => $messageId, 'device_id' => $device->id, 'owner_id' => $device->current_owner_id,
                    'outlet_id' => $device->current_outlet_id, 'status' => 'queued',
                    'trigger' => (string) ($data['trigger'] ?? ($actorType === 'schedule' ? 'schedule' : 'api')), 'sample_count' => 0,
                ]);
            }
            DB::afterCommit(fn () => PublishDeviceCommand::dispatch($command->message_id));
            return $command;
        });
    }

    private function canonical(array $value): string
    {
        $normalize = function ($item) use (&$normalize) {
            if (!is_array($item)) return $item;
            if (array_is_list($item)) return array_map($normalize, $item);
            ksort($item, SORT_STRING);
            foreach ($item as $key => $entry) $item[$key] = $normalize($entry);
            return $item;
        };
        return json_encode($normalize($value), JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR);
    }
}
