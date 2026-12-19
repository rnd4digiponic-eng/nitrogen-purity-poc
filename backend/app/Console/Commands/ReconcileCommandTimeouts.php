<?php

namespace App\Console\Commands;

use App\Domain\Messaging\DeviceCommand;
use App\Application\ReconcileUnacceptedMeasurements;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

final class ReconcileCommandTimeouts extends Command
{
    protected $signature = 'commands:reconcile-timeouts';
    protected $description = 'Menandai acceptance expiry dan terminal wait timeout tanpa menebak hasil device.';

    public function handle(): int
    {
        $now = now('UTC');
        DeviceCommand::query()
            ->whereIn('status', ['queued', 'published'])
            ->where('expires_at', '<=', $now)
            ->update([
                'status' => 'expired',
                'error_code' => 'COMMAND_EXPIRED',
                'error_message' => 'Acceptance window berakhir tanpa response accepted/terminal.',
                'updated_at' => $now,
            ]);

        // Also repairs older queued measurement rows whose command was already
        // expired/publish_failed before this reconciliation pass.
        app(ReconcileUnacceptedMeasurements::class)->sync();

        DeviceCommand::query()->where('status', 'accepted')->orderBy('accepted_at')
            ->chunkById(200, function ($commands) use ($now): void {
                foreach ($commands as $command) {
                    if ($command->accepted_at === null || $now->lt($this->deadline($command))) {
                        continue;
                    }
                    $changed = DeviceCommand::query()->whereKey($command->message_id)
                        ->where('status', 'accepted')->update([
                            'status' => 'terminal_timeout',
                            'error_code' => 'COMMAND_TERMINAL_TIMEOUT',
                            'error_message' => 'Terminal response belum terlihat sampai operation timeout + network grace.',
                            'updated_at' => $now,
                        ]);
                    if ($changed !== 1) {
                        continue;
                    }
                    if ($command->name === 'measurement.start') {
                        DB::table('measurements')->where('id', $command->message_id)
                            ->whereIn('status', ['queued', 'accepted', 'active'])
                            ->update([
                                'status' => 'terminal_timeout',
                                'terminal_error_code' => 'COMMAND_TERMINAL_TIMEOUT',
                                'terminal_error_message' => 'Hasil belum diketahui; terminal terlambat tetap dapat merekonsiliasi record ini.',
                                'updated_at' => $now,
                            ]);
                    }
                    if ($command->name === 'firmware.update') {
                        DB::table('firmware_deployments')->where('command_id', $command->message_id)
                            ->whereNotIn('status', ['completed', 'failed', 'rejected'])
                            ->update([
                                'status' => 'terminal_timeout',
                                'error_code' => 'COMMAND_TERMINAL_TIMEOUT',
                                'error_message' => 'Status OTA belum diketahui sampai deadline backend.',
                                'updated_at' => $now,
                            ]);
                    }
                }
            }, 'message_id');

        return self::SUCCESS;
    }

    private function deadline(DeviceCommand $command)
    {
        $data = $command->payload['data'] ?? [];
        $operationMilliseconds = match ($command->name) {
            'measurement.start', 'calibration.auto.start' => (int) ($data['timeout_ms'] ?? 0),
            'sensor.stream.start' => (int) ($data['duration_ms'] ?? 0),
            'wifi.config.update' => (int) ($data['verify_timeout_ms'] ?? 0),
            'device.restart' => (int) ($data['delay_ms'] ?? 0),
            'firmware.update' => (int) config('nitropurity.ota_terminal_timeout_seconds') * 1000,
            default => (int) config('nitropurity.command_terminal_timeout_seconds') * 1000,
        };
        $graceMilliseconds = (int) config('nitropurity.command_terminal_grace_seconds') * 1000;

        return $command->accepted_at->copy()->addMilliseconds(max(1000, $operationMilliseconds) + $graceMilliseconds);
    }
}
