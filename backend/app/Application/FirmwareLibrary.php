<?php

namespace App\Application;

use App\Domain\Firmware\FirmwareDeployment;
use App\Domain\Firmware\FirmwareFile;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

final class FirmwareLibrary
{
    public function __construct(private readonly AuditLogger $audit) {}

    public function update(FirmwareFile $file, array $values, Request $request): FirmwareFile
    {
        return DB::transaction(function () use ($file, $values, $request) {
            $file = FirmwareFile::query()->lockForUpdate()->findOrFail($file->id);
            $before = $file->only(['status', 'environment', 'release_notes']);
            if (isset($values['status'])) {
                $allowed = match ($file->status) {
                    'draft' => ['draft', 'released', 'archived'],
                    'released' => ['released', 'archived'],
                    'archived' => ['archived', 'draft'],
                    default => [],
                };
                abort_unless(in_array($values['status'], $allowed, true), 409, 'FIRMWARE_STATUS_TRANSITION_INVALID');
                if ($values['status'] === 'archived' && $file->status !== 'archived') $this->assertNotInUse($file);
                if ($file->status === 'archived' && $values['status'] === 'draft') {
                    abort_unless(trim($values['reason'] ?? '') !== '', 422, 'FIRMWARE_RESTORE_REASON_REQUIRED');
                }
            }
            $file->fill(array_intersect_key($values, array_flip(['status', 'release_notes'])))->save();
            $this->audit->write('firmware.updated', 'firmware', $file->id, $before,
                [...$file->only(['status', 'environment', 'release_notes']), 'reason' => $values['reason'] ?? null], $request);
            return $file;
        });
    }

    public function promote(FirmwareFile $file, string $reason, Request $request): FirmwareFile
    {
        return DB::transaction(function () use ($file, $reason, $request) {
            $file = FirmwareFile::query()->lockForUpdate()->findOrFail($file->id);
            abort_unless($file->environment === 'staging' && $file->status === 'released', 409, 'FIRMWARE_PROMOTION_NOT_ALLOWED');
            // The same artifact may already have been uploaded separately for production.
            abort_if(FirmwareFile::query()->where('project', $file->project)->where('version', $file->version)
                ->where('environment', 'production')->where('sha256', $file->sha256)->exists(), 409, 'FIRMWARE_PRODUCTION_EXISTS');
            $file->environment = 'production';
            $file->save();
            $this->audit->write('firmware.promoted', 'firmware', $file->id,
                ['environment' => 'staging'], ['environment' => 'production', 'reason' => $reason], $request);
            return $file;
        });
    }

    public function destroy(FirmwareFile $file, Request $request): array
    {
        return DB::transaction(function () use ($file, $request) {
            $file = FirmwareFile::query()->lockForUpdate()->findOrFail($file->id);
            $this->assertNotInUse($file);
            $before = $file->only(['version', 'environment', 'status', 'sha256']);
            if ($file->status !== 'draft' || FirmwareDeployment::where('firmware_id', $file->id)->exists()) {
                $file->update(['status' => 'archived']);
                $this->audit->write('firmware.archived', 'firmware', $file->id, $before, ['status' => 'archived'], $request);
                return ['archived' => true];
            }
            $disk = $file->storage_disk; $path = dirname($file->storage_path); $id = $file->id;
            $file->delete();
            $this->audit->write('firmware.deleted', 'firmware', $id, $before, null, $request);
            DB::afterCommit(fn () => Storage::disk($disk)->deleteDirectory($path));
            return ['deleted' => true];
        });
    }

    private function assertNotInUse(FirmwareFile $file): void
    {
        $pending = DB::table('firmware_deployments as deployment')
            ->join('device_commands as command', 'command.message_id', '=', 'deployment.command_id')
            ->where('deployment.firmware_id', $file->id)
            ->whereIn('command.status', ['queued', 'published', 'accepted', 'terminal_timeout'])->exists();
        abort_if($pending, 409, 'FIRMWARE_DEPLOYMENT_PENDING');
    }
}
