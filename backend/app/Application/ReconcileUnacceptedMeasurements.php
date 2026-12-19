<?php

namespace App\Application;

use App\Domain\Measurement\Measurement;

final class ReconcileUnacceptedMeasurements
{
    /** Mirror backend delivery outcomes, without inventing a device terminal result. */
    public function sync(?string $messageId = null, ?string $deviceId = null): int
    {
        $changed = 0;
        foreach ([
            'expired' => ['COMMAND_EXPIRED', 'Batas penerimaan habis; hasil perangkat belum diketahui.'],
            'publish_failed' => ['MQTT_PUBLISH_FAILED', 'Pengiriman berhenti tanpa konfirmasi hasil perangkat.'],
        ] as $status => [$code, $message]) {
            // Keep the status predicate in the UPDATE: a concurrent accepted or
            // terminal response must win over this delivery-only projection.
            $query = Measurement::query()->where('status', 'queued')
                ->whereExists(function ($query) use ($status): void {
                    $query->selectRaw('1')->from('device_commands')
                        ->whereColumn('device_commands.message_id', 'measurements.id')
                        ->whereColumn('device_commands.device_id', 'measurements.device_id')
                        ->where('device_commands.name', 'measurement.start')
                        ->where('device_commands.status', $status)
                        ->whereNull('device_commands.accepted_at');
                });
            if ($messageId !== null) {
                $query->whereKey($messageId);
            }
            if ($deviceId !== null) {
                $query->where('device_id', $deviceId);
            }
            $changed += $query->update([
                'status' => $status, 'terminal_error_code' => $code,
                'terminal_error_message' => $message,
            ]);
        }

        return $changed;
    }
}
