<?php

namespace App\Console\Commands;

use App\Application\AutoResetTemperatureSensorFaultService;
use Illuminate\Console\Command;

final class AutoResetTemperatureSensorFaults extends Command
{
    protected $signature = 'faults:auto-reset-temperature';
    protected $description = 'Mengirim fault.reset otomatis secara ketat jika gangguan SENSOR_FRAME_TIMEOUT murni karena suhu sensor yang sudah pulih.';

    public function handle(AutoResetTemperatureSensorFaultService $service): int
    {
        $service->run();

        return self::SUCCESS;
    }
}

