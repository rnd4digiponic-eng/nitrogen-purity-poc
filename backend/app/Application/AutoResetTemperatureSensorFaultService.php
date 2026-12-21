<?php

namespace App\Application;

use App\Domain\Fleet\Device;
use App\Domain\Messaging\DeviceCommand;
use App\Domain\Messaging\DeviceMessage;
use App\Support\SensorErrorInspector;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class AutoResetTemperatureSensorFaultService
{
    public function __construct(
        private readonly CreateDeviceCommandService $commands,
        private readonly CommandDataValidator $validator,
        private readonly AuditLogger $audit,
    ) {}

    public function run(): int
    {
        if (! config('nitropurity.auto_reset_temp_range_fault')) {
            return 0;
        }

        $debounceSeconds = max(10, (int) config('nitropurity.auto_reset_temp_range_debounce_seconds', 60));
        $maxCelsius = (float) config('nitropurity.auto_reset_temp_range_max_celsius', 60.0);
        $nowUtc = CarbonImmutable::now('UTC');

        $devices = Device::query()
            ->with('state')
            ->where('status', 'active')
            ->whereHas('state', fn ($q) => $q
                ->where('online_status', 'online')
                ->where('fsm', 'error')
                ->where('solenoid_open', false)
                ->whereNull('active_operation_id')
                ->whereNotNull('boot_id'))
            ->get();

        $dispatched = 0;

        foreach ($devices as $device) {
            if (! $this->eligibleForDevice($device, $debounceSeconds, $maxCelsius, $nowUtc)) {
                continue;
            }
            $dispatched++;
        }

        return $dispatched;
    }

    private function eligibleForDevice(
        Device $device,
        int $debounceSeconds,
        float $maxCelsius,
        CarbonImmutable $nowUtc,
    ): bool {
        $bootId = $device->state?->boot_id;
        if (! is_string($bootId) || $bootId === '') {
            return false;
        }

        $activeAlarms = DB::table('device_alarms')
            ->where('device_id', $device->id)
            ->whereNull('cleared_at')
            ->get();

        if ($activeAlarms->isEmpty()) {
            return false;
        }

        $hasLatchedSensorTimeout = false;
        foreach ($activeAlarms as $alarm) {
            // Never auto-reset if pressure, storage, or any non-sensor-timeout fault is active.
            if ($alarm->code !== 'SENSOR_FRAME_TIMEOUT') {
                return false;
            }
            if ((bool) $alarm->latched) {
                $hasLatchedSensorTimeout = true;
            }
        }
        if (! $hasLatchedSensorTimeout) {
            return false;
        }

        $pendingExclusive = DeviceCommand::query()
            ->where('device_id', $device->id)
            ->whereIn('name', config('nitropurity.exclusive_operation_names'))
            ->whereIn('status', ['queued', 'published', 'accepted'])
            ->exists();
        if ($pendingExclusive) {
            return false;
        }

        $restored = DeviceMessage::query()
            ->where('device_id', $device->id)
            ->where('boot_id', $bootId)
            ->where('topic_kind', 'event')
            ->where('name', 'sensor.connection_restored')
            ->orderByDesc('sequence')
            ->orderByDesc('id')
            ->first();

        if (! $restored || data_get($restored->payload, 'data.sensor_status') !== '0000' || $restored->received_at === null) {
            return false;
        }

        $restoredAt = CarbonImmutable::parse($restored->received_at, 'UTC')->utc();
        if ($restoredAt->gt($nowUtc->subSeconds($debounceSeconds))) {
            return false;
        }

        $lost = DeviceMessage::query()
            ->where('device_id', $device->id)
            ->where('boot_id', $bootId)
            ->where('topic_kind', 'event')
            ->where('name', 'sensor.connection_lost')
            ->orderByDesc('sequence')
            ->orderByDesc('id')
            ->first();
        if ($lost && ! $this->isAfter($restored, $lost)) {
            return false;
        }

        $latestAlarmRaised = DeviceMessage::query()
            ->where('device_id', $device->id)
            ->where('boot_id', $bootId)
            ->where('topic_kind', 'event')
            ->where('name', 'alarm.raised')
            ->orderByDesc('sequence')
            ->orderByDesc('id')
            ->get()
            ->first(fn (DeviceMessage $msg) => data_get($msg->payload, 'data.code') === 'SENSOR_FRAME_TIMEOUT');
        if ($latestAlarmRaised && ! $this->isAfter($restored, $latestAlarmRaised)) {
            return false;
        }

        $lastCleared = DeviceMessage::query()
            ->where('device_id', $device->id)
            ->where('boot_id', $bootId)
            ->where('topic_kind', 'event')
            ->where('name', 'alarm.cleared')
            ->orderByDesc('sequence')
            ->orderByDesc('id')
            ->get()
            ->first(fn (DeviceMessage $msg) => data_get($msg->payload, 'data.code') === 'SENSOR_FRAME_TIMEOUT');

        $allErrors = DeviceMessage::query()
            ->where('device_id', $device->id)
            ->where('boot_id', $bootId)
            ->where('topic_kind', 'event')
            ->where('name', 'sensor.error')
            ->orderBy('sequence')
            ->orderBy('id')
            ->get();

        $cycleErrors = [];
        foreach ($allErrors as $errorMsg) {
            if ($this->isAfter($errorMsg, $restored)) {
                return false;
            }
            if ($lastCleared && ! $this->isAfter($errorMsg, $lastCleared)) {
                continue;
            }
            $cycleErrors[] = $errorMsg;
        }

        // True cable disconnects or silent UART drops emit zero sensor.error frames; do not auto-reset them.
        if ($cycleErrors === []) {
            return false;
        }

        $maxTempC = null;
        foreach ($cycleErrors as $errorMsg) {
            $tempC = SensorErrorInspector::isTemperatureOnlyOutOfRange(
                data_get($errorMsg->payload, 'data.code'),
                data_get($errorMsg->payload, 'data.raw_frame'),
                SensorErrorInspector::FIRMWARE_MAX_TEMP_CELSIUS,
                $maxCelsius,
            );
            if ($tempC === null) {
                return false;
            }
            $maxTempC = $maxTempC === null ? $tempC : max($maxTempC, $tempC);
        }

        if ($maxTempC === null) {
            return false;
        }

        $idempotencyKey = "auto-temp-reset:{$bootId}:{$restored->id}";
        $alreadyRequested = DeviceCommand::query()
            ->where('device_id', $device->id)
            ->where('name', 'fault.reset')
            ->where(fn ($q) => $q
                ->where('idempotency_key', $idempotencyKey)
                ->orWhere('created_at', '>=', $restoredAt))
            ->exists();
        if ($alreadyRequested) {
            return false;
        }

        $data = $this->validator->validate('fault.reset', [
            'fault_codes' => ['SENSOR_FRAME_TIMEOUT'],
            'reason' => 'auto_reset_sensor_temp_recovered',
        ]);

        try {
            $command = $this->commands->create(
                $device,
                'fault.reset',
                $data,
                'system',
                null,
                60,
                $idempotencyKey,
            );
        } catch (ConflictHttpException) {
            return false;
        }

        $this->audit->write(
            action: 'device.fault_auto_reset_requested',
            entityType: 'device',
            entityId: $device->id,
            before: null,
            after: [
                'alarm_code' => 'SENSOR_FRAME_TIMEOUT',
                'observed_temperature_c' => $maxTempC,
                'restored_message_id' => $restored->id,
                'command_id' => $command->message_id,
            ],
            actorType: 'scheduler',
            ownerId: $device->current_owner_id,
            deviceId: $device->id,
        );

        return true;
    }

    private function isAfter(DeviceMessage $candidate, DeviceMessage $reference): bool
    {
        $seqA = (int) ($candidate->sequence ?? 0);
        $seqB = (int) ($reference->sequence ?? 0);
        if ($seqA > 0 && $seqB > 0 && $seqA !== $seqB) {
            return $seqA > $seqB;
        }

        return $candidate->id > $reference->id;
    }
}

