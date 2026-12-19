<?php

namespace App\Jobs;

use App\Application\CreateDeviceCommandService;
use App\Domain\Fleet\Device;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

final class RequestDeviceSnapshot implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $uniqueFor = 600;
    public int $tries = 3;

    public function __construct(public readonly string $deviceId, public readonly string $bootId) {}

    public function uniqueId(): string
    {
        return $this->deviceId.':'.$this->bootId;
    }

    public function handle(CreateDeviceCommandService $commands): void
    {
        $device = Device::query()->with('state')->find($this->deviceId);
        if ($device === null || $device->state?->online_status !== 'online' || $device->state?->boot_id !== $this->bootId) {
            return;
        }
        $commands->create(
            $device,
            'device.snapshot.read',
            [],
            'system',
            $device->id,
            60,
            'snapshot-handshake:'.$this->bootId,
        );
    }
}
